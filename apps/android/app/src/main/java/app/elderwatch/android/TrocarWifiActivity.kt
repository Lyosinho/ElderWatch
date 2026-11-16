package app.elderwatch.android

import android.Manifest
import android.app.AlertDialog
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.annotation.SuppressLint
import android.content.pm.PackageManager
import android.location.LocationManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.os.SystemClock
import android.provider.Settings
import android.text.InputType
import android.util.TypedValue
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import com.espressif.provisioning.DeviceConnectionEvent
import com.espressif.provisioning.ESPConstants
import com.espressif.provisioning.ESPDevice
import com.espressif.provisioning.ESPProvisionManager
import com.espressif.provisioning.WiFiAccessPoint
import com.espressif.provisioning.listeners.ProvisionListener
import com.espressif.provisioning.listeners.WiFiScanListener
import org.greenrobot.eventbus.EventBus
import org.greenrobot.eventbus.Subscribe
import org.greenrobot.eventbus.ThreadMode
import java.net.Inet4Address

/**
 * Troca o Wi-Fi de uma pulseira por perto, sem cabo. Dois toques no botão da pulseira abrem por 5 min a
 * rede "EW-…"; esta tela encontra essas redes, conecta o celular na escolhida e usa o provisionamento da
 * Espressif (sessão cifrada) para listar as redes que a pulseira enxerga e mandar a nova. A pulseira só
 * confirma depois de conectar nela.
 *
 * Roda num processo próprio (":trocawifi"): a biblioteca prende o processo à rede da pulseira, que não
 * tem internet. Assim o painel e o alarme seguem na rede normal; ao fechar, o processo termina e solta a
 * rede da pulseira.
 */
class TrocarWifiActivity : ComponentActivity() {
    private val wifi by lazy { applicationContext.getSystemService(WifiManager::class.java) }
    private val main = Handler(Looper.getMainLooper())
    private lateinit var title: TextView
    private lateinit var status: TextView
    private lateinit var progress: ProgressBar
    private lateinit var list: LinearLayout
    private lateinit var action: Button

    private var device: ESPDevice? = null
    private var serial = ""
    private var networks: List<WiFiAccessPoint> = emptyList()
    private var searching = false
    private var finished = false
    private var waitingManual = false
    private var usedCurrentNetwork = false

    private val askPermissions = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { granted ->
        if (granted.values.all { it }) startSearch() else showMessage(getString(R.string.wifi_permission_denied), searchAgain = false)
    }

    private val scanResults = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) = showBracelets()
    }

    private val rescan = object : Runnable {
        override fun run() {
            if (!searching) return
            // o Android limita as buscas pedidas pelo app; as buscas do próprio sistema também chegam aqui
            @Suppress("DEPRECATION")
            wifi.startScan()
            showBracelets()
            main.postDelayed(this, SCAN_EVERY_MS)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_trocar_wifi)
        title = findViewById(R.id.wifi_title)
        status = findViewById(R.id.wifi_status)
        progress = findViewById(R.id.wifi_progress)
        list = findViewById(R.id.wifi_list)
        action = findViewById(R.id.wifi_action)
        action.setOnClickListener { finish() }
        title.setText(R.string.wifi_title)
        action.setText(R.string.wifi_cancel)
        EventBus.getDefault().register(this)
        if (hasPermissions()) startSearch() else askPermissions.launch(neededPermissions())
    }

    // voltou dos ajustes de Wi-Fi já na rede da pulseira: segue sozinho
    override fun onResume() {
        super.onResume()
        if (waitingManual && onBraceletNetwork()) connect(serial)
    }

    override fun onDestroy() {
        stopSearch()
        EventBus.getDefault().unregister(this)
        super.onDestroy()
        if (isFinishing) Process.killProcess(Process.myPid())
    }

    private fun neededPermissions(): Array<String> =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            arrayOf(Manifest.permission.NEARBY_WIFI_DEVICES)
        } else {
            arrayOf(Manifest.permission.ACCESS_FINE_LOCATION)
        }

    private fun hasPermissions() = neededPermissions().all {
        ContextCompat.checkSelfPermission(this, it) == PackageManager.PERMISSION_GRANTED
    }

    // ---- 1. procurar as pulseiras com a janela aberta ----

    private fun startSearch() {
        device = null
        title.setText(R.string.wifi_title)
        val locationOff = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU &&
            !LocationManagerCompat.isLocationEnabled(getSystemService(LocationManager::class.java))
        if (locationOff) {
            showMessage(getString(R.string.wifi_location_off))
            return
        }
        status.setText(R.string.wifi_search_hint)
        progress.visibility = View.VISIBLE
        action.setText(R.string.wifi_cancel)
        list.removeAllViews()
        searching = true
        ContextCompat.registerReceiver(this, scanResults, IntentFilter(WifiManager.SCAN_RESULTS_AVAILABLE_ACTION),
            ContextCompat.RECEIVER_NOT_EXPORTED)
        main.post(rescan)
    }

    private fun stopSearch() {
        if (!searching) return
        searching = false
        main.removeCallbacks(rescan)
        unregisterReceiver(scanResults)
    }

    @SuppressLint("MissingPermission")  // a permissão é conferida na primeira linha
    @Suppress("DEPRECATION")
    private fun showBracelets() {
        if (!searching || !hasPermissions()) return
        // o Android guarda resultados de buscas antigas: uma pulseira cuja janela já fechou ainda apareceria
        val freshSince = SystemClock.elapsedRealtime() * 1000 - FRESH_SCAN_US
        val found = wifi.scanResults
            .filter { it.SSID.startsWith(BRACELET_PREFIX) && it.timestamp >= freshSince }
            .sortedByDescending { it.level }
            .distinctBy { it.SSID }
        list.removeAllViews()
        found.forEach { r -> addItem(r.SSID, getString(R.string.wifi_bracelet_item, signal(r.level))) { connect(r.SSID) } }
    }

    // ---- 2. conectar o celular na rede da pulseira ----

    @SuppressLint("MissingPermission")  // estado do Wi-Fi e da rede: permissões normais, no manifesto
    private fun connect(ssid: String) {
        stopSearch()
        serial = ssid
        waitingManual = false
        usedCurrentNetwork = onBraceletNetwork()
        list.removeAllViews()
        progress.visibility = View.VISIBLE
        status.text = getString(if (usedCurrentNetwork) R.string.wifi_using_current else R.string.wifi_connecting, ssid)
        device = ESPProvisionManager.getInstance(applicationContext)
            .createESPDevice(ESPConstants.TransportType.TRANSPORT_SOFTAP, ESPConstants.SecurityType.SECURITY_1)
            .apply {
                setProofOfPossession(ssid)  // a pulseira usa o próprio serial como prova de posse
                // já na rede da pulseira (entrou pelos ajustes): usa essa conexão, sem pedir outra ao Android
                if (usedCurrentNetwork) connectWiFiDevice() else connectWiFiDevice(ssid, BRACELET_AP_PASSWORD)
            }
    }

    @Subscribe(threadMode = ThreadMode.MAIN)
    fun onDeviceEvent(event: DeviceConnectionEvent) {
        if (finished) return
        when (event.eventType) {
            ESPConstants.EVENT_DEVICE_CONNECTED -> scanNetworks()
            ESPConstants.EVENT_DEVICE_CONNECTION_FAILED -> onConnectionFailed()
        }
    }

    // Em alguns aparelhos (Xiaomi com Android 11) o Android recusa a conexão temporária que o app pede;
    // entrando na rede da pulseira pelos ajustes de Wi-Fi, o app segue pela conexão atual.
    private fun onConnectionFailed() {
        if (usedCurrentNetwork) {
            showMessage(getString(R.string.wifi_connect_failed, serial))
            return
        }
        waitingManual = true
        status.text = getString(R.string.wifi_manual, serial, BRACELET_AP_PASSWORD)
        progress.visibility = View.GONE
        list.removeAllViews()
        addItem(getString(R.string.wifi_open_settings), getString(R.string.wifi_open_settings_detail, serial)) { openWifiSettings() }
        addItem(getString(R.string.wifi_joined), getString(R.string.wifi_joined_detail)) { connect(serial) }
        addItem(getString(R.string.wifi_search_again), getString(R.string.wifi_search_again_detail)) { startSearch() }
    }

    private fun openWifiSettings() {
        val panel = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
        startActivity(Intent(if (panel) Settings.Panel.ACTION_WIFI else Settings.ACTION_WIFI_SETTINGS))
    }

    /** O celular está numa rede de pulseira: o ponto de acesso dela entrega endereços 192.168.4.x. */
    private fun onBraceletNetwork(): Boolean {
        val cm = getSystemService(ConnectivityManager::class.java)
        @Suppress("DEPRECATION")
        return cm.allNetworks.any { n ->
            val isWifi = cm.getNetworkCapabilities(n)?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true
            val addresses = cm.getLinkProperties(n)?.linkAddresses.orEmpty()
            isWifi && addresses.any { it.address is Inet4Address && it.address.hostAddress.orEmpty().startsWith(BRACELET_SUBNET) }
        }
    }

    // ---- 3. redes que a pulseira enxerga ----

    private fun scanNetworks() {
        status.text = getString(R.string.wifi_reading_networks, serial)
        progress.visibility = View.VISIBLE
        device?.scanNetworks(object : WiFiScanListener {
            override fun onWifiListReceived(wifiList: ArrayList<WiFiAccessPoint>) = runOnUiThread {
                networks = wifiList.filter { it.wifiName.isNotBlank() }.sortedByDescending { it.rssi }.distinctBy { it.wifiName }
                showNetworks(getString(R.string.wifi_pick_network, serial))
            }

            override fun onWiFiScanFailed(e: Exception) = runOnUiThread {
                showMessage(getString(R.string.wifi_scan_failed, serial))
            }
        })
    }

    private fun showNetworks(message: String) {
        status.text = message
        progress.visibility = View.GONE
        list.removeAllViews()
        networks.forEach { ap ->
            val secured = ap.security != OPEN_SECURITY
            val detail = getString(if (secured) R.string.wifi_network_secured else R.string.wifi_network_open, signal(ap.rssi))
            addItem(ap.wifiName, detail) { askPassword(ap.wifiName, secured) }
        }
        addItem(getString(R.string.wifi_hidden_network), getString(R.string.wifi_hidden_network_detail)) { askHiddenNetwork() }
    }

    private fun askPassword(ssid: String, secured: Boolean) {
        if (!secured) {
            provision(ssid, "")
            return
        }
        val field = passwordField()
        AlertDialog.Builder(this)
            .setTitle(ssid)
            .setView(padded(field))
            .setPositiveButton(R.string.wifi_send) { _, _ -> provision(ssid, field.text.toString()) }
            .setNegativeButton(R.string.wifi_back, null)
            .show()
    }

    private fun askHiddenNetwork() {
        val name = EditText(this).apply { hint = getString(R.string.wifi_network_name); inputType = InputType.TYPE_CLASS_TEXT }
        val pass = passwordField()
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(name)
            addView(pass)
        }
        AlertDialog.Builder(this)
            .setTitle(R.string.wifi_hidden_network)
            .setView(padded(box))
            .setPositiveButton(R.string.wifi_send) { _, _ ->
                val ssid = name.text.toString().trim()
                if (ssid.isNotEmpty()) provision(ssid, pass.text.toString())
            }
            .setNegativeButton(R.string.wifi_back, null)
            .show()
    }

    // ---- 4. mandar a rede e esperar a pulseira testar ----

    private fun provision(ssid: String, password: String) {
        status.text = getString(R.string.wifi_sending, ssid)
        progress.visibility = View.VISIBLE
        list.removeAllViews()
        device?.provision(ssid, password, object : ProvisionListener {
            override fun createSessionFailed(e: Exception) = fail()
            override fun wifiConfigSent() = Unit
            override fun wifiConfigFailed(e: Exception) = fail()
            override fun wifiConfigApplied() = runOnUiThread { status.text = getString(R.string.wifi_testing, serial, ssid) }
            override fun wifiConfigApplyFailed(e: Exception) = fail()
            override fun deviceProvisioningSuccess() = runOnUiThread { success(ssid) }
            override fun onProvisioningFailed(e: Exception) = fail()

            override fun provisioningFailedFromDevice(failureReason: ESPConstants.ProvisionFailureReason) = runOnUiThread {
                // a pulseira deixa tentar de novo na mesma janela
                when (failureReason) {
                    ESPConstants.ProvisionFailureReason.AUTH_FAILED -> showNetworks(getString(R.string.wifi_wrong_password, ssid))
                    ESPConstants.ProvisionFailureReason.NETWORK_NOT_FOUND -> showNetworks(getString(R.string.wifi_not_found, ssid))
                    else -> showMessage(getString(R.string.wifi_failed, serial))
                }
            }
        })
    }

    private fun fail() = runOnUiThread { showMessage(getString(R.string.wifi_failed, serial)) }

    private fun success(ssid: String) {
        finished = true
        title.setText(R.string.wifi_done_title)
        status.text = getString(R.string.wifi_done, serial, ssid)
        progress.visibility = View.GONE
        list.removeAllViews()
        action.setText(R.string.wifi_close)
    }

    private fun showMessage(message: String, searchAgain: Boolean = true) {
        status.text = message
        progress.visibility = View.GONE
        list.removeAllViews()
        if (searchAgain) addItem(getString(R.string.wifi_search_again), getString(R.string.wifi_search_again_detail)) { startSearch() }
    }

    // ---- itens da lista ----

    private fun addItem(label: String, detail: String, onClick: () -> Unit) {
        val item = layoutInflater.inflate(R.layout.item_trocar_wifi, list, false)
        item.findViewById<TextView>(R.id.wifi_item_label).text = label
        item.findViewById<TextView>(R.id.wifi_item_detail).text = detail
        item.setOnClickListener { onClick() }
        list.addView(item)
    }

    private fun passwordField() = EditText(this).apply {
        hint = getString(R.string.wifi_password)
        // visível: quem digita a senha do Wi-Fi da casa precisa conferir o que escreveu
        inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD
    }

    private fun padded(view: View): View {
        val px = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, 20f, resources.displayMetrics).toInt()
        return LinearLayout(this).apply {
            setPadding(px, px / 2, px, 0)
            addView(view, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
        }
    }

    private fun signal(rssi: Int) = getString(
        when {
            rssi >= -60 -> R.string.wifi_signal_strong
            rssi >= -75 -> R.string.wifi_signal_ok
            else -> R.string.wifi_signal_weak
        },
    )

    private companion object {
        const val BRACELET_PREFIX = "EW-"
        /** Senha fixa da rede da pulseira (PROV_AP_PASSWORD no firmware). Não é segredo: a troca vai cifrada. */
        const val BRACELET_AP_PASSWORD = "elderwatch"
        const val SCAN_EVERY_MS = 5000L
        /** Só pulseiras vistas nos últimos 30 s (ScanResult.timestamp é em µs desde o boot). */
        const val FRESH_SCAN_US = 30_000_000L
        /** wifi_auth_mode_t do ESP-IDF: 0 = rede aberta. */
        const val OPEN_SECURITY = 0
        /** Rede padrão do ponto de acesso do ESP-IDF (a pulseira é 192.168.4.1). */
        const val BRACELET_SUBNET = "192.168.4."
    }
}
