#include "TimeSync.h"

#include <esp_sntp.h>
#include <sys/time.h>
#include <time.h>

#include "../Log.h"
#include "config.h"

namespace ew {

volatile bool TimeSync::ntpSynced_ = false;

void TimeSync::onNtpSync(struct timeval*) { ntpSynced_ = true; }

void TimeSync::begin() {
    sntp_set_time_sync_notification_cb(onNtpSync);
    configTime(0, 0, NTP_SERVER_1, NTP_SERVER_2);  // UTC; o fuso de exibição é do servidor/painel
}

bool TimeSync::valid() const { return nowMs() > 0; }

int64_t TimeSync::nowMs() const {
    struct timeval tv;
    gettimeofday(&tv, nullptr);
    const int64_t ms = static_cast<int64_t>(tv.tv_sec) * 1000LL + tv.tv_usec / 1000;
    return ms >= kValidAfterMs ? ms : 0;
}

int64_t TimeSync::epochAtUptime(uint32_t uptimeMs) const {
    const int64_t now = nowMs();
    if (now <= 0) return 0;
    const uint32_t ago = millis() - uptimeMs;
    return now - static_cast<int64_t>(ago);
}

void TimeSync::onServerTime(int64_t serverMs, uint32_t rttMs) {
    if (serverMs < kValidAfterMs) return;
    const int64_t estimate = serverMs + rttMs / 2;
    const int64_t local = nowMs();
    const int64_t diff = local > 0 ? estimate - local : 0;
    if (ntpSynced_) {
        // o SNTP é a referência; um desvio grande indica relógio errado no servidor
        if (diff > 5000 || diff < -5000) {
            LOGW("hora", "relogio do servidor difere do SNTP em %lld ms", static_cast<long long>(diff));
        }
        return;
    }
    if (local <= 0 || diff > 1000 || diff < -1000) {
        struct timeval tv;
        tv.tv_sec = static_cast<time_t>(estimate / 1000);
        tv.tv_usec = static_cast<suseconds_t>((estimate % 1000) * 1000);
        settimeofday(&tv, nullptr);
        LOGI("hora", "relogio ajustado pelo servidor (diferenca %lld ms)", static_cast<long long>(diff));
    }
}

}  // namespace ew
