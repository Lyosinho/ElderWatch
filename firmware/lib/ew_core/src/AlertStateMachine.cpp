#include "AlertStateMachine.h"

#include <cstring>

namespace ew {

const char* stateName(AlertStateMachine::State s) {
    switch (s) {
        case AlertStateMachine::State::Idle: return "ocioso";
        case AlertStateMachine::State::Window: return "janela";
        case AlertStateMachine::State::PendingAck: return "aguardando_confirmacao";
        case AlertStateMachine::State::FollowUp: return "acompanhamento";
    }
    return "?";
}

void AlertStateMachine::push(const AlertAction& a) {
    if (size_ == kQueue) {  // nunca deveria acontecer: o laço consome a cada iteração
        head_ = (head_ + 1) % kQueue;
        size_--;
    }
    queue_[(head_ + size_) % kQueue] = a;
    size_++;
}

void AlertStateMachine::vibrate(Haptic h) {
    AlertAction a;
    a.type = AlertAction::Type::Vibrate;
    a.haptic = h;
    push(a);
}

bool AlertStateMachine::poll(AlertAction& out) {
    if (size_ == 0) return false;
    out = queue_[head_];
    head_ = (head_ + 1) % kQueue;
    size_--;
    return true;
}

void AlertStateMachine::openWindow(uint32_t now, Trigger t, const FallFeatures* f) {
    state_ = State::Window;
    windowStart_ = now;
    remindersDone_ = 0;
    notSentSignaled_ = false;
    record_ = AlertRecord{};
    record_.trigger = t;
    record_.triggeredMs = now;
    record_.hasFall = f != nullptr;
    if (f) record_.fall = *f;
    gen_(record_.eventId, genCtx_);
    vibrate(Haptic::Trigger);
    AlertAction on;
    on.type = AlertAction::Type::AlertSensingOn;
    push(on);
}

void AlertStateMachine::onFall(uint32_t now, const FallFeatures& f) {
    if (state_ == State::Idle) {
        openWindow(now, Trigger::Fall, &f);
    } else {
        ignored_++;  // já existe alerta em andamento: não duplica
    }
}

void AlertStateMachine::onSosHold(uint32_t now) {
    switch (state_) {
        case State::Idle:
            openWindow(now, Trigger::Sos, nullptr);
            break;
        case State::Window:
            // o soltar desse toque é que cancela (toque começou depois da abertura)
            break;
        case State::PendingAck:
            // alerta já disparado e ainda sem confirmação: não cria outro. Se o último envio falhou
            // (sem rede), repete "não enviado" — "registrado" seria uma falsa garantia.
            ignored_++;
            vibrate(notSentSignaled_ ? Haptic::NotSent : Haptic::Registered);
            break;
        case State::FollowUp:
            // pedido de ajuda já registrado no servidor: tranquiliza, sem novo alerta
            ignored_++;
            vibrate(Haptic::Registered);
            break;
    }
}

void AlertStateMachine::onTouchPress(uint32_t now, uint32_t pressStart) { cancelIfStartedInWindow(now, pressStart); }

void AlertStateMachine::onTouchRelease(uint32_t now, uint32_t pressStart) { cancelIfStartedInWindow(now, pressStart); }

void AlertStateMachine::cancelIfStartedInWindow(uint32_t now, uint32_t pressStart) {
    if (state_ != State::Window) return;
    // o toque precisa ter começado depois da abertura da janela (o toque que acionou o SOS não cancela)
    if (static_cast<int32_t>(pressStart - windowStart_) < 0) return;
    record_.endedMs = now;
    AlertAction a;
    a.type = AlertAction::Type::SendCancelled;
    a.record = record_;
    push(a);
    vibrate(Haptic::Cancelled);
    AlertAction off;
    off.type = AlertAction::Type::AlertSensingOff;
    push(off);
    state_ = State::Idle;
}

void AlertStateMachine::tick(uint32_t now) {
    if (state_ != State::Window) return;
    const uint32_t e = elapsed(now, windowStart_);
    // lembretes aos 10 s e aos 5 s restantes (D09)
    const uint32_t marks[2] = {windowMs_ > 10000 ? windowMs_ - 10000 : 0, windowMs_ > 5000 ? windowMs_ - 5000 : 0};
    for (uint8_t i = 0; i < 2; ++i) {
        const uint8_t bit = static_cast<uint8_t>(1u << i);
        if (marks[i] >= 1000 && !(remindersDone_ & bit) && e >= marks[i] && e < windowMs_) {
            remindersDone_ |= bit;
            vibrate(Haptic::Reminder);
        }
    }
    if (e >= windowMs_) {
        record_.endedMs = windowStart_ + windowMs_;
        AlertAction a;
        a.type = AlertAction::Type::SendAlert;
        a.record = record_;
        push(a);
        state_ = State::PendingAck;
    }
}

bool AlertStateMachine::onAlertAck(const char* eventId) {
    const bool matches = eventId && std::strncmp(eventId, record_.eventId, sizeof(record_.eventId)) == 0;
    if ((state_ == State::PendingAck && matches) || state_ == State::Idle) {
        // Idle: alerta que ficou na fila de uma inicialização anterior e só agora foi registrado
        if (state_ == State::Idle) {
            AlertAction on;
            on.type = AlertAction::Type::AlertSensingOn;
            push(on);
        }
        state_ = State::FollowUp;
        vibrate(Haptic::Registered);
        return true;
    }
    return false;
}

bool AlertStateMachine::onAlertRejected(const char* eventId) {
    const bool matches = eventId && std::strncmp(eventId, record_.eventId, sizeof(record_.eventId)) == 0;
    if (state_ != State::PendingAck || !matches) return false;
    state_ = State::Idle;
    vibrate(Haptic::NotSent);
    AlertAction off;
    off.type = AlertAction::Type::AlertSensingOff;
    push(off);
    return true;
}

void AlertStateMachine::onFollowUp(bool active) {
    if (active && state_ == State::Idle) {
        // o servidor tem alerta aberto desta pulseira (ex.: depois de reiniciar)
        state_ = State::FollowUp;
        AlertAction on;
        on.type = AlertAction::Type::AlertSensingOn;
        push(on);
    } else if (!active && state_ == State::FollowUp) {
        state_ = State::Idle;
        AlertAction off;
        off.type = AlertAction::Type::AlertSensingOff;
        push(off);
    }
}

void AlertStateMachine::onSendFailed() {
    if (state_ == State::PendingAck && !notSentSignaled_) {
        notSentSignaled_ = true;
        vibrate(Haptic::NotSent);
    }
}

uint32_t AlertStateMachine::windowRemainingMs(uint32_t now) const {
    if (state_ != State::Window) return 0;
    const uint32_t e = elapsed(now, windowStart_);
    return e >= windowMs_ ? 0 : windowMs_ - e;
}

}  // namespace ew
