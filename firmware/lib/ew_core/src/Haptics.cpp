#include "Haptics.h"

#include <cstddef>

#include "Types.h"

namespace ew {

namespace {
const HapticStep kTrigger[] = {{600, 0}};
const HapticStep kReminder[] = {{120, 0}};
const HapticStep kCancelled[] = {{120, 150}, {120, 0}};
const HapticStep kRegistered[] = {{600, 200}, {150, 0}};
const HapticStep kThreeShort[] = {{150, 150}, {150, 150}, {150, 0}};
const HapticStep kOtaDone[] = {{500, 300}, {500, 0}};
const HapticStep kTest[] = {{300, 0}};
const HapticStep kLowBattery[] = {{80, 120}, {80, 0}};
const HapticStep kProvOpen[] = {{120, 150}, {120, 150}, {500, 0}};
const HapticStep kProvFail[] = {{900, 0}};

template <size_t N>
const HapticStep* pick(const HapticStep (&arr)[N], uint8_t& count) {
    count = static_cast<uint8_t>(N);
    return arr;
}
}  // namespace

const char* hapticName(Haptic h) {
    switch (h) {
        case Haptic::Trigger: return "acionamento";
        case Haptic::Reminder: return "lembrete";
        case Haptic::Cancelled: return "cancelado";
        case Haptic::Registered: return "registrado";
        case Haptic::NotSent: return "nao_enviado";
        case Haptic::Offline: return "sem_conexao";
        case Haptic::OtaDone: return "atualizado";
        case Haptic::Test: return "teste";
        case Haptic::LowBattery: return "bateria_critica";
        case Haptic::ProvOpen: return "troca_wifi";
        case Haptic::ProvDone: return "rede_salva";
        case Haptic::ProvFail: return "rede_falhou";
        case Haptic::None: break;
    }
    return "nenhum";
}

uint8_t HapticPlayer::priority(Haptic h) {
    switch (h) {
        case Haptic::Trigger:
        case Haptic::Cancelled: return 5;
        case Haptic::Registered:
        case Haptic::NotSent: return 4;
        case Haptic::Reminder: return 3;
        case Haptic::OtaDone:
        case Haptic::Test:
        case Haptic::ProvOpen:
        case Haptic::ProvDone:
        case Haptic::ProvFail: return 2;
        case Haptic::Offline:
        case Haptic::LowBattery: return 1;
        case Haptic::None: break;
    }
    return 0;
}

const HapticStep* HapticPlayer::steps(Haptic h, uint8_t& count) {
    switch (h) {
        case Haptic::Trigger: return pick(kTrigger, count);
        case Haptic::Reminder: return pick(kReminder, count);
        case Haptic::Cancelled: return pick(kCancelled, count);
        case Haptic::Registered: return pick(kRegistered, count);
        case Haptic::NotSent:
        case Haptic::Offline: return pick(kThreeShort, count);
        case Haptic::OtaDone: return pick(kOtaDone, count);
        case Haptic::Test: return pick(kTest, count);
        case Haptic::LowBattery: return pick(kLowBattery, count);
        case Haptic::ProvOpen: return pick(kProvOpen, count);
        case Haptic::ProvDone: return pick(kOtaDone, count);
        case Haptic::ProvFail: return pick(kProvFail, count);
        case Haptic::None: break;
    }
    count = 0;
    return nullptr;
}

void HapticPlayer::start(Haptic h, uint32_t now) {
    steps_ = steps(h, count_);
    current_ = (steps_ && count_ > 0) ? h : Haptic::None;
    index_ = 0;
    on_ = true;
    phaseStart_ = now;
}

void HapticPlayer::play(Haptic h, uint32_t now) {
    if (h == Haptic::None) return;
    if (current_ == Haptic::None || priority(h) >= priority(current_)) {
        start(h, now);
    } else {
        queued_ = h;
    }
}

uint8_t HapticPlayer::update(uint32_t now) {
    if (current_ == Haptic::None) {
        if (queued_ != Haptic::None) {
            const Haptic next = queued_;
            queued_ = Haptic::None;
            start(next, now);
        } else {
            return 0;
        }
    }
    // avança quantas fases já tiverem terminado (robusto a atrasos do laço)
    for (;;) {
        const HapticStep& s = steps_[index_];
        const uint32_t dur = on_ ? s.onMs : s.offMs;
        if (elapsed(now, phaseStart_) < dur) break;
        phaseStart_ += dur;
        if (on_) {
            on_ = false;
            if (s.offMs == 0) {
                index_++;
                on_ = true;
            }
        } else {
            index_++;
            on_ = true;
        }
        if (index_ >= count_) {
            current_ = Haptic::None;
            steps_ = nullptr;
            if (queued_ != Haptic::None) {
                const Haptic next = queued_;
                queued_ = Haptic::None;
                start(next, now);
                continue;
            }
            return 0;
        }
    }
    return on_ ? 255 : 0;
}

}  // namespace ew
