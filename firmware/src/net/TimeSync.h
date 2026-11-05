#pragma once
// Relógio da pulseira: SNTP (a.st1.ntp.br, pool.ntp.org) e, como reserva, o "serverTime" das
// respostas do servidor (PROTOCOLO.md). Horários em ms desde a época Unix (UTC).
#include <Arduino.h>

namespace ew {

class TimeSync {
public:
    static constexpr int64_t kValidAfterMs = 1704067200000LL;  // 01/01/2024

    void begin();
    bool valid() const;
    /// Agora em ms (0 se o relógio ainda não é confiável).
    int64_t nowMs() const;
    /// Converte um instante do millis() para a época (0 se o relógio não é confiável).
    int64_t epochAtUptime(uint32_t uptimeMs) const;
    /// Ajusta pelo servidor quando o SNTP não sincronizou ou o desvio é grande.
    void onServerTime(int64_t serverMs, uint32_t rttMs);
    bool ntpSynced() const { return ntpSynced_; }

private:
    static void onNtpSync(struct timeval* tv);
    static volatile bool ntpSynced_;
};

}  // namespace ew
