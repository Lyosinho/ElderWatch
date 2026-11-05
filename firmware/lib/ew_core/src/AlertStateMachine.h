#pragma once
// Máquina de estados do alerta na pulseira (RF02–RF05, RN01, RN02, UC01, UC02, D02, D08).
//
//   Ocioso ──queda / SOS segurado──▶ Janela (15 s) ──toque──▶ Ocioso   (+ registro de cancelamento)
//                                        │
//                                     expirou
//                                        ▼
//                              AguardandoConfirmação ──servidor confirmou──▶ Acompanhamento
//                                                                         (leituras a cada 20 s)
//   Acompanhamento ──servidor encerrou (sem followUp)──▶ Ocioso
//
// Lógica pura: recebe entradas com o instante em ms e produz ações (vibrar, enviar evento,
// ligar/desligar a medição de alerta) que o aplicativo executa.
#include <cstddef>
#include <cstdint>

#include "Haptics.h"
#include "Types.h"

namespace ew {

struct AlertRecord {
    Trigger trigger = Trigger::Sos;
    uint32_t triggeredMs = 0;  ///< abertura da janela (uptime)
    uint32_t endedMs = 0;      ///< fim da janela (envio) ou instante do cancelamento (uptime)
    bool hasFall = false;
    FallFeatures fall{};
    char eventId[33] = {0};
};

struct AlertAction {
    enum class Type : uint8_t { Vibrate, SendAlert, SendCancelled, AlertSensingOn, AlertSensingOff };
    Type type = Type::Vibrate;
    Haptic haptic = Haptic::None;
    AlertRecord record{};
};

class AlertStateMachine {
public:
    enum class State : uint8_t { Idle, Window, PendingAck, FollowUp };
    /// Gera o identificador do evento (32 caracteres hexadecimais + '\0').
    using IdGenerator = void (*)(char out[33], void* ctx);

    AlertStateMachine(IdGenerator gen, void* ctx) : gen_(gen), genCtx_(ctx) {}

    void setCancelWindowS(uint32_t s) { windowMs_ = s * 1000u; }

    /// Queda confirmada pelo detector. Ignorada se já houver um alerta em andamento.
    void onFall(uint32_t now, const FallFeatures& f);
    /// Toque segurado por sosHoldMs (D08).
    void onSosHold(uint32_t now);
    /// Toque confirmado (após o debounce). Cancela a janela se o toque começou depois de ela abrir
    /// (D08: "qualquer toque cancela") — vale o início do toque, não o instante em que o dedo sai.
    void onTouchPress(uint32_t now, uint32_t pressStart);
    /// O dedo saiu do sensor. Cancela a janela se o toque começou depois de ela abrir (redundante
    /// com onTouchPress; mantido para toques que só foram vistos ao soltar).
    void onTouchRelease(uint32_t now, uint32_t pressStart);
    void tick(uint32_t now);
    /// Confirmação do servidor (created/duplicate) para um evento de alerta.
    /// Retorna true se mudou o estado (vibração "registrado").
    bool onAlertAck(const char* eventId);
    /// O alerta não vai chegar a ninguém: o servidor respondeu "ignored"/"invalid", recusou o lote
    /// (400) ou não foi possível gravá-lo na fila. Volta a ficar pronto para novos alertas e vibra
    /// "não enviado". Retorna true se era o alerta em andamento.
    bool onAlertRejected(const char* eventId);
    /// Presença de followUp na resposta da telemetria.
    void onFollowUp(bool active);
    /// O primeiro envio do alerta falhou (sem rede): vibra uma vez "não enviado".
    void onSendFailed();

    bool poll(AlertAction& out);

    State state() const { return state_; }
    /// Há um alerta em andamento (janela, envio pendente ou aberto no servidor) — RN06.
    bool flowActive() const { return state_ != State::Idle; }
    const AlertRecord& current() const { return record_; }
    uint32_t windowRemainingMs(uint32_t now) const;
    uint32_t ignoredTriggers() const { return ignored_; }

private:
    void openWindow(uint32_t now, Trigger t, const FallFeatures* f);
    void cancelIfStartedInWindow(uint32_t now, uint32_t pressStart);
    void push(const AlertAction& a);
    void vibrate(Haptic h);

    IdGenerator gen_;
    void* genCtx_;
    State state_ = State::Idle;
    uint32_t windowMs_ = 15000;
    uint32_t windowStart_ = 0;
    uint8_t remindersDone_ = 0;
    bool notSentSignaled_ = false;
    AlertRecord record_{};
    uint32_t ignored_ = 0;

    static constexpr size_t kQueue = 8;
    AlertAction queue_[kQueue]{};
    size_t head_ = 0;
    size_t size_ = 0;
};

const char* stateName(AlertStateMachine::State s);

}  // namespace ew
