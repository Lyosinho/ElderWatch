package app.elderwatch.android

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SseParserTest {
    private fun messages(vararg lines: String): List<String> {
        val parser = SseParser()
        return lines.mapNotNull(parser::feed)
    }

    @Test
    fun mensagemTerminaNaLinhaEmBranco() {
        assertEquals(listOf("""{"type":"hello"}"""), messages("""data: {"type":"hello"}""", ""))
    }

    @Test
    fun ignoraPingERetry() {
        assertEquals(emptyList<String>(), messages("retry: 3000", "", ": ping", ""))
    }

    @Test
    fun juntaVariasLinhasDeData() {
        assertEquals(listOf("a\nb"), messages("data: a", "data: b", ""))
    }

    @Test
    fun mensagemIncompletaEspera() {
        val parser = SseParser()
        assertNull(parser.feed("data: x"))
        assertEquals("x", parser.feed(""))
        assertNull(parser.feed(""))
    }
}
