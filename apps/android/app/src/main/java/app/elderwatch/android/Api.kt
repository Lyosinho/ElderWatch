package app.elderwatch.android

import android.webkit.CookieManager
import java.net.HttpURLConnection
import java.net.URL

/** Chamadas à API com a sessão do WebView: o login do app é o mesmo login do painel. */
object Api {
    class Response(val status: Int, val body: String)

    fun sessionCookie(): String? =
        CookieManager.getInstance().getCookie(Config.baseUrl)?.takeIf { it.contains("${Config.SESSION_COOKIE}=") }

    fun hasSession(): Boolean = sessionCookie() != null

    fun connection(path: String): HttpURLConnection {
        val conn = URL(Config.baseUrl + path).openConnection() as HttpURLConnection
        conn.setRequestProperty("Cookie", sessionCookie().orEmpty())
        // proteção CSRF da API: pedidos que mudam dados precisam deste cabeçalho
        conn.setRequestProperty("x-requested-with", "elderwatch")
        conn.setRequestProperty("User-Agent", Config.userAgentSuffix)
        conn.connectTimeout = 10_000
        conn.readTimeout = 15_000
        return conn
    }

    fun get(path: String): Response = send(connection(path))

    fun post(path: String): Response {
        val conn = connection(path)
        conn.requestMethod = "POST"
        conn.doOutput = true
        conn.setFixedLengthStreamingMode(0)
        conn.outputStream.close()
        return send(conn)
    }

    private fun send(conn: HttpURLConnection): Response = try {
        val status = conn.responseCode
        val stream = if (status in 200..299) conn.inputStream else conn.errorStream
        Response(status, stream?.bufferedReader()?.use { it.readText() }.orEmpty())
    } finally {
        conn.disconnect()
    }
}
