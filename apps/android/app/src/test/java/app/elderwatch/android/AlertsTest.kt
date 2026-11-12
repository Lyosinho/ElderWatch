package app.elderwatch.android

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.ZoneId

class AlertsTest {
    private val sos = """{"id":"a1","trigger":"sos","status":"open","ack":null,
        "elder":{"name":"João da Silva"},"triggeredAt":"2026-11-12T16:26:53.636Z"}"""

    @Test
    fun eventoDeAlerta() {
        val change = Alerts.parseChange("""{"type":"alert","alertId":"a1","elderId":"e1","change":"created"}""")
        assertEquals(AlertChange("a1", "created"), change)
    }

    @Test
    fun outrosEventosSaoIgnorados() {
        assertNull(Alerts.parseChange("""{"type":"person","elderId":"e1"}"""))
        assertNull(Alerts.parseChange("""{"type":"hello","serverTime":1}"""))
        assertNull(Alerts.parseChange("não é json"))
    }

    @Test
    fun sosAbertoSemRespostaToca() {
        val info = Alerts.parseInfo(sos)!!
        assertTrue(info.ringing)
        assertEquals("João da Silva pediu ajuda", info.title)
    }

    @Test
    fun quedaComEstouACaminhoParaDeTocar() {
        val info = Alerts.parseInfo(
            """{"id":"a2","trigger":"fall","status":"open","ack":{"by":{"name":"Ana"},"at":"2026-11-12T16:30:00Z"},
            "elder":{"name":"João da Silva"},"triggeredAt":"2026-11-12T16:26:53Z"}""",
        )!!
        assertFalse(info.ringing)
        assertEquals("João da Silva pode ter caído", info.title)
    }

    @Test
    fun alertaEncerradoOuCanceladoNaoToca() {
        assertFalse(Alerts.parseInfo(sos.replace("\"open\"", "\"closed\""))!!.ringing)
        assertFalse(Alerts.parseInfo(sos.replace("\"open\"", "\"cancelled\""))!!.ringing)
    }

    @Test
    fun listaDeAlertasAtivos() {
        assertEquals(listOf("a1", "a2"), Alerts.parseActiveIds("""[{"id":"a1"},{"id":"a2"}]"""))
        assertEquals(emptyList<String>(), Alerts.parseActiveIds("{}"))
    }

    @Test
    fun horarioNoFusoDoCelular() {
        assertEquals("13:26", Alerts.clockTime("2026-11-12T16:26:53.636Z", ZoneId.of("America/Sao_Paulo")))
        assertEquals("", Alerts.clockTime("ontem"))
    }
}
