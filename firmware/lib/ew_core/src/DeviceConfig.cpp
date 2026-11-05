#include "DeviceConfig.h"

namespace ew {

namespace {
template <typename T>
bool inRange(T v, T lo, T hi) {
    return v >= lo && v <= hi;
}
}  // namespace

bool isValid(const DeviceConfig& c) {
    const FallConfig& f = c.fall;
    return c.version >= 1 && inRange<uint32_t>(c.telemetryS, 10, 3600) &&
           inRange<uint32_t>(c.readingEveryS, 60, 7200) && inRange<uint32_t>(c.readingWindowS, 10, 120) &&
           inRange<uint32_t>(c.alertReadingS, 5, 120) && inRange<uint32_t>(c.cancelWindowS, 5, 60) &&
           inRange<uint32_t>(c.sosHoldMs, 0, 5000) && inRange<uint32_t>(c.offlineVibrateMin, 0, 120) &&
           inRange(f.freeFallG, 0.1f, 1.0f) && inRange<uint32_t>(f.freeFallMinMs, 0, 1000) &&
           inRange(f.impactG, 1.2f, 16.0f) && inRange<uint32_t>(f.impactWindowMs, 100, 3000) &&
           inRange<uint32_t>(f.settleMs, 0, 5000) && inRange<uint32_t>(f.stillCheckMs, 500, 30000) &&
           inRange(f.stillMaxDevG, 0.01f, 1.0f) && inRange(f.noFreeFallImpactG, 1.2f, 16.0f) &&
           inRange(f.minOrientationDeg, 0.0f, 180.0f);
}

}  // namespace ew
