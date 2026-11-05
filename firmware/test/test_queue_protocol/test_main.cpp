// Testes da fila persistente, do protocolo (JSON) e das utilidades (id, semver, token).
#include <unity.h>

#include <ArduinoJson.h>

#include <cstring>
#include <string>
#include <vector>

#include "EventQueue.h"
#include "Protocol.h"
#include "Util.h"

using ew::EventPriority;
using ew::EventQueue;
using ew::MemoryQueueStorage;
using ew::QueueEntry;
namespace proto = ew::proto;

void setUp() {}
void tearDown() {}

// ------------------------------------------------------------------------------- fila ----

void test_fila_envia_alertas_primeiro_e_persiste() {
    MemoryQueueStorage st;
    EventQueue q;
    q.begin(&st, 10);
    q.push(EventPriority::Low, "{\"id\":\"boot\"}");
    q.push(EventPriority::High, "{\"id\":\"alerta\"}");
    q.push(EventPriority::Medium, "{\"id\":\"cancelado\"}");
    std::vector<QueueEntry> next;
    q.peek(10, next);
    TEST_ASSERT_EQUAL_UINT(3, next.size());
    std::string s;
    q.read(next[0], s);
    TEST_ASSERT_EQUAL_STRING("{\"id\":\"alerta\"}", s.c_str());
    // "reinicia": nova fila sobre o mesmo armazenamento
    EventQueue q2;
    q2.begin(&st, 10);
    TEST_ASSERT_EQUAL_UINT(3, q2.size());
    q2.push(EventPriority::Low, "{\"id\":\"novo\"}");
    q2.peek(10, next);
    TEST_ASSERT_EQUAL_UINT32(4, next.back().seq);  // a sequência continua de onde parou
    TEST_ASSERT_TRUE(q2.remove(next[0].seq));
    TEST_ASSERT_EQUAL_UINT(3, q2.size());
}

void test_fila_cheia_descarta_menos_importante_e_nunca_alerta_por_evento_comum() {
    MemoryQueueStorage st;
    EventQueue q;
    q.begin(&st, 4);
    q.push(EventPriority::Low, "boot1");
    q.push(EventPriority::High, "alerta1");
    q.push(EventPriority::Low, "boot2");
    q.push(EventPriority::Medium, "cancel1");
    TEST_ASSERT_TRUE(q.push(EventPriority::High, "alerta2"));  // tira boot1
    TEST_ASSERT_EQUAL_UINT(1, q.count(EventPriority::Low));
    TEST_ASSERT_TRUE(q.push(EventPriority::Low, "boot3"));     // tira boot2
    TEST_ASSERT_TRUE(q.push(EventPriority::Medium, "cancel2"));  // tira boot3
    TEST_ASSERT_EQUAL_UINT(0, q.count(EventPriority::Low));
    TEST_ASSERT_FALSE(q.push(EventPriority::Low, "boot4"));    // não tira alerta nem cancelamento
    TEST_ASSERT_EQUAL_UINT(2, q.count(EventPriority::High));
}

void test_alertas_tem_folga_extra() {
    MemoryQueueStorage st;
    EventQueue q;
    q.begin(&st, 4);
    for (int i = 0; i < 6; ++i) TEST_ASSERT_TRUE(q.push(EventPriority::High, "a"));
    TEST_ASSERT_EQUAL_UINT(6, q.size());  // até 150%
    TEST_ASSERT_TRUE(q.push(EventPriority::High, "a"));
    TEST_ASSERT_EQUAL_UINT(6, q.size());  // a partir daí o mais antigo cede
}

void test_falha_de_gravacao_nao_corrompe_a_fila() {
    MemoryQueueStorage st;
    EventQueue q;
    q.begin(&st, 4);
    st.failWrites = true;
    TEST_ASSERT_FALSE(q.push(EventPriority::High, "a"));
    TEST_ASSERT_EQUAL_UINT(0, q.size());
}

// --------------------------------------------------------------------------- protocolo ----

void test_configuracao_completa_e_valida() {
    const char* json =
        R"({"version":4,"telemetryS":60,"readingEveryS":600,"readingWindowS":30,"alertReadingS":20,"cancelWindowS":15,)"
        R"("sosHoldMs":1000,"offlineVibrateMin":10,"fall":{"freeFallG":0.5,"freeFallMinMs":60,"impactG":2.5,)"
        R"("impactWindowMs":1000,"settleMs":1500,"stillCheckMs":4000,"stillMaxDevG":0.15,"noFreeFallImpactG":3.5,)"
        R"("minOrientationDeg":0}})";
    ew::DeviceConfig c;
    TEST_ASSERT_TRUE(proto::deviceConfigFromJson(json, c));
    TEST_ASSERT_EQUAL_UINT32(4, c.version);
    TEST_ASSERT_EQUAL_UINT32(15, c.cancelWindowS);
    TEST_ASSERT_FLOAT_WITHIN(0.001f, 2.5f, c.fall.impactG);
    // ida e volta
    ew::DeviceConfig back;
    TEST_ASSERT_TRUE(proto::deviceConfigFromJson(proto::deviceConfigToJson(c), back));
    TEST_ASSERT_EQUAL_UINT32(c.fall.stillCheckMs, back.fall.stillCheckMs);
}

void test_configuracao_fora_da_faixa_e_recusada_inteira() {
    ew::DeviceConfig c;
    c.version = 1;
    std::string bad = proto::deviceConfigToJson(c);
    const size_t pos = bad.find("\"cancelWindowS\":15");
    bad.replace(pos, std::strlen("\"cancelWindowS\":15"), "\"cancelWindowS\":2");
    ew::DeviceConfig out;
    out.version = 77;
    TEST_ASSERT_FALSE(proto::deviceConfigFromJson(bad, out));
    TEST_ASSERT_EQUAL_UINT32(77, out.version);  // não alterou
    TEST_ASSERT_FALSE(proto::deviceConfigFromJson("{\"version\":2}", out));
}

void test_resposta_da_telemetria_com_cfg_followup_e_ota() {
    const std::string cfg = proto::deviceConfigToJson(ew::DeviceConfig{});
    const std::string json = std::string(R"({"serverTime":1790530200123,"cfg":)") + cfg +
                             R"(,"followUp":{"alertId":"4f6c2c3e-1f0b-4a57-9d55-0d1f3c1b9a10"},)"
                             R"("ota":{"jobId":"0b7a3f5e-8f9a-4b8e-a1c3-2c1f6a0e9d77","version":"1.0.4",)"
                             R"("url":"/api/device/v1/firmware/0b7a3f5e-8f9a-4b8e-a1c3-2c1f6a0e9d77","size":1180448,)"
                             R"("sha256":"9f2c000000000000000000000000000000000000000000000000000000000abc"}})";
    proto::TelemetryResponse r;
    TEST_ASSERT_TRUE(proto::parseTelemetryResponse(json.data(), json.size(), r));
    TEST_ASSERT_TRUE(r.serverTime == 1790530200123LL);
    TEST_ASSERT_TRUE(r.hasCfg);
    TEST_ASSERT_TRUE(r.followUp);
    TEST_ASSERT_EQUAL_STRING("4f6c2c3e-1f0b-4a57-9d55-0d1f3c1b9a10", r.followUpAlertId.c_str());
    TEST_ASSERT_TRUE(r.hasOta);
    TEST_ASSERT_EQUAL_UINT32(1180448, r.ota.size);
    TEST_ASSERT_EQUAL_STRING("1.0.4", r.ota.version.c_str());
}

void test_resposta_minima_e_ota_malformada() {
    const char* json = R"({"serverTime":5,"followUp":null,"ota":{"jobId":"x","version":"1.0.4","url":"/u","size":10,"sha256":"curto"}})";
    proto::TelemetryResponse r;
    TEST_ASSERT_TRUE(proto::parseTelemetryResponse(json, std::strlen(json), r));
    TEST_ASSERT_FALSE(r.followUp);
    TEST_ASSERT_FALSE(r.hasOta);
    TEST_ASSERT_FALSE(r.hasCfg);
    TEST_ASSERT_FALSE(proto::parseTelemetryResponse("{oops", 5, r));
}

void test_telemetria_gerada_confere_com_o_protocolo() {
    proto::Reading rd[2];
    rd[0].ts = 1790530180000LL;
    rd[0].hr = 74;
    rd[0].spo2 = 97;
    rd[0].q = 0.921f;
    rd[1].ts = 1790530190000LL;
    rd[1].hr = 400;  // fora da faixa → null
    rd[1].spo2 = -1;
    rd[1].alertMode = true;
    proto::TelemetryData d;
    d.fw = "1.0.3";
    d.boot = 17;
    d.uptimeS = 3605;
    d.tsMs = 1790530200000LL;
    d.batteryPct = 64;
    d.batteryMv = 3871;
    d.charging = -1;
    d.ssid = "Souza_Casa";
    d.rssi = -58;
    d.onWrist = 1;
    d.hasMotion = true;
    d.still = true;
    d.stillMs = 57000;
    d.queue = 0;
    d.hasHeap = true;
    d.heap = 154320;
    d.cfgVersion = 3;
    d.readings = rd;
    d.readingCount = 2;
    std::string out;
    proto::buildTelemetry(d, out);
    JsonDocument doc;
    TEST_ASSERT_FALSE(deserializeJson(doc, out));
    TEST_ASSERT_EQUAL_STRING("1.0.3", doc["fw"]);
    TEST_ASSERT_TRUE(doc["ts"].as<int64_t>() == 1790530200000LL);
    TEST_ASSERT_TRUE(doc["battery"]["charging"].isNull());
    TEST_ASSERT_EQUAL_INT(64, doc["battery"]["pct"].as<int>());
    TEST_ASSERT_TRUE(doc["onWrist"].as<bool>());
    TEST_ASSERT_EQUAL_INT(57000, doc["motion"]["stillMs"].as<int>());
    TEST_ASSERT_EQUAL_INT(74, doc["readings"][0]["hr"].as<int>());
    TEST_ASSERT_FLOAT_WITHIN(0.001, 0.92, doc["readings"][0]["q"].as<double>());
    TEST_ASSERT_EQUAL_STRING("routine", doc["readings"][0]["mode"]);
    TEST_ASSERT_TRUE(doc["readings"][1]["hr"].isNull());
    TEST_ASSERT_EQUAL_STRING("alert", doc["readings"][1]["mode"]);
}

void test_evento_de_alerta_com_medidas_arredondadas() {
    proto::AlertEventData a;
    a.id = "5d1c9a7e0b3f4e2a8c6d1f0e9b7a3c21";
    a.trigger = ew::Trigger::Fall;
    a.triggeredAt = 1790530325000LL;
    a.windowEndedAt = 1790530340000LL;
    a.fw = "1.0.3";
    a.battery = 63;
    a.hr = 75;
    a.spo2 = 97;
    a.hasFall = true;
    a.fall = ew::FallFeatures{3.8f, 180, 13.5f, 72.0f, 2.5f};
    const std::string s = proto::buildAlertEvent(a);
    TEST_ASSERT_NOT_EQUAL(std::string::npos, s.find("\"impactG\":3.8,"));
    TEST_ASSERT_NOT_EQUAL(std::string::npos, s.find("\"stillS\":13.5"));
    TEST_ASSERT_NOT_EQUAL(std::string::npos, s.find("\"type\":\"alert\""));
    TEST_ASSERT_NOT_EQUAL(std::string::npos, s.find("\"triggeredAt\":1790530325000"));
    // SOS não leva "fall"
    a.trigger = ew::Trigger::Sos;
    TEST_ASSERT_EQUAL(std::string::npos, proto::buildAlertEvent(a).find("\"fall\""));
}

void test_lote_e_resposta_de_eventos() {
    const std::string batch = proto::buildEventsBatch({proto::buildBootEvent("0e9b7a3c215d1c9a7e0b3f4e2a8c6d1f", 1, "1.0.3", "poweron", "ota_0"),
                                                       proto::buildOtaEvent("1e9b7a3c215d1c9a7e0b3f4e2a8c6d1f", 2, "job", "failed", "1.0.4", "sha256_mismatch")});
    JsonDocument doc;
    TEST_ASSERT_FALSE(deserializeJson(doc, batch));
    TEST_ASSERT_EQUAL_INT(2, doc["events"].size());
    TEST_ASSERT_EQUAL_STRING("sha256_mismatch", doc["events"][1]["error"]);

    const char* resp = R"({"serverTime":10,"results":[{"id":"a","status":"created","alertId":"x"},{"id":"b","status":"duplicate"},{"id":"c","status":"ignored","reason":"device_inactive"},{"id":"d","status":"invalid"}]})";
    int64_t st = 0;
    std::vector<proto::EventResult> rs;
    TEST_ASSERT_TRUE(proto::parseEventsResponse(resp, std::strlen(resp), st, rs));
    TEST_ASSERT_EQUAL_UINT(4, rs.size());
    TEST_ASSERT_TRUE(rs[0].status == proto::EventStatus::Created);
    TEST_ASSERT_EQUAL_STRING("x", rs[0].alertId.c_str());
    TEST_ASSERT_TRUE(rs[1].status == proto::EventStatus::Duplicate);
    TEST_ASSERT_TRUE(rs[2].status == proto::EventStatus::Ignored);
    TEST_ASSERT_TRUE(rs[3].status == proto::EventStatus::Invalid);
}

void test_horarios_relativos_resolvidos_no_envio() {
    proto::CancelEventData c;
    c.id = "0e9b7a3c215d1c9a7e0b3f4e2a8c6d1f";
    c.fw = "1.0.3";
    const std::string stored = proto::withRelativeTimes(proto::buildAlertCancelledEvent(c), 5,
                                                        {{"triggeredAt", 10000}, {"cancelledAt", 14000}});
    std::string out;
    TEST_ASSERT_FALSE(proto::resolveEventTimes(stored, 5, 20000, 0, out));  // hora ainda desconhecida
    TEST_ASSERT_TRUE(proto::resolveEventTimes(stored, 5, 20000, 1790000000000LL, out));
    JsonDocument doc;
    deserializeJson(doc, out);
    TEST_ASSERT_TRUE(doc["triggeredAt"].as<int64_t>() == 1790000000000LL - 10000);
    TEST_ASSERT_TRUE(doc["cancelledAt"].as<int64_t>() == 1790000000000LL - 6000);
    TEST_ASSERT_TRUE(doc["_rel"].isNull());
    // outro boot: usa a hora do envio
    TEST_ASSERT_TRUE(proto::resolveEventTimes(stored, 6, 20000, 1790000000000LL, out));
    deserializeJson(doc, out);
    TEST_ASSERT_TRUE(doc["triggeredAt"].as<int64_t>() == 1790000000000LL);
    std::string id, type;
    TEST_ASSERT_TRUE(proto::eventMeta(out, id, type));
    TEST_ASSERT_EQUAL_STRING("alert_cancelled", type.c_str());
}

// ----------------------------------------------------------------------------- utilidades ----

void test_utilidades() {
    const uint8_t bytes[16] = {0x5d, 0x1c, 0x9a, 0x7e, 0x0b, 0x3f, 0x4e, 0x2a, 0x8c, 0x6d, 0x1f, 0x0e, 0x9b, 0x7a, 0x3c, 0x21};
    char id[33];
    ew::formatEventId(bytes, id);
    TEST_ASSERT_EQUAL_STRING("5d1c9a7e0b3f4e2a8c6d1f0e9b7a3c21", id);
    TEST_ASSERT_TRUE(ew::isValidEventId(id));
    TEST_ASSERT_FALSE(ew::isValidEventId("5D1C"));

    TEST_ASSERT_TRUE(ew::compareSemver("1.0.4", "1.0.3") > 0);
    TEST_ASSERT_TRUE(ew::compareSemver("1.0.10", "1.0.9") > 0);
    TEST_ASSERT_TRUE(ew::compareSemver("2.0.0", "10.0.0") < 0);
    TEST_ASSERT_EQUAL_INT(0, ew::compareSemver("1.0.3", "1.0.3"));
    TEST_ASSERT_FALSE(ew::isValidSemver("1.0"));
    TEST_ASSERT_FALSE(ew::isValidSemver("01.0.0"));

    char serial[33];
    const std::string token = std::string("ewd.EW-0001.") + std::string(43, 'a');
    TEST_ASSERT_TRUE(ew::serialFromToken(token.c_str(), serial, sizeof(serial)));
    TEST_ASSERT_EQUAL_STRING("EW-0001", serial);
    TEST_ASSERT_FALSE(ew::isValidDeviceToken("ewd.ew-0001.aaaa"));
    TEST_ASSERT_FALSE(ew::isValidDeviceToken((std::string("ewd.EW-0001.") + std::string(42, 'a') + "!").c_str()));
}

int main() {
    UNITY_BEGIN();
    RUN_TEST(test_fila_envia_alertas_primeiro_e_persiste);
    RUN_TEST(test_fila_cheia_descarta_menos_importante_e_nunca_alerta_por_evento_comum);
    RUN_TEST(test_alertas_tem_folga_extra);
    RUN_TEST(test_falha_de_gravacao_nao_corrompe_a_fila);
    RUN_TEST(test_configuracao_completa_e_valida);
    RUN_TEST(test_configuracao_fora_da_faixa_e_recusada_inteira);
    RUN_TEST(test_resposta_da_telemetria_com_cfg_followup_e_ota);
    RUN_TEST(test_resposta_minima_e_ota_malformada);
    RUN_TEST(test_telemetria_gerada_confere_com_o_protocolo);
    RUN_TEST(test_evento_de_alerta_com_medidas_arredondadas);
    RUN_TEST(test_lote_e_resposta_de_eventos);
    RUN_TEST(test_horarios_relativos_resolvidos_no_envio);
    RUN_TEST(test_utilidades);
    return UNITY_END();
}
