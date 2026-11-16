package app.elderwatch.android

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.app.DownloadManager
import android.app.NotificationManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.ConnectivityManager
import android.net.Network
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.view.View
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

/** O painel do ElderWatch num WebView, com o mesmo login; o alarme nativo fica no AlertService. */
class MainActivity : ComponentActivity() {
    private lateinit var web: WebView
    private lateinit var offline: View
    private var loadFailed = false
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private val main = Handler(Looper.getMainLooper())

    // sem rede (ex.: logo depois de ligar o celular) o painel não abre: tenta de novo quando ela voltar
    private val network = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            main.post { if (loadFailed) web.reload() }
        }
    }

    // o painel é uma SPA: login e logout não recarregam a página, então a sessão é conferida em ciclo
    private val sessionCheck = object : Runnable {
        override fun run() {
            syncService()
            main.postDelayed(this, SESSION_CHECK_MS)
        }
    }

    private val pickFile = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        fileCallback?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data))
        fileCallback = null
    }

    private val askNotifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) {
        askAlarmPermissions()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Notifications.createChannels(this)
        web = WebView(this)
        val root = FrameLayout(this)
        // o Android 15 desenha o app atrás das barras: o fundo do painel e ícones escuros emendam com a barra de cima
        root.setBackgroundColor(getColor(R.color.paper))
        root.addView(web)
        offline = layoutInflater.inflate(R.layout.view_offline, root, false)
        offline.findViewById<View>(R.id.offline_retry).setOnClickListener { web.reload() }
        root.addView(offline)
        setContentView(root)
        // só depois do setContentView: no Android 11 a janela ainda não tem DecorView e o controle das barras dá NullPointerException
        WindowCompat.getInsetsController(window, root).apply {
            isAppearanceLightStatusBars = true
            isAppearanceLightNavigationBars = true
        }
        getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(network)
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }
        setUpWebView()
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (web.canGoBack()) web.goBack() else finish()
            }
        })
        if (savedInstanceState == null) web.loadUrl(urlFor(intent)) else web.restoreState(savedInstanceState)
        askPermissions()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (intent.hasExtra(EXTRA_PATH)) web.loadUrl(urlFor(intent))
    }

    override fun onResume() {
        super.onResume()
        main.post(sessionCheck)
    }

    override fun onPause() {
        main.removeCallbacks(sessionCheck)
        CookieManager.getInstance().flush()
        super.onPause()
    }

    override fun onDestroy() {
        getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(network)
        super.onDestroy()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setUpWebView() {
        CookieManager.getInstance().setAcceptCookie(true)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            // o painel toca um som enquanto há alerta aberto
            mediaPlaybackRequiresUserGesture = false
            userAgentString = "$userAgentString ${Config.userAgentSuffix}"
        }
        // no fim da rolagem o Android 12+ estica o WebView inteiro, e a barra de abas fixa ia junto
        web.overScrollMode = View.OVER_SCROLL_NEVER
        // o painel mostra "Trocar Wi-Fi por perto" só quando esta ponte existe (dentro do app);
        // o WebView só navega no próprio servidor, então só o painel a enxerga
        web.addJavascriptInterface(PainelNativo(this), "ElderWatchAndroid")
        web.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            download(Uri.parse(url), userAgent, contentDisposition, mimeType)
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (request.url.host == Config.host) return false
                openOutside(request.url)
                return true
            }

            override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                loadFailed = false
            }

            // no lugar da página de erro do Chrome (em inglês e sem como tentar de novo)
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (!request.isForMainFrame) return
                loadFailed = true
                offline.visibility = View.VISIBLE
            }

            override fun onPageFinished(view: WebView, url: String?) {
                if (!loadFailed) offline.visibility = View.GONE
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                return try {
                    pickFile.launch(params.createIntent())
                    true
                } catch (e: ActivityNotFoundException) {
                    fileCallback = null
                    false
                }
            }
        }
    }

    /** Liga o alarme depois do login e desliga depois de sair do painel. */
    private fun syncService() {
        val loggedIn = Api.hasSession()
        if (loggedIn && !AlertService.running) {
            ContextCompat.startForegroundService(this, AlertService.intent(this))
            return
        }
        if (!loggedIn && AlertService.running) stopService(AlertService.intent(this))
    }

    /** Ligar para o SAMU ou para o idoso abre o discador; outros sites abrem no navegador. */
    // O WebView não baixa arquivos sozinho: o relatório em PDF e a planilha do histórico vão para o
    // gerenciador de downloads do Android, com o cookie da sessão (as rotas exigem login).
    private fun download(uri: Uri, userAgent: String, contentDisposition: String?, mimeType: String?) {
        if (uri.host != Config.host) {
            openOutside(uri)
            return
        }
        val name = URLUtil.guessFileName(uri.toString(), contentDisposition, mimeType)
        val request = DownloadManager.Request(uri)
            .addRequestHeader("User-Agent", userAgent)
            .setMimeType(mimeType)
            .setTitle(name)
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
        CookieManager.getInstance().getCookie(uri.toString())?.let { request.addRequestHeader("Cookie", it) }
        // até o Android 9 a pasta pública pede permissão de armazenamento; ali fica no padrão do sistema
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name)
        }
        getSystemService(DownloadManager::class.java).enqueue(request)
        Toast.makeText(this, getString(R.string.download_started, name), Toast.LENGTH_SHORT).show()
    }

    private fun openOutside(uri: Uri) {
        val action = if (uri.scheme == "tel") Intent.ACTION_DIAL else Intent.ACTION_VIEW
        try {
            startActivity(Intent(action, uri))
        } catch (e: ActivityNotFoundException) {
            // nenhum app instalado abre esse link
        }
    }

    private fun askPermissions() {
        val needsNotifications = Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        if (needsNotifications) {
            askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
            return
        }
        askAlarmPermissions()
    }

    /** Tela cheia por cima do bloqueio (Android 14+) e conexão sem corte da economia de bateria. */
    private fun askAlarmPermissions() {
        val nm = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 34 && !nm.canUseFullScreenIntent()) {
            explain(R.string.perm_fullscreen, Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, packageUri())) { askBattery() }
            return
        }
        askBattery()
    }

    @SuppressLint("BatteryLife")
    private fun askBattery() {
        if (getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(packageName)) return
        explain(R.string.perm_battery, Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, packageUri())) {}
    }

    private fun explain(message: Int, settings: Intent, later: () -> Unit) {
        AlertDialog.Builder(this)
            .setTitle(R.string.perm_title)
            .setMessage(message)
            .setPositiveButton(R.string.perm_go) { _, _ -> startActivity(settings) }
            .setNegativeButton(R.string.perm_later) { _, _ -> later() }
            .show()
    }

    private fun packageUri(): Uri = Uri.parse("package:$packageName")

    /** Só caminhos do próprio painel: outro app poderia mandar "@outro-site/entrar" e trocar o host. */
    private fun urlFor(intent: Intent?): String {
        val path = intent?.getStringExtra(EXTRA_PATH) ?: return Config.baseUrl + "/"
        val url = Config.baseUrl + path
        val safe = path.startsWith("/") && !path.startsWith("//") && Uri.parse(url).host == Config.host
        return if (safe) url else Config.baseUrl + "/"
    }

    companion object {
        private const val EXTRA_PATH = "path"
        private const val SESSION_CHECK_MS = 4_000L

        fun intent(context: Context, path: String?): Intent {
            val intent = Intent(context, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            if (path != null) intent.putExtra(EXTRA_PATH, path)
            return intent
        }
    }
}

/** Funções nativas que o painel chama pelo WebView. */
private class PainelNativo(private val activity: Activity) {
    /** Abre a troca de Wi-Fi de uma pulseira por perto (TrocarWifiActivity). */
    @JavascriptInterface
    fun trocarWifi() {
        activity.runOnUiThread { activity.startActivity(Intent(activity, TrocarWifiActivity::class.java)) }
    }
}
