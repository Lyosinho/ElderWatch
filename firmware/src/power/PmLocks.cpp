#include "PmLocks.h"

#include <sdkconfig.h>

#include <atomic>

#if CONFIG_PM_ENABLE
#include <esp_pm.h>
#endif

namespace ew {
namespace pm {

namespace {
constexpr size_t kCount = static_cast<size_t>(Lock::Count);
const char* const kNames[kCount] = {"I2c", "Ppg", "Net", "Ota", "Haptic", "Ui", "Usb", "Battery"};
std::atomic<int16_t> gDepth[kCount];
bool gState[kCount];  // travas de estado: cada uma com um único dono
#if CONFIG_PM_ENABLE
esp_pm_lock_handle_t gNoSleep[kCount] = {};
esp_pm_lock_handle_t gCpuMax[kCount] = {};
bool needsCpuMax(Lock l) { return l == Lock::Net || l == Lock::Ota; }
#endif
}  // namespace

void init() {
#if CONFIG_PM_ENABLE
    for (size_t i = 0; i < kCount; ++i) {
        if (!gNoSleep[i]) esp_pm_lock_create(ESP_PM_NO_LIGHT_SLEEP, 0, kNames[i], &gNoSleep[i]);
        if (needsCpuMax(static_cast<Lock>(i)) && !gCpuMax[i]) {
            esp_pm_lock_create(ESP_PM_CPU_FREQ_MAX, 0, kNames[i], &gCpuMax[i]);
        }
    }
#endif
}

bool available() {
#if CONFIG_PM_ENABLE
    return true;
#else
    return false;
#endif
}

void acquire(Lock l) {
    const size_t i = static_cast<size_t>(l);
    gDepth[i]++;
#if CONFIG_PM_ENABLE
    if (gNoSleep[i]) esp_pm_lock_acquire(gNoSleep[i]);
    if (gCpuMax[i]) esp_pm_lock_acquire(gCpuMax[i]);
#endif
}

void release(Lock l) {
    const size_t i = static_cast<size_t>(l);
    gDepth[i]--;
#if CONFIG_PM_ENABLE
    if (gCpuMax[i]) esp_pm_lock_release(gCpuMax[i]);
    if (gNoSleep[i]) esp_pm_lock_release(gNoSleep[i]);
#endif
}

void set(Lock l, bool on) {
    const size_t i = static_cast<size_t>(l);
    if (gState[i] == on) return;
    gState[i] = on;
    if (on) {
        acquire(l);
    } else {
        release(l);
    }
}

bool held(Lock l) { return gDepth[static_cast<size_t>(l)] > 0; }

String describe() {
    String s;
    for (size_t i = 0; i < kCount; ++i) {
        if (gDepth[i] > 0) {
            if (s.length()) s += ' ';
            s += kNames[i];
        }
    }
    return s.length() ? s : String("nenhuma");
}

}  // namespace pm
}  // namespace ew
