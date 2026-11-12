package app.elderwatch.android

/**
 * Lê um fluxo text/event-stream linha a linha. O servidor manda `data: <JSON>` por mensagem, sem campo
 * `event:`, e um comentário `: ping` a cada 20 s (apps/api/src/realtime/sse.ts).
 */
class SseParser {
    private val data = StringBuilder()
    private var hasData = false

    /** Recebe uma linha sem a quebra; devolve o `data` da mensagem quando a linha em branco a fecha. */
    fun feed(line: String): String? {
        if (line.isEmpty()) return flush()
        if (line.startsWith(":")) return null
        val colon = line.indexOf(':')
        val field = if (colon < 0) line else line.substring(0, colon)
        if (field != "data") return null
        val value = if (colon < 0) "" else line.substring(colon + 1).removePrefix(" ")
        if (hasData) data.append('\n')
        data.append(value)
        hasData = true
        return null
    }

    private fun flush(): String? {
        if (!hasData) return null
        val out = data.toString()
        data.setLength(0)
        hasData = false
        return out
    }
}
