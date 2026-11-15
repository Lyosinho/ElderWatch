#pragma once
// Conexão Wi-Fi com várias redes conhecidas: busca as redes por perto, tenta as conhecidas na
// ordem da lista (a última que conectou primeiro), com espera crescente entre as rodadas, e
// economia de energia (modem sleep).
#include <Arduino.h>
#include <WiFi.h>

#include <vector>

#include "NetworkList.h"

namespace ew {

class WifiManager {
public:
    void begin(const NetworkList& networks, const String& hostname);
    /// Lista nova (console ou app): recomeça tentando a primeira.
    void setNetworks(const NetworkList& networks);
    /// Janela de troca de Wi-Fi: o gerenciador de provisionamento usa o rádio, então aqui não se mexe.
    void pause(bool paused) { paused_ = paused; }
    /// Chamar no laço principal: reconecta quando preciso.
    void loop(uint32_t now);

    bool connected() const;
    int rssi() const;
    String ssid() const;
    String ip() const;
    /// Há quanto tempo está desconectado (0 se conectado).
    uint32_t offlineMs(uint32_t now) const;
    uint32_t connections() const { return connections_; }
    /// Rede da conexão que acabou de acontecer (uma vez por conexão), para ir ao começo da lista.
    bool takeNewConnection(String& ssid);

private:
    enum class Phase : uint8_t { Waiting, Scanning, Connecting };

    void startScan(uint32_t now);
    void finishScan(uint32_t now, int found);
    void connectNext(uint32_t now);
    static void onEvent(WiFiEvent_t event, WiFiEventInfo_t info);

    NetworkList networks_;
    std::vector<size_t> order_;
    size_t orderPos_ = 0;
    Phase phase_ = Phase::Waiting;
    uint32_t phaseStart_ = 0;
    bool paused_ = false;
    bool firstRound_ = true;
    uint32_t backoffMs_ = 5000;
    uint32_t disconnectedSince_ = 0;
    bool wasConnected_ = false;
    uint32_t connections_ = 0;
    bool newConnection_ = false;
    String newSsid_;
};

}  // namespace ew
