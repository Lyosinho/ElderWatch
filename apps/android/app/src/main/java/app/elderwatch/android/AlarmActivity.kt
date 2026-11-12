package app.elderwatch.android

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import android.widget.Button
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.core.content.ContextCompat

/** Tela cheia do alarme, por cima da tela de bloqueio, como um despertador. */
class AlarmActivity : ComponentActivity() {
    private var alertId = ""

    private val stopped = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.getStringExtra(AlertService.EXTRA_ALERT) == alertId) finish()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        showOverLockScreen()
        setContentView(R.layout.activity_alarm)
        ContextCompat.registerReceiver(this, stopped, IntentFilter(AlertService.ACTION_ALARM_STOPPED), ContextCompat.RECEIVER_NOT_EXPORTED)
        bind(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        bind(intent)
    }

    override fun onDestroy() {
        unregisterReceiver(stopped)
        super.onDestroy()
    }

    private fun bind(intent: Intent) {
        alertId = intent.getStringExtra(EXTRA_ID).orEmpty()
        findViewById<TextView>(R.id.alarm_title).text = intent.getStringExtra(EXTRA_TITLE)
        findViewById<TextView>(R.id.alarm_time).text = getString(R.string.alarm_text, intent.getStringExtra(EXTRA_TIME).orEmpty())
        findViewById<Button>(R.id.alarm_on_the_way).setOnClickListener {
            startService(AlertService.intent(this, AlertService.ACTION_ON_THE_WAY, alertId))
            finish()
        }
        findViewById<Button>(R.id.alarm_open).setOnClickListener {
            startService(AlertService.intent(this, AlertService.ACTION_SILENCE, alertId))
            startActivity(MainActivity.intent(this, "/alertas/$alertId"))
            finish()
        }
        findViewById<Button>(R.id.alarm_silence).setOnClickListener {
            startService(AlertService.intent(this, AlertService.ACTION_SILENCE, alertId))
            finish()
        }
    }

    private fun showOverLockScreen() {
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    companion object {
        private const val EXTRA_ID = "id"
        private const val EXTRA_TITLE = "title"
        private const val EXTRA_TIME = "time"

        fun intent(context: Context, id: String, title: String, time: String): Intent =
            Intent(context, AlarmActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                .putExtra(EXTRA_ID, id)
                .putExtra(EXTRA_TITLE, title)
                .putExtra(EXTRA_TIME, time)
    }
}
