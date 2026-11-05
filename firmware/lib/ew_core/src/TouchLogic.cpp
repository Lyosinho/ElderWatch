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
            push(TouchEvent{TouchEvent::Type::Release, now, pressStart_, elapsed(rawSince_, pressStart_)});
        }
    }
    if (stable_ && !holdFired_ && elapsed(now, pressStart_) >= holdMs_) {
        holdFired_ = true;
        push(TouchEvent{TouchEvent::Type::Hold, now, pressStart_, elapsed(now, pressStart_)});
    }
}

}  // namespace ew
