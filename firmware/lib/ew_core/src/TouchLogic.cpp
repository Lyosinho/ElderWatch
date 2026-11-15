#include "TouchLogic.h"

#include "Types.h"

namespace ew {

void TouchLogic::push(const TouchEvent& e) {
    if (size_ == kQueue) {  // descarta o mais antigo
        head_ = (head_ + 1) % kQueue;
        size_--;
    }
    queue_[(head_ + size_) % kQueue] = e;
    size_++;
}

// Um toque que acionou o "segurar" (SOS) ou que durou demais não conta como toque rápido.
void TouchLogic::registerTap(uint32_t now, uint32_t releasedAt, uint32_t durationMs) {
    if (holdFired_ || durationMs > tapMaxMs_) {
        hasTap_ = false;
        return;
    }
    if (hasTap_ && elapsed(pressStart_, lastTapEnd_) <= gapMaxMs_) {
        hasTap_ = false;
        push(TouchEvent{TouchEvent::Type::DoubleTap, now, pressStart_, durationMs});
        return;
    }
    hasTap_ = true;
    lastTapEnd_ = releasedAt;
}

bool TouchLogic::poll(TouchEvent& e) {
    if (size_ == 0) return false;
    e = queue_[head_];
    head_ = (head_ + 1) % kQueue;
    size_--;
    return true;
}

void TouchLogic::update(uint32_t now, bool level) {
    if (!started_) {
        started_ = true;
        raw_ = level;
        rawSince_ = now;
        // um toque já presente ao ligar não vale como acionamento
        stable_ = level;
        pressStart_ = now;
        holdFired_ = true;
        return;
    }
    if (level != raw_) {
        raw_ = level;
        rawSince_ = now;
    }
    if (raw_ != stable_ && elapsed(now, rawSince_) >= debounceMs_) {
        stable_ = raw_;
        if (stable_) {
            pressStart_ = rawSince_;
            holdFired_ = false;
            push(TouchEvent{TouchEvent::Type::Press, now, pressStart_, 0});
            if (holdMs_ == 0) {
                holdFired_ = true;
                push(TouchEvent{TouchEvent::Type::Hold, now, pressStart_, 0});
            }
        } else {
            const uint32_t duration = elapsed(rawSince_, pressStart_);
            push(TouchEvent{TouchEvent::Type::Release, now, pressStart_, duration});
            registerTap(now, rawSince_, duration);
        }
    }
    if (stable_ && !holdFired_ && elapsed(now, pressStart_) >= holdMs_) {
        holdFired_ = true;
        push(TouchEvent{TouchEvent::Type::Hold, now, pressStart_, elapsed(now, pressStart_)});
    }
}

}  // namespace ew
