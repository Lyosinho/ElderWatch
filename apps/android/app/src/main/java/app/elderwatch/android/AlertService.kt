package app.elderwatch.android

import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import android.widget.Toast
import androidx.core.app.ServiceCompat
import java.io.IOException
import java.net.HttpURLConnection
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/**
 * Fica conectado ao tempo real do painel (`GET /api/stream`) e toca o alarme quando chega uma queda ou
 * um SOS que ninguém atendeu. Roda em primeiro plano para o Android não derrubar a conexão.
 */
class AlertService : Service() {
    @Volatile private var connected = false
    @Volatile private var stream: HttpURLConnection? = null
    private var thread: Thread? = null
    private val worker = Executors.newSingleThreadExecutor()
    private val ringing = ConcurrentHashMap<String, AlertInfo>()
    private val silenced: MutableSet<String> = ConcurrentHashMap.newKeySet()
    private val main = Handler(Looper.getMainLooper())

    private class SessionExpired : Exception()

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        Notifications.createChannels(this)
        Watchdog.schedule(this)
    }

    // A Xiaomi (e outros) fecha o processo junto quando o app sai das recentes: o serviço agenda a própria volta.
    override fun onTaskRemoved(rootIntent: Intent?) {
        if (Api.hasSession()) Watchdog.soon(this)
        super.onTaskRemoved(rootIntent)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        ServiceCompat.startForeground(this, Notifications.ID_MONITOR, Notifications.monitor(this, connected), FGS_TYPE)
        val alertId = intent?.getStringExtra(EXTRA_ALERT)
        when (intent?.action) {
            ACTION_ON_THE_WAY -> alertId?.let { id -> worker.execute { onTheWay(id) } }
            ACTION_SILENCE -> alertId?.let(::silence)
        }
        if (!running) start()
        return START_STICKY
    }

    override fun onDestroy() {
        running = false
        thread?.interrupt()
        stream?.let { conn -> Thread { conn.disconnect() }.start() }
        worker.shutdownNow()
        super.onDestroy()
    }

    private fun start() {
        running = true
        thread = Thread(::loop, "elderwatch-tempo-real").also { it.start() }
    }

    private fun loop() {
        var delayMs = RETRY_MIN_MS
        while (running && Api.hasSession()) {
            try {
                syncActive()
                listen()
                delayMs = RETRY_MIN_MS
            } catch (e: SessionExpired) {
                Notifications.notifySessionEnded(this)
                break
            } catch (e: Exception) {
                Log.w(TAG, "tempo real caiu: ${e.message}")
            }
            setConnected(false)
            if (!pause(delayMs)) break
            delayMs = (delayMs * 2).coerceAtMost(RETRY_MAX_MS)
        }
        running = false
        stopSelf()
    }

    private fun listen() {
        val conn = Api.connection("/api/stream")
        conn.readTimeout = STREAM_TIMEOUT_MS
        conn.setRequestProperty("Accept", "text/event-stream")
        stream = conn
        try {
            checkStatus(conn.responseCode)
            setConnected(true)
            val parser = SseParser()
            conn.inputStream.bufferedReader().use { reader ->
                while (running) {
                    val line = reader.readLine() ?: break
                    val data = parser.feed(line) ?: continue
                    val change = Alerts.parseChange(data) ?: continue
                    worker.execute { refresh(change.alertId) }
                }
            }
        } finally {
            stream = null
            conn.disconnect()
        }
    }

    private fun checkStatus(status: Int) {
        if (status == 401 || status == 403) throw SessionExpired()
        if (status != 200) throw IOException("HTTP $status")
    }

    /** Alertas que abriram enquanto a conexão estava caída também tocam. */
    private fun syncActive() {
        val res = Api.get("/api/alerts/active")
        checkStatus(res.status)
        val open = Alerts.parseActiveIds(res.body).toSet()
        ringing.keys.filterNot(open::contains).forEach(::stopAlarm)
        open.forEach { id -> worker.execute { refresh(id) } }
    }

    private fun refresh(id: String) {
        val res = try {
            Api.get("/api/alerts/$id")
        } catch (e: IOException) {
            return
        }
        if (res.status != 200) return
        val info = Alerts.parseInfo(res.body) ?: return
        if (info.ringing) startAlarm(info) else stopAlarm(id)
    }

    private fun startAlarm(info: AlertInfo) {
        if (ringing.put(info.id, info) != null) return
        notifyAlarm(info)
        // entrega no celular confirmada, como faz o painel ao mostrar o alerta (RN03)
        worker.execute { runCatching { Api.post("/api/alerts/${info.id}/displayed") } }
    }

    private fun notifyAlarm(info: AlertInfo) {
        getSystemService(NotificationManager::class.java)
            .notify(info.id, Notifications.ID_ALARM, Notifications.alarm(this, info, info.id in silenced))
    }

    private fun stopAlarm(id: String) {
        ringing.remove(id) ?: return
        silenced.remove(id)
        getSystemService(NotificationManager::class.java).cancel(id, Notifications.ID_ALARM)
        sendBroadcast(Intent(ACTION_ALARM_STOPPED).setPackage(packageName).putExtra(EXTRA_ALERT, id))
    }

    private fun silence(id: String) {
        silenced.add(id)
        // atualizar em silêncio não interrompe o som insistente que já está tocando; cancelar interrompe
        getSystemService(NotificationManager::class.java).cancel(id, Notifications.ID_ALARM)
        ringing[id]?.let(::notifyAlarm)
    }

    private fun onTheWay(id: String) {
        val ok = try {
            Api.post("/api/alerts/$id/on-the-way").status == 200
        } catch (e: IOException) {
            false
        }
        if (ok) {
            stopAlarm(id)
            return
        }
        main.post { Toast.makeText(this, R.string.on_the_way_failed, Toast.LENGTH_LONG).show() }
    }

    private fun setConnected(value: Boolean) {
        if (connected == value) return
        connected = value
        getSystemService(NotificationManager::class.java).notify(Notifications.ID_MONITOR, Notifications.monitor(this, value))
    }

    private fun pause(ms: Long): Boolean = try {
        Thread.sleep(ms)
        true
    } catch (e: InterruptedException) {
        false
    }

    companion object {
        private const val TAG = "ElderWatch"
        const val ACTION_ON_THE_WAY = "app.elderwatch.android.ON_THE_WAY"
        const val ACTION_SILENCE = "app.elderwatch.android.SILENCE"
        const val ACTION_ALARM_STOPPED = "app.elderwatch.android.ALARM_STOPPED"
        const val EXTRA_ALERT = "alertId"
        private const val RETRY_MIN_MS = 3_000L
        private const val RETRY_MAX_MS = 60_000L
        // o servidor manda ": ping" a cada 20 s; 60 s sem nada é conexão morta
        private const val STREAM_TIMEOUT_MS = 60_000
        private val FGS_TYPE = if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0

        /** Ligado enquanto a conexão com o tempo real está ativa ou tentando reconectar. */
        @Volatile var running = false
            private set

        fun intent(context: Context, action: String? = null, alertId: String? = null): Intent =
            Intent(context, AlertService::class.java).setAction(action).putExtra(EXTRA_ALERT, alertId)
    }
}
