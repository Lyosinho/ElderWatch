#include "MotionTracker.h"

#include <cmath>

#include "Types.h"

namespace ew {

void MotionTracker::update(uint32_t t, float ax, float ay, float az) {
    const float m = std::sqrt(ax * ax + ay * ay + az * az);
    const float lid = lidSign_ * az;
    if (!initialized_) {
        initialized_ = true;
        lastMovement_ = t;
        lidG_ = lid;
    }
    lidG_ += kLidAlpha * (lid - lidG_);
    if (lidG_ <= kLidDownG) lidDown_ = true;
    if (lidG_ >= kLidUpG) lidDown_ = false;
    window_[head_] = m;
    head_ = (head_ + 1) % kWindow;
    if (count_ < kWindow) count_++;
    float lo = window_[0];
    float hi = window_[0];
    for (size_t i = 1; i < count_; ++i) {
        if (window_[i] < lo) lo = window_[i];
        if (window_[i] > hi) hi = window_[i];
    }
    if (hi - lo > 2.0f * thresholdG_) lastMovement_ = t;
}

uint32_t MotionTracker::stillForMs(uint32_t now) const {
    if (!initialized_) return 0;
    return elapsed(now, lastMovement_);
}

}  // namespace ew
