#pragma once
// Protocolo pulseira ↔ servidor, versão 1 — espelho de packages/shared/src/device-protocol.ts
// e de docs/PROTOCOLO.md. Os nomes dos campos, as faixas e os padrões são os mesmos; qualquer
// mudança precisa ser feita nos três lugares.
//
// Este arquivo não depende do Arduino (só ArduinoJson e a biblioteca padrão) e é testado no
// computador (test/test_protocol).
#include <ArduinoJson.h>

#include <cstddef>
#include <cstdint>
#include <string>
#include <vector>

#include "DeviceConfig.h"
#include "Types.h"

namespace ew {
namespace proto {

constexpr const char* kPrefix = "/api/device/v1";

/// Leitura de batimentos/oxigenação. `hr`/`spo2` < 0 = null.
struct Reading {
    int64_t ts = 0;
    int16_t hr = -1;
    int16_t spo2 = -1;
    float q = 0.0f;
    bool alertMode = false;
};

/// Corpo de POST /telemetry. Campos tri-estado: -1 = null, 0 = false, 1 = true.
struct TelemetryData {
    const char* fw = "";
    uint32_t boot = 0;
    uint32_t uptimeS = 0;
    int64_t tsMs = 0;
    uint8_t batteryPct = 0;
    uint16_t batteryMv = 0;
    int8_t charging = -1;
    const char* ssid = "";
    int16_t rssi = 0;
    int8_t onWrist = -1;
    bool hasMotion = false;
    bool still = false;
    uint32_t stillMs = 0;
    uint32_t queue = 0;
    bool hasHeap = false;
    uint32_t heap = 0;
    uint32_t cfgVersion = 0;
    // diagnóstico do sensor óptico no último trecho analisado (calibração no pulso)
    bool hasPpg = false;
    uint32_t ppgDc = 0;
    float ppgPerf = 0.0f;
    float ppgCorr = 0.0f;
    float ppgQ = 0.0f;
    float ppgSat = 0.0f;
    int16_t ppgHr = 0;
    uint8_t ppgLed = 0;
    const Reading* readings = nullptr;
    size_t readingCount = 0;
};
void buildTelemetry(const TelemetryData& d, std::string& out);

struct OtaOffer {
    std::string jobId;
    std::string version;
    std::string url;
    std::string sha256;
    uint32_t size = 0;
};

struct TelemetryResponse {
    int64_t serverTime = 0;
    bool hasCfg = false;
    DeviceConfig cfg;
    bool cfgRejected = false;  ///< veio "cfg" mas fora das faixas: mantém a configuração atual
    bool followUp = false;
    std::string followUpAlertId;
    bool hasOta = false;
    OtaOffer ota;
};
bool parseTelemetryResponse(const char* json, size_t len, TelemetryResponse& out, std::string* error = nullptr);

/// Configuração completa (todos os campos obrigatórios e dentro das faixas do protocolo).
bool parseDeviceConfig(JsonVariantConst v, DeviceConfig& out);
void writeDeviceConfig(const DeviceConfig& c, JsonObject out);
std::string deviceConfigToJson(const DeviceConfig& c);
bool deviceConfigFromJson(const std::string& json, DeviceConfig& out);

// ------------------------------------------------------------------------------- eventos ----

struct AlertEventData {
    const char* id = "";
    Trigger trigger = Trigger::Sos;
    int64_t triggeredAt = 0;
    int64_t windowEndedAt = 0;
    const char* fw = "";
    int16_t battery = -1;  ///< -1 = null
    int16_t hr = -1;
    int16_t spo2 = -1;
    bool hasFall = false;
    FallFeatures fall{};
};
std::string buildAlertEvent(const AlertEventData& d);

struct CancelEventData {
    const char* id = "";
    Trigger trigger = Trigger::Sos;
    int64_t triggeredAt = 0;
    int64_t cancelledAt = 0;
    const char* fw = "";
    bool hasFall = false;
    FallFeatures fall{};
};
std::string buildAlertCancelledEvent(const CancelEventData& d);

/// `reset`: poweron | software | panic | watchdog | brownout | deepsleep | other.
std::string buildBootEvent(const char* id, int64_t at, const char* fw, const char* reset, const char* partition);
/// `status`: downloading | installed | succeeded | failed | rolled_back | postponed. `error` pode ser nullptr.
std::string buildOtaEvent(const char* id, int64_t at, const char* jobId, const char* status, const char* version,
                          const char* error);
std::string buildEventsBatch(const std::vector<std::string>& events);

enum class EventStatus : uint8_t { Created, Duplicate, Ignored, Invalid, Unknown };
struct EventResult {
    std::string id;
    EventStatus status = EventStatus::Unknown;
    std::string alertId;
    std::string reason;
};
bool parseEventsResponse(const char* json, size_t len, int64_t& serverTime, std::vector<EventResult>& out);

// ----------------------------------------------------------- horários sem relógio válido ----
//
// Um evento criado antes de a pulseira saber a hora (sem SNTP e sem resposta do servidor) é
// gravado na fila com os horários relativos ao boot em "_rel": {"boot": N, "up": {campo: ms}}.
// No envio, se ainda for o mesmo boot e a hora já for conhecida, os campos viram horários
// absolutos; se o boot mudou, usa-se a hora do envio (melhor aproximação disponível).

/// Acrescenta "_rel" ao evento para os campos informados (nome do campo → uptime em ms).
std::string withRelativeTimes(const std::string& eventJson, uint32_t boot,
                              const std::vector<std::pair<const char*, uint32_t>>& fields);
/// Prepara o evento para envio. Retorna false se a hora atual ainda é desconhecida (epochNowMs <= 0).
bool resolveEventTimes(const std::string& stored, uint32_t boot, uint32_t uptimeNowMs, int64_t epochNowMs,
                       std::string& out);
/// Lê "id" e "type" de um evento armazenado.
bool eventMeta(const std::string& stored, std::string& id, std::string& type);

/// Arredonda para `decimals` casas (evita "3.799999952" no JSON).
double roundTo(double v, int decimals);

}  // namespace proto
}  // namespace ew
