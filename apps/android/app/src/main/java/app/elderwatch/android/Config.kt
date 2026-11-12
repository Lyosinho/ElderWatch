package app.elderwatch.android

import android.net.Uri

/** Endereço do servidor (painel + API), definido na compilação com -PelderwatchUrl=... */
object Config {
    val baseUrl: String = BuildConfig.BASE_URL.trimEnd('/')
    val host: String = Uri.parse(baseUrl).host.orEmpty()
    const val SESSION_COOKIE = "ew_session"
    val userAgentSuffix = "ElderWatchAndroid/${BuildConfig.VERSION_NAME}"
}
