#pragma once
// Atualização remota (RF09, RF10, RNF08, RNF09, RN06, UC04, D10).
//
// Download por HTTP(S) gravando direto na partição livre e calculando o SHA-256 em paralelo;
// a imagem só é ativada se o hash conferir com o informado pelo servidor e se o ESP-IDF a
// validar. A versão nova inicia "pendente de verificação" e precisa passar no autoteste em até
// 120 s para se confirmar; caso contrário (ou se travar), o bootloader volta para a anterior,
// que informa o rollback ao servidor.
#include <Arduino.h>

#include <functional>

#include "../net/ApiClient.h"
#include "../net/Protocol.h"
#include "../storage/ConfigStore.h"

namespace ew {

class OtaManager {
public:
    /// Registra um evento "ota" (o App grava na fila). `error` pode ser nullptr.
    using Reporter = std::function<void(const String& jobId, const char* status, const String& version, const char* error)>;

    enum class Decision : uint8_t { Ignore, Start, AlreadyCurrent, PostponeBattery, PostponeAlert };
    enum class Result : uint8_t { Installed, Failed, Postponed };

    /// Analisa o boot: autoteste pendente, rollback detectado ou atualização já confirmada.
    void begin(ConfigStore* store, Reporter reporter);

    bool selfTestPending() const { return pendingVerify_; }
    bool busy() const { return busy_; }
    /// Uma telemetria foi aceita pelo servidor (parte do autoteste).
    void noteTelemetryAccepted() { telemetryOk_ = true; }
    /// Avalia o autoteste. Retorna true no instante em que a versão nova é confirmada.
    bool loop(uint32_t now, bool wifiConnected, bool accelOk, bool ppgOk);

    /// Decide o que fazer com uma oferta (e informa adiamentos ao servidor, uma vez por motivo).
    Decision decide(const proto::OtaOffer& offer, bool batteryValid, uint8_t batteryPct, bool alertActive);
    /// Baixa, confere e instala. `abortCheck` interrompe o download se um alerta começar.
    Result install(const proto::OtaOffer& offer, ApiClient& api, const std::function<bool()>& abortCheck);

private:
    ConfigStore* store_ = nullptr;
    Reporter report_;
    bool pendingVerify_ = false;
    uint32_t verifyDeadline_ = 0;
    volatile bool telemetryOk_ = false;
    volatile bool busy_ = false;
    PendingOta pending_;
    String postponedJob_;
    int postponedReason_ = -1;
};

}  // namespace ew
