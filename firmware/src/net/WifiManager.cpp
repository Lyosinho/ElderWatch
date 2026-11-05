#include "WifiManager.h"

#include <WiFi.h>
#include <esp_wifi.h>

#include "../Log.h"
#include "config.h"

namespace ew {

namespace {
volatile bool gGotIp = false;
volatile uint8_t gLastReason = 0;
constexpr uint32_t kMaxBackoffMs = 60000;
}  // namespace

void WifiManager::onEvent(WiFiEvent_t event, WiFiEventInfo_t info) {
    switch (event) {
        case ARDUINO_EVENT_WIFI_STA_GOT_IP:
            gGotIp = true;
            break;
        case ARDUINO_EVENT_WIFI_STA_DISCONNECTED:
            gGotIp = false;
            gLastReason = info.wifi_sta_disconnected.reason;
            break;
        case ARDUINO_EVENT_WIFI_STA_LOST_IP:
            gGotIp = false;
            break;
        default:
            break;
    }
}

void WifiManager::begin(const String& ssid, const String& pass, const String& hostname) {
    ssid_ = ssid;
    pass_ = pass;
    WiFi.persistent(false);  // as credenciais ficam na nossa NVS, não na do Wi-Fi
    WiFi.mode(WIFI_STA);
    WiFi.setHostname(hostname.c_str());
    WiFi.setAutoReconnect(false);  // a reconexão é feita aqui, com espera crescente
    WiFi.onEvent(onEvent);
    disconnectedSince_ = millis();
    if (ssid_.length()) startConnect(millis());
}

void WifiManager::reconfigure(const String& ssid, const String& pass) {
    ssid_ = ssid;
    pass_ = pass;
    WiFi.disconnect(false, true);
    gGotIp = false;
    backoffMs_ = 5000;
    startConnect(millis());
}

void WifiManager::startConnect(uint32_t now) {
    if (!ssid_.length()) return;
    lastAttempt_ = now;
    started_ = true;
    LOGI("wifi", "conectando a \"%s\"...", ssid_.c_str());
    WiFi.begin(ssid_.c_str(), pass_.c_str());
    // potência reduzida: economiza bateria e estabiliza a antena compacta da SuperMini
    WiFi.setTxPower(static_cast<wifi_power_t>(WIFI_TX_POWER_QDBM));
}

void WifiManager::loop(uint32_t now) {
    const bool up = connected();
    if (up && !wasConnected_) {
        wasConnected_ = true;
        connections_++;
        backoffMs_ = 5000;
        disconnectedSince_ = 0;
        // modem sleep máximo: o rádio só acorda nos beacons (DTIM) e para transmitir
        esp_wifi_set_ps(WIFI_PS_MAX_MODEM);
        LOGI("wifi", "conectado: %s, IP %s, RSSI %d dBm", WiFi.SSID().c_str(), WiFi.localIP().toString().c_str(),
             WiFi.RSSI());
    } else if (!up && wasConnected_) {
        wasConnected_ = false;
        disconnectedSince_ = now;
        LOGW("wifi", "desconectado (motivo %u)", gLastReason);
    }
    if (!up && ssid_.length() && (!started_ || now - lastAttempt_ >= backoffMs_)) {
        WiFi.disconnect(false, false);
        startConnect(now);
        backoffMs_ = backoffMs_ * 2 > kMaxBackoffMs ? kMaxBackoffMs : backoffMs_ * 2;
    }
}

bool WifiManager::connected() const { return gGotIp && WiFi.status() == WL_CONNECTED; }
int WifiManager::rssi() const { return connected() ? WiFi.RSSI() : 0; }
String WifiManager::ssid() const { return connected() ? WiFi.SSID() : ssid_; }
String WifiManager::ip() const { return connected() ? WiFi.localIP().toString() : String("-"); }

uint32_t WifiManager::offlineMs(uint32_t now) const {
    if (connected()) return 0;
    return now - disconnectedSince_;
}

}  // namespace ew
