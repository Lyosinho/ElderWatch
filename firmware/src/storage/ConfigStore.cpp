#include "ConfigStore.h"

#include <ArduinoJson.h>

#include <string>

#include "../Log.h"
#include "../net/Protocol.h"

#if defined(EW_USE_SECRETS_H) && EW_USE_SECRETS_H
#include "secrets.h"
#endif

namespace ew {

namespace {
constexpr const char* kNs = "ew";
}

void ConfigStore::lock() { xSemaphoreTake(mutex_, portMAX_DELAY); }
void ConfigStore::unlock() { xSemaphoreGive(mutex_); }

bool ConfigStore::begin() {
    mutex_ = xSemaphoreCreateMutex();
    if (!prefs_.begin(kNs, false)) {
        LOGE("config", "NVS indisponivel");
        return false;
    }
    bootCount_ = prefs_.getUInt("boots", 0) + 1;
    prefs_.putUInt("boots", bootCount_);
    loadNetworks();
    cache_.apiUrl = prefs_.getString("api", "");
    cache_.token = prefs_.getString("token", "");
#if defined(EW_USE_SECRETS_H) && EW_USE_SECRETS_H
    // conveniência de desenvolvimento: só preenche o que ainda não foi configurado
    if (cache_.networks.empty()) addNetwork(EW_DEV_WIFI_SSID, EW_DEV_WIFI_PASS);
    if (!cache_.apiUrl.length()) setApiUrl(EW_DEV_API_URL);
    if (!cache_.token.length()) setToken(EW_DEV_DEVICE_TOKEN);
#endif
    return true;
}

Provisioning ConfigStore::provisioning() {
    lock();
    Provisioning p = cache_;
    unlock();
    return p;
}

// Lista em JSON ([{"s": rede, "p": senha}, ...], na ordem de tentativa). Versões até a 1.0.3
// guardavam uma rede só, em "ssid"/"pass": ela vira a primeira da lista.
void ConfigStore::loadNetworks() {
    cache_.networks.clear();
    const String json = prefs_.getString("redes", "");
    if (!json.length()) {
        const String ssid = prefs_.getString("ssid", "");
        if (!ssid.length()) return;
        cache_.networks.add(ssid.c_str(), prefs_.getString("pass", "").c_str());
        saveNetworks();
        prefs_.remove("ssid");
        prefs_.remove("pass");
        return;
    }
    JsonDocument doc;
    if (deserializeJson(doc, json.c_str())) {
        LOGE("config", "lista de redes ilegivel");
        return;
    }
    JsonArray arr = doc.as<JsonArray>();
    for (size_t i = arr.size(); i > 0; --i) {  // add() põe no começo: de trás para a frente mantém a ordem
        JsonObject o = arr[i - 1];
        cache_.networks.add(o["s"] | "", o["p"] | "");
    }
}

void ConfigStore::saveNetworks() {
    JsonDocument doc;
    JsonArray arr = doc.to<JsonArray>();
    for (size_t i = 0; i < cache_.networks.size(); ++i) {
        JsonObject o = arr.add<JsonObject>();
        o["s"] = cache_.networks.at(i).ssid;
        o["p"] = cache_.networks.at(i).pass;
    }
    std::string json;
    serializeJson(doc, json);
    prefs_.putString("redes", json.c_str());
}

void ConfigStore::addNetwork(const String& ssid, const String& pass) {
    lock();
    cache_.networks.add(ssid.c_str(), pass.c_str());
    saveNetworks();
    unlock();
}

void ConfigStore::promoteNetwork(const String& ssid) {
    lock();
    if (cache_.networks.promote(ssid.c_str())) saveNetworks();
    unlock();
}

bool ConfigStore::forgetNetwork(const String& ssid) {
    lock();
    const bool removed = cache_.networks.remove(ssid.c_str());
    if (removed) saveNetworks();
    unlock();
    return removed;
}

void ConfigStore::setApiUrl(const String& url) {
    String u = url;
    while (u.endsWith("/")) u.remove(u.length() - 1);
    lock();
    prefs_.putString("api", u);
    cache_.apiUrl = u;
    unlock();
}

void ConfigStore::setToken(const String& token) {
    lock();
    prefs_.putString("token", token);
    cache_.token = token;
    unlock();
}

bool ConfigStore::loadDeviceConfig(DeviceConfig& out) {
    lock();
    const String json = prefs_.getString("cfg", "");
    unlock();
    if (!json.length()) return false;
    return proto::deviceConfigFromJson(std::string(json.c_str()), out);
}

void ConfigStore::saveDeviceConfig(const DeviceConfig& c) {
    const std::string json = proto::deviceConfigToJson(c);
    lock();
    prefs_.putString("cfg", json.c_str());
    unlock();
}

bool ConfigStore::mannequinMode() {
    lock();
    const bool on = prefs_.getBool("manequim", false);
    unlock();
    return on;
}

void ConfigStore::setMannequinMode(bool on) {
    lock();
    prefs_.putBool("manequim", on);
    unlock();
}

bool ConfigStore::loadPendingOta(PendingOta& out) {
    lock();
    out.jobId = prefs_.getString("ota_job", "");
    out.version = prefs_.getString("ota_ver", "");
    out.fromVersion = prefs_.getString("ota_from", "");
    unlock();
    return out.jobId.length() > 0;
}

void ConfigStore::savePendingOta(const PendingOta& p) {
    lock();
    prefs_.putString("ota_job", p.jobId);
    prefs_.putString("ota_ver", p.version);
    prefs_.putString("ota_from", p.fromVersion);
    unlock();
}

void ConfigStore::clearPendingOta() {
    lock();
    prefs_.remove("ota_job");
    prefs_.remove("ota_ver");
    prefs_.remove("ota_from");
    unlock();
}

void ConfigStore::factoryReset() {
    lock();
    prefs_.clear();
    cache_ = Provisioning{};
    unlock();
}

}  // namespace ew
