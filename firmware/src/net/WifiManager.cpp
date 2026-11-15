#include "WifiManager.h"

#include <WiFi.h>
#include <esp_wifi.h>

#include "../Log.h"
#include "config.h"

namespace ew {

namespace {
volatile bool gGotIp = false;
volatile uint8_t gLastReason = 0;
constexpr uint32_t kFirstBackoffMs = 5000;
constexpr uint32_t kMaxBackoffMs = 60000;
constexpr uint32_t kScanTimeoutMs = 8000;
constexpr uint32_t kConnectTimeoutMs = 12000;  // por rede: autenticação e DHCP
constexpr uint32_t kFirstScanDelayMs = 1500;   // logo após ligar o Wi-Fi a busca volta vazia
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

void WifiManager::begin(const NetworkList& networks, const String& hostname) {
    networks_ = networks;
    WiFi.persistent(false);  // as credenciais ficam na nossa NVS, não na do Wi-Fi
    WiFi.mode(WIFI_STA);
    WiFi.setHostname(hostname.c_str());
    WiFi.setAutoReconnect(false);  // a reconexão é feita aqui, rede por rede
    WiFi.onEvent(onEvent);
    const uint32_t now = millis();
    disconnectedSince_ = now;
    // primeira busca daqui a kFirstScanDelayMs (a fase de espera conta a partir de phaseStart_)
    phase_ = Phase::Waiting;
    phaseStart_ = now - (backoffMs_ - kFirstScanDelayMs);
}

void WifiManager::setNetworks(const NetworkList& networks) {
    networks_ = networks;
    WiFi.disconnect(false, true);
    gGotIp = false;
    backoffMs_ = kFirstBackoffMs;
    firstRound_ = true;
    if (!networks_.empty()) startScan(millis());
}

void WifiManager::startScan(uint32_t now) {
    phase_ = Phase::Scanning;
    phaseStart_ = now;
    WiFi.scanDelete();
    if (WiFi.scanNetworks(true) == WIFI_SCAN_FAILED) finishScan(now, WIFI_SCAN_FAILED);
}

// Com a busca pronta (ou falha), monta a ordem de tentativa e começa pela primeira rede.
void WifiManager::finishScan(uint32_t now, int found) {
    std::vector<std::string> visible;
    for (int i = 0; i < found; ++i) visible.push_back(WiFi.SSID(i).c_str());
    WiFi.scanDelete();
    order_ = networks_.attemptOrder(visible);
    orderPos_ = 0;
    LOGI("wifi", "%d redes por perto; tentando %u de %u conhecidas", found < 0 ? 0 : found,
         static_cast<unsigned>(order_.size()), static_cast<unsigned>(networks_.size()));
    connectNext(now);
}

void WifiManager::connectNext(uint32_t now) {
    if (orderPos_ >= order_.size()) {  // rodada sem sucesso: espera e busca de novo
        phase_ = Phase::Waiting;
        phaseStart_ = now;
        if (!firstRound_) backoffMs_ = backoffMs_ * 2 > kMaxBackoffMs ? kMaxBackoffMs : backoffMs_ * 2;
        firstRound_ = false;
        return;
    }
    const WifiCredential& c = networks_.at(order_[orderPos_++]);
    phase_ = Phase::Connecting;
    phaseStart_ = now;
    LOGI("wifi", "conectando a \"%s\"...", c.ssid.c_str());
    WiFi.disconnect(false, false);
    WiFi.begin(c.ssid.c_str(), c.pass.c_str());
    // potência reduzida: economiza bateria e estabiliza a antena compacta da SuperMini
    WiFi.setTxPower(static_cast<wifi_power_t>(WIFI_TX_POWER_QDBM));
}

void WifiManager::loop(uint32_t now) {
    if (paused_) return;
    const bool up = connected();
    if (up && !wasConnected_) {
        wasConnected_ = true;
        connections_++;
        backoffMs_ = kFirstBackoffMs;
        firstRound_ = true;
        disconnectedSince_ = 0;
        newSsid_ = WiFi.SSID();
        newConnection_ = true;
        networks_.promote(newSsid_.c_str());
        // modem sleep máximo: o rádio só acorda nos beacons (DTIM) e para transmitir
        esp_wifi_set_ps(WIFI_PS_MAX_MODEM);
        LOGI("wifi", "conectado: %s, IP %s, RSSI %d dBm", newSsid_.c_str(), WiFi.localIP().toString().c_str(), WiFi.RSSI());
    } else if (!up && wasConnected_) {
        wasConnected_ = false;
        disconnectedSince_ = now;
        phase_ = Phase::Waiting;
        phaseStart_ = now;
        LOGW("wifi", "desconectado (motivo %u)", gLastReason);
    }
    if (up || networks_.empty()) return;
    switch (phase_) {
        case Phase::Waiting:
            if (now - phaseStart_ >= backoffMs_) startScan(now);
            break;
        case Phase::Scanning: {
            const int n = WiFi.scanComplete();
            if (n == WIFI_SCAN_RUNNING && now - phaseStart_ < kScanTimeoutMs) break;
            finishScan(now, n);  // falhou ou demorou demais: tenta todas as conhecidas
            break;
        }
        case Phase::Connecting:
            if (now - phaseStart_ >= kConnectTimeoutMs) {
                LOGW("wifi", "nao conectou (motivo %u)", gLastReason);
                connectNext(now);
            }
            break;
    }
}

bool WifiManager::takeNewConnection(String& ssid) {
    if (!newConnection_) return false;
    newConnection_ = false;
    ssid = newSsid_;
    return true;
}

bool WifiManager::connected() const { return gGotIp && WiFi.status() == WL_CONNECTED; }
int WifiManager::rssi() const { return connected() ? WiFi.RSSI() : 0; }

String WifiManager::ssid() const {
    if (connected()) return WiFi.SSID();
    return networks_.empty() ? String("") : String(networks_.at(0).ssid.c_str());
}

String WifiManager::ip() const { return connected() ? WiFi.localIP().toString() : String("-"); }

uint32_t WifiManager::offlineMs(uint32_t now) const {
    if (connected()) return 0;
    return now - disconnectedSince_;
}

}  // namespace ew
