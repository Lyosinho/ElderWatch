package app.elderwatch.android

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.media.AudioAttributes
import android.media.RingtoneManager
import androidx.core.app.NotificationCompat

object Notifications {
    private const val CHANNEL_ALERTS = "alertas"
    private const val CHANNEL_MONITOR = "conexao"
    private const val CHANNEL_NOTICES = "avisos"
    const val ID_MONITOR = 1
    const val ID_ALARM = 2
    private const val ID_SESSION = 3
    private const val FLAGS = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

    fun createChannels(context: Context) {
        val alarmSound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
            ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
        // volume de alarme: toca mesmo com o celular no silencioso ou no vibrar
        val alarmAudio = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()
        val alerts = NotificationChannel(CHANNEL_ALERTS, context.getString(R.string.channel_alerts), NotificationManager.IMPORTANCE_HIGH).apply {
            description = context.getString(R.string.channel_alerts_desc)
            setSound(alarmSound, alarmAudio)
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 800, 400, 800, 400, 800)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            setBypassDnd(true)
        }
        val monitor = NotificationChannel(CHANNEL_MONITOR, context.getString(R.string.channel_monitor), NotificationManager.IMPORTANCE_MIN).apply {
            description = context.getString(R.string.channel_monitor_desc)
            setShowBadge(false)
        }
        val notices = NotificationChannel(CHANNEL_NOTICES, context.getString(R.string.channel_notices), NotificationManager.IMPORTANCE_DEFAULT)
        context.getSystemService(NotificationManager::class.java).createNotificationChannels(listOf(alerts, monitor, notices))
    }

    fun monitor(context: Context, connected: Boolean): Notification {
        val text = if (connected) R.string.monitor_on else R.string.monitor_reconnecting
        return NotificationCompat.Builder(context, CHANNEL_MONITOR)
            .setSmallIcon(R.drawable.ic_stat_elderwatch)
            .setContentTitle(context.getString(R.string.monitor_title))
            .setContentText(context.getString(text))
            .setOngoing(true)
            .setContentIntent(openPanel(context, null))
            .build()
    }

    fun alarm(context: Context, info: AlertInfo, silent: Boolean): Notification {
        val time = Alerts.clockTime(info.triggeredAt)
        val screen = PendingIntent.getActivity(context, info.id.hashCode(), AlarmActivity.intent(context, info.id, info.title, time), FLAGS)
        val onTheWay = PendingIntent.getForegroundService(
            context,
            info.id.hashCode() + 1,
            AlertService.intent(context, AlertService.ACTION_ON_THE_WAY, info.id),
            FLAGS,
        )
        val builder = NotificationCompat.Builder(context, CHANNEL_ALERTS)
            .setSmallIcon(R.drawable.ic_stat_elderwatch)
            .setContentTitle(info.title)
            .setContentText(context.getString(R.string.alarm_text, time))
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setSilent(silent)
            .setContentIntent(screen)
            .addAction(0, context.getString(R.string.on_the_way), onTheWay)
            .addAction(0, context.getString(R.string.open_panel), openPanel(context, "/alertas/${info.id}"))
        // silenciado, o alerta fica na lista sem reabrir a tela cheia
        if (!silent) builder.setFullScreenIntent(screen, true)
        val notification = builder.build()
        // repete o som até alguém responder, como um despertador
        if (!silent) notification.flags = notification.flags or Notification.FLAG_INSISTENT
        return notification
    }

    fun notifySessionEnded(context: Context) {
        val notification = NotificationCompat.Builder(context, CHANNEL_NOTICES)
            .setSmallIcon(R.drawable.ic_stat_elderwatch)
            .setContentTitle(context.getString(R.string.session_ended_title))
            .setContentText(context.getString(R.string.session_ended_text))
            .setAutoCancel(true)
            .setContentIntent(openPanel(context, null))
            .build()
        context.getSystemService(NotificationManager::class.java).notify(ID_SESSION, notification)
    }

    fun openPanel(context: Context, path: String?): PendingIntent =
        PendingIntent.getActivity(context, path.hashCode(), MainActivity.intent(context, path), FLAGS)
}
