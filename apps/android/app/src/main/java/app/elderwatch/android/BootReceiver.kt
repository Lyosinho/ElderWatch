package app.elderwatch.android

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.SystemClock
import androidx.core.content.ContextCompat

/**
 * Volta a acompanhar os alertas depois de reiniciar o celular, atualizar o app ou o sistema fechar o
 * processo (a Xiaomi fecha ao tirar o app das recentes): o vigia confere a cada 15 min.
 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action !in ACTIONS) return
        if (!Api.hasSession()) {
            Watchdog.cancel(context)
            return
        }
        if (AlertService.running) return
        // sem a liberação da bateria, o Android 12+ não deixa religar o serviço em segundo plano
        runCatching { ContextCompat.startForegroundService(context, AlertService.intent(context)) }
    }

    private companion object {
        val ACTIONS = setOf(Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED, Watchdog.ACTION)
    }
}

/** Alarmes que religam o serviço: a cada 15 min (inexato, o sistema agrupa) e logo depois de o app sair das recentes. */
object Watchdog {
    const val ACTION = "app.elderwatch.android.WATCHDOG"
    private const val EVERY_MS = 15 * 60_000L
    private const val SOON_MS = 2_000L
    private const val REPEATING = 0
    private const val ONCE = 1

    fun schedule(context: Context) {
        val first = SystemClock.elapsedRealtime() + EVERY_MS
        alarms(context).setInexactRepeating(AlarmManager.ELAPSED_REALTIME_WAKEUP, first, EVERY_MS, pending(context, REPEATING))
    }

    fun soon(context: Context) {
        alarms(context).set(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + SOON_MS, pending(context, ONCE))
    }

    fun cancel(context: Context) {
        alarms(context).cancel(pending(context, REPEATING))
        alarms(context).cancel(pending(context, ONCE))
    }

    private fun alarms(context: Context) = context.getSystemService(AlarmManager::class.java)

    private fun pending(context: Context, code: Int): PendingIntent =
        PendingIntent.getBroadcast(
            context,
            code,
            Intent(context, BootReceiver::class.java).setAction(ACTION),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
}
