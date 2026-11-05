#include "ConfigStore.h"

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
    cache_.ssid = prefs_.getString("ssid", "");
    cache_.pass = prefs_.getString("pass", "");
    cache_.apiUrl = prefs_.getString("api", "");
    cache_.token = prefs_.getString("token", "");
#if defined(EW_USE_SECRETS_H) && EW_USE_SECRETS_H
    // conveniência de desenvolvimento: só preenche o que ainda não foi configurado
    if (!cache_.ssid.length()) setWifi(EW_DEV_WIFI_SSID, EW_DEV_WIFI_PASS);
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

void ConfigStore::setWifi(const String& ssid, const String& pass) {
    lock();
    prefs_.putString("ssid", ssid);
    prefs_.putString("pass", pass);
    cache_.ssid = ssid;
    cache_.pass = pass;
    unlock();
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
