#include "Protocol.h"

#include <cmath>
#include <cstring>

namespace ew {
namespace proto {

double roundTo(double v, int decimals) {
    const double f = std::pow(10.0, decimals);
    return std::round(v * f) / f;
}

namespace {

template <typename T>
T clampv(T v, T lo, T hi) {
    return v < lo ? lo : (v > hi ? hi : v);
}

void setNullableInt(JsonObject o, const char* key, int v, int lo, int hi) {
    if (v < lo || v > hi) {
        o[key] = nullptr;
    } else {
        o[key] = v;
    }
}

void setTri(JsonObject o, const char* key, int8_t v) {
    if (v < 0) {
        o[key] = nullptr;
    } else {
        o[key] = v != 0;
    }
}

void writeFall(JsonObject parent, const FallFeatures& f) {
    JsonObject o = parent["fall"].to<JsonObject>();
    o["impactG"] = roundTo(clampv(static_cast<double>(f.impactG), 0.0, 32.0), 2);
    o["freeFallMs"] = clampv<uint32_t>(f.freeFallMs, 0, 5000);
    o["stillS"] = roundTo(clampv(static_cast<double>(f.stillS), 0.0, 600.0), 1);
    o["orientationDeg"] = roundTo(clampv(static_cast<double>(f.orientationDeg), 0.0, 180.0), 1);
    o["thresholdG"] = roundTo(clampv(static_cast<double>(f.thresholdG), 0.0, 32.0), 2);
}

std::string truncated(const char* s, size_t maxLen) {
    std::string out = s ? s : "";
    if (out.size() > maxLen) out.resize(maxLen);
    return out;
}

bool readU32(JsonVariantConst v, uint32_t& out) {
    if (!v.is<double>()) return false;
    const double d = v.as<double>();
    if (d < 0 || d > 4294967295.0 || std::floor(d) != d) return false;
    out = static_cast<uint32_t>(d);
    return true;
}

bool readF(JsonVariantConst v, float& out) {
    if (!v.is<double>()) return false;
    out = static_cast<float>(v.as<double>());
    return true;
}

bool isHex(const char* s, size_t len) {
    if (!s || std::strlen(s) != len) return false;
    for (size_t i = 0; i < len; ++i) {
        const char c = s[i];
        if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f'))) return false;
    }
    return true;
}

}  // namespace

void buildTelemetry(const TelemetryData& d, std::string& out) {
    JsonDocument doc;
    doc["fw"] = d.fw;
    doc["boot"] = d.boot;
    doc["uptime"] = d.uptimeS;
    doc["ts"] = d.tsMs > 0 ? d.tsMs : 0;
    JsonObject b = doc["battery"].to<JsonObject>();
    b["pct"] = clampv<int>(d.batteryPct, 0, 100);
    b["mv"] = clampv<int>(d.batteryMv, 0, 5000);
    setTri(b, "charging", d.charging);
    JsonObject w = doc["wifi"].to<JsonObject>();
    w["ssid"] = truncated(d.ssid, 32);
    w["rssi"] = clampv<int>(d.rssi, -127, 0);
    setTri(doc.as<JsonObject>(), "onWrist", d.onWrist);
    if (d.hasMotion) {
        JsonObject m = doc["motion"].to<JsonObject>();
        m["still"] = d.still;
        m["stillMs"] = d.stillMs;
    }
    doc["queue"] = d.queue;
    if (d.hasHeap) doc["heap"] = d.heap;
    doc["cfg"] = d.cfgVersion;
    if (d.hasPpg) {
        JsonObject p = doc["ppg"].to<JsonObject>();
        p["dc"] = d.ppgDc;
        p["perf"] = roundTo(clampv(static_cast<double>(d.ppgPerf), 0.0, 1.0), 6);
        p["corr"] = roundTo(clampv(static_cast<double>(d.ppgCorr), -1.0, 1.0), 3);
        p["q"] = roundTo(clampv(static_cast<double>(d.ppgQ), 0.0, 1.0), 2);
        p["sat"] = roundTo(clampv(static_cast<double>(d.ppgSat), 0.0, 1.0), 3);
        p["hr"] = clampv<int>(d.ppgHr, 0, 300);
        p["led"] = d.ppgLed;
    }
    JsonArray arr = doc["readings"].to<JsonArray>();
    const size_t n = d.readingCount > 30 ? 30 : d.readingCount;
    for (size_t i = 0; i < n; ++i) {
        const Reading& r = d.readings[i];
        if (r.ts <= 0) continue;  // leituras só com horário válido
        JsonObject o = arr.add<JsonObject>();
        o["ts"] = r.ts;
        setNullableInt(o, "hr", r.hr, 30, 220);
        setNullableInt(o, "spo2", r.spo2, 70, 100);
        o["q"] = roundTo(clampv(static_cast<double>(r.q), 0.0, 1.0), 2);
        o["mode"] = r.alertMode ? "alert" : "routine";
    }
    out.clear();
    serializeJson(doc, out);
}

bool parseDeviceConfig(JsonVariantConst v, DeviceConfig& out) {
    if (!v.is<JsonObjectConst>()) return false;
    DeviceConfig c;
    JsonVariantConst f = v["fall"];
    if (!f.is<JsonObjectConst>()) return false;
    const bool ok = readU32(v["version"], c.version) && readU32(v["telemetryS"], c.telemetryS) &&
                    readU32(v["readingEveryS"], c.readingEveryS) && readU32(v["readingWindowS"], c.readingWindowS) &&
                    readU32(v["alertReadingS"], c.alertReadingS) && readU32(v["cancelWindowS"], c.cancelWindowS) &&
                    readU32(v["sosHoldMs"], c.sosHoldMs) && readU32(v["offlineVibrateMin"], c.offlineVibrateMin) &&
                    readF(f["freeFallG"], c.fall.freeFallG) && readU32(f["freeFallMinMs"], c.fall.freeFallMinMs) &&
                    readF(f["impactG"], c.fall.impactG) && readU32(f["impactWindowMs"], c.fall.impactWindowMs) &&
                    readU32(f["settleMs"], c.fall.settleMs) && readU32(f["stillCheckMs"], c.fall.stillCheckMs) &&
                    readF(f["stillMaxDevG"], c.fall.stillMaxDevG) &&
                    readF(f["noFreeFallImpactG"], c.fall.noFreeFallImpactG) &&
                    readF(f["minOrientationDeg"], c.fall.minOrientationDeg);
    if (!ok || !isValid(c)) return false;
    out = c;
    return true;
}

void writeDeviceConfig(const DeviceConfig& c, JsonObject o) {
    o["version"] = c.version;
    o["telemetryS"] = c.telemetryS;
    o["readingEveryS"] = c.readingEveryS;
    o["readingWindowS"] = c.readingWindowS;
    o["alertReadingS"] = c.alertReadingS;
    o["cancelWindowS"] = c.cancelWindowS;
    o["sosHoldMs"] = c.sosHoldMs;
    o["offlineVibrateMin"] = c.offlineVibrateMin;
    JsonObject f = o["fall"].to<JsonObject>();
    f["freeFallG"] = roundTo(c.fall.freeFallG, 3);
    f["freeFallMinMs"] = c.fall.freeFallMinMs;
    f["impactG"] = roundTo(c.fall.impactG, 3);
    f["impactWindowMs"] = c.fall.impactWindowMs;
    f["settleMs"] = c.fall.settleMs;
    f["stillCheckMs"] = c.fall.stillCheckMs;
    f["stillMaxDevG"] = roundTo(c.fall.stillMaxDevG, 3);
    f["noFreeFallImpactG"] = roundTo(c.fall.noFreeFallImpactG, 3);
    f["minOrientationDeg"] = roundTo(c.fall.minOrientationDeg, 1);
}

std::string deviceConfigToJson(const DeviceConfig& c) {
    JsonDocument doc;
    writeDeviceConfig(c, doc.to<JsonObject>());
    std::string s;
    serializeJson(doc, s);
    return s;
}

bool deviceConfigFromJson(const std::string& json, DeviceConfig& out) {
    JsonDocument doc;
    if (deserializeJson(doc, json)) return false;
    return parseDeviceConfig(doc.as<JsonVariantConst>(), out);
}

bool parseTelemetryResponse(const char* json, size_t len, TelemetryResponse& out, std::string* error) {
    out = TelemetryResponse{};
    JsonDocument doc;
    const DeserializationError err = deserializeJson(doc, json, len);
    if (err) {
        if (error) *error = err.c_str();
        return false;
    }
    if (!doc["serverTime"].is<int64_t>()) {
        if (error) *error = "serverTime ausente";
        return false;
    }
    out.serverTime = doc["serverTime"].as<int64_t>();
    JsonVariantConst cfg = doc["cfg"];
    if (!cfg.isNull()) {
        if (parseDeviceConfig(cfg, out.cfg)) {
            out.hasCfg = true;
        } else {
            out.cfgRejected = true;
        }
    }
    JsonVariantConst fu = doc["followUp"];
    if (fu.is<JsonObjectConst>() && fu["alertId"].is<const char*>()) {
        out.followUp = true;
        out.followUpAlertId = fu["alertId"].as<const char*>();
    }
    JsonVariantConst ota = doc["ota"];
    if (ota.is<JsonObjectConst>()) {
        const char* jobId = ota["jobId"] | "";
        const char* version = ota["version"] | "";
        const char* url = ota["url"] | "";
        const char* sha = ota["sha256"] | "";
        uint32_t size = 0;
        if (std::strlen(jobId) >= 8 && std::strlen(version) > 0 && std::strlen(url) > 0 && isHex(sha, 64) &&
            readU32(ota["size"], size) && size > 0) {
            out.hasOta = true;
            out.ota.jobId = jobId;
            out.ota.version = version;
            out.ota.url = url;
            out.ota.sha256 = sha;
            out.ota.size = size;
        }
    }
    return true;
}

std::string buildAlertEvent(const AlertEventData& d) {
    JsonDocument doc;
    doc["id"] = d.id;
    doc["type"] = "alert";
    doc["trigger"] = triggerName(d.trigger);
    doc["triggeredAt"] = d.triggeredAt > 0 ? d.triggeredAt : 0;
    doc["windowEndedAt"] = d.windowEndedAt > 0 ? d.windowEndedAt : 0;
    doc["fw"] = d.fw;
    JsonObject o = doc.as<JsonObject>();
    setNullableInt(o, "battery", d.battery, 0, 100);
    setNullableInt(o, "hr", d.hr, 30, 220);
    setNullableInt(o, "spo2", d.spo2, 70, 100);
    if (d.hasFall && d.trigger == Trigger::Fall) writeFall(o, d.fall);
    std::string s;
    serializeJson(doc, s);
    return s;
}

std::string buildAlertCancelledEvent(const CancelEventData& d) {
    JsonDocument doc;
    doc["id"] = d.id;
    doc["type"] = "alert_cancelled";
    doc["trigger"] = triggerName(d.trigger);
    doc["triggeredAt"] = d.triggeredAt > 0 ? d.triggeredAt : 0;
    doc["cancelledAt"] = d.cancelledAt > 0 ? d.cancelledAt : 0;
    doc["fw"] = d.fw;
    if (d.hasFall && d.trigger == Trigger::Fall) writeFall(doc.as<JsonObject>(), d.fall);
    std::string s;
    serializeJson(doc, s);
    return s;
}

std::string buildBootEvent(const char* id, int64_t at, const char* fw, const char* reset, const char* partition) {
    JsonDocument doc;
    doc["id"] = id;
    doc["type"] = "boot";
    doc["at"] = at > 0 ? at : 0;
    doc["fw"] = fw;
    doc["reset"] = reset;
    if (partition && *partition) doc["partition"] = truncated(partition, 16);
    std::string s;
    serializeJson(doc, s);
    return s;
}

std::string buildOtaEvent(const char* id, int64_t at, const char* jobId, const char* status, const char* version,
                          const char* error) {
    JsonDocument doc;
    doc["id"] = id;
    doc["type"] = "ota";
    doc["at"] = at > 0 ? at : 0;
    doc["jobId"] = jobId;
    doc["status"] = status;
    doc["version"] = version;
    if (error && *error) doc["error"] = error;
    std::string s;
    serializeJson(doc, s);
    return s;
}

std::string buildEventsBatch(const std::vector<std::string>& events) {
    std::string s = "{\"events\":[";
    for (size_t i = 0; i < events.size(); ++i) {
        if (i) s += ',';
        s += events[i];
    }
    s += "]}";
    return s;
}

bool parseEventsResponse(const char* json, size_t len, int64_t& serverTime, std::vector<EventResult>& out) {
    out.clear();
    JsonDocument doc;
    if (deserializeJson(doc, json, len)) return false;
    serverTime = doc["serverTime"] | static_cast<int64_t>(0);
    JsonArrayConst results = doc["results"];
    if (results.isNull()) return false;
    for (JsonVariantConst r : results) {
        EventResult er;
        er.id = r["id"] | "";
        const char* st = r["status"] | "";
        if (std::strcmp(st, "created") == 0) {
            er.status = EventStatus::Created;
        } else if (std::strcmp(st, "duplicate") == 0) {
            er.status = EventStatus::Duplicate;
        } else if (std::strcmp(st, "ignored") == 0) {
            er.status = EventStatus::Ignored;
        } else if (std::strcmp(st, "invalid") == 0) {
            er.status = EventStatus::Invalid;
        }
        er.alertId = r["alertId"] | "";
        er.reason = r["reason"] | "";
        out.push_back(er);
    }
    return true;
}

std::string withRelativeTimes(const std::string& eventJson, uint32_t boot,
                              const std::vector<std::pair<const char*, uint32_t>>& fields) {
    JsonDocument doc;
    if (deserializeJson(doc, eventJson)) return eventJson;
    JsonObject rel = doc["_rel"].to<JsonObject>();
    rel["boot"] = boot;
    JsonObject up = rel["up"].to<JsonObject>();
    for (const auto& f : fields) up[f.first] = f.second;
    std::string s;
    serializeJson(doc, s);
    return s;
}

bool resolveEventTimes(const std::string& stored, uint32_t boot, uint32_t uptimeNowMs, int64_t epochNowMs,
                       std::string& out) {
    if (stored.find("\"_rel\"") == std::string::npos) {
        out = stored;
        return true;
    }
    if (epochNowMs <= 0) return false;
    JsonDocument doc;
    if (deserializeJson(doc, stored)) {
        out = stored;
        return true;
    }
    JsonObject rel = doc["_rel"];
    const uint32_t relBoot = rel["boot"] | 0u;
    JsonObject upTimes = rel["up"];
    for (JsonPair kv : upTimes) {
        int64_t abs = epochNowMs;  // boot diferente: a hora do envio é a melhor aproximação
        if (relBoot == boot) {
            const uint32_t up = kv.value().as<uint32_t>();
            const uint32_t ago = uptimeNowMs - up;
            abs = epochNowMs - static_cast<int64_t>(ago);
        }
        doc[kv.key().c_str()] = abs;
    }
    doc.remove("_rel");
    out.clear();
    serializeJson(doc, out);
    return true;
}

bool eventMeta(const std::string& stored, std::string& id, std::string& type) {
    JsonDocument filter;
    filter["id"] = true;
    filter["type"] = true;
    JsonDocument doc;
    if (deserializeJson(doc, stored, DeserializationOption::Filter(filter))) return false;
    id = doc["id"] | "";
    type = doc["type"] | "";
    return !id.empty() && !type.empty();
}

}  // namespace proto
}  // namespace ew
