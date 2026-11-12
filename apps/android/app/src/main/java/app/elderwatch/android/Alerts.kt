package app.elderwatch.android

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException

/** Mudança de alerta anunciada pelo tempo real: `{"type":"alert","alertId":…,"change":…}`. */
data class AlertChange(val alertId: String, val change: String)

/** O que o alarme precisa saber de um alerta (`GET /api/alerts/:id`). */
data class AlertInfo(
    val id: String,
    val trigger: String,
    val status: String,
    val acknowledged: Boolean,
    val elderName: String,
    val triggeredAt: String,
) {
    /** Toca enquanto o alerta está aberto e ninguém respondeu "Estou a caminho". */
    val ringing: Boolean get() = status == "open" && !acknowledged

    val title: String get() = if (trigger == "fall") "$elderName pode ter caído" else "$elderName pediu ajuda"
}

object Alerts {
    private val clock = DateTimeFormatter.ofPattern("HH:mm")

    fun parseChange(data: String): AlertChange? {
        val o = parseObject(data) ?: return null
        if (o.optString("type") != "alert") return null
        val id = o.optString("alertId")
        val change = o.optString("change")
        if (id.isEmpty() || change.isEmpty()) return null
        return AlertChange(id, change)
    }

    fun parseInfo(json: String): AlertInfo? {
        val o = parseObject(json) ?: return null
        val elder = o.optJSONObject("elder") ?: return null
        val id = o.optString("id")
        if (id.isEmpty()) return null
        return AlertInfo(
            id = id,
            trigger = o.optString("trigger"),
            status = o.optString("status"),
            acknowledged = !o.isNull("ack"),
            elderName = elder.optString("name"),
            triggeredAt = o.optString("triggeredAt"),
        )
    }

    /** IDs da lista de `GET /api/alerts/active`. */
    fun parseActiveIds(json: String): List<String> {
        val arr = try {
            JSONArray(json)
        } catch (e: JSONException) {
            return emptyList()
        }
        return (0 until arr.length()).mapNotNull { i -> arr.optJSONObject(i)?.optString("id")?.takeIf { it.isNotEmpty() } }
    }

    /** Horário ISO do servidor no relógio do celular: "2026-11-12T16:26:53Z" vira "13:26" em Brasília. */
    fun clockTime(iso: String, zone: ZoneId = ZoneId.systemDefault()): String = try {
        Instant.parse(iso).atZone(zone).format(clock)
    } catch (e: DateTimeParseException) {
        ""
    }

    private fun parseObject(json: String): JSONObject? = try {
        JSONObject(json)
    } catch (e: JSONException) {
        null
    }
}
