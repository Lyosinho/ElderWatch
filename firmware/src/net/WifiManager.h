#pragma once
// Conexão Wi-Fi com reconexão automática (espera crescente) e economia de energia (modem sleep).
#include <Arduino.h>
#include <WiFi.h>

namespace ew {

class WifiManager {
public:
    void begin(const String& ssid, const String& pass, const String& hostname);
    /// Troca de rede (comando "wifi" do console).
    void reconfigure(const String& ssid, const String& pass);
    /// Chamar no laço principal: reconecta quando preciso.
    void loop(uint32_t now);

    bool connected() const;
    int rssi() const;
    String ssid() const;
    String ip() const;
    /// Há quanto tempo está desconectado (0 se conectado).
    uint32_t offlineMs(uint32_t now) const;
    uint32_t connections() const { return connections_; }

private:
    void startConnect(uint32_t now);
    static void onEvent(WiFiEvent_t event, WiFiEventInfo_t info);

    String ssid_;
    String pass_;
    bool started_ = false;
    uint32_t lastAttempt_ = 0;
    uint32_t backoffMs_ = 5000;
    uint32_t disconnectedSince_ = 0;
    bool wasConnected_ = false;
    uint32_t connections_ = 0;
};

}  // namespace ew
