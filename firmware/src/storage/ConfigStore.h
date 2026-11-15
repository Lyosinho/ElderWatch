#pragma once
// Configuração persistente na NVS: provisionamento (redes Wi-Fi, servidor, token), configuração
// vinda do servidor, contador de inicializações e atualização pendente (para detectar o rollback).
#include <Arduino.h>
#include <Preferences.h>

#include "DeviceConfig.h"
#include "NetworkList.h"

namespace ew {

struct Provisioning {
    NetworkList networks;  ///< até 5 redes, a última que conectou primeiro
    String apiUrl;         ///< ex.: https://elderwatch.exemplo.com (sem barra no final)
    String token;          ///< ewd.<serial>.<segredo>
    bool complete() const { return !networks.empty() && apiUrl.length() && token.length(); }
};

struct PendingOta {
    String jobId;
    String version;      ///< versão que foi instalada
    String fromVersion;  ///< versão anterior
};

class ConfigStore {
public:
    bool begin();

    Provisioning provisioning();  ///< cópia protegida
    /// Rede nova (console ou app) vai para o começo da lista.
    void addNetwork(const String& ssid, const String& pass);
    /// A rede conectou: vai para o começo (só grava se a ordem mudou).
    void promoteNetwork(const String& ssid);
    bool forgetNetwork(const String& ssid);
    void setApiUrl(const String& url);
    void setToken(const String& token);

    bool loadDeviceConfig(DeviceConfig& out);
    void saveDeviceConfig(const DeviceConfig& c);

    uint32_t bootCount() const { return bootCount_; }

    /// Modo manequim (testes de queda do PI): processa quedas mesmo sem contato com a pele.
    bool mannequinMode();
    void setMannequinMode(bool on);

    bool loadPendingOta(PendingOta& out);
    void savePendingOta(const PendingOta& p);
    void clearPendingOta();

    /// Apaga tudo (provisionamento, configuração e fila são responsabilidade de quem chama).
    void factoryReset();

private:
    void lock();
    void unlock();
    void loadNetworks();
    void saveNetworks();  ///< chamar com o mutex

    Preferences prefs_;
    SemaphoreHandle_t mutex_ = nullptr;
    Provisioning cache_;
    uint32_t bootCount_ = 0;
};

}  // namespace ew
