#include "BatteryGauge.h"

#include <cstddef>

namespace ew {

namespace {
struct Point {
    uint16_t mv;
    uint8_t pct;
};
// Curva de descarga típica de LiPo a ~0,2C (pontos em ordem decrescente de tensão).
const Point kCurve[] = {
    {4200, 100}, {4150, 95}, {4110, 90}, {4080, 85}, {4020, 80}, {3980, 75}, {3950, 70},
    {3910, 65},  {3870, 60}, {3850, 55}, {3840, 50}, {3820, 45}, {3800, 40}, {3790, 35},
    {3770, 30},  {3750, 25}, {3730, 20}, {3710, 15}, {3690, 10}, {3610, 5},  {3270, 0},
};
constexpr size_t kCurveLen = sizeof(kCurve) / sizeof(kCurve[0]);
constexpr float kAlpha = 0.3f;     // suavização das leituras (a cada ~30 s)
constexpr uint8_t kRiseSteps = 3;  // leituras seguidas mais altas para aceitar subida sem carregar
}  // namespace

uint8_t lipoPercentFromMv(uint16_t mv) {
    if (mv >= kCurve[0].mv) return 100;
    if (mv <= kCurve[kCurveLen - 1].mv) return 0;
    for (size_t i = 1; i < kCurveLen; ++i) {
        if (mv >= kCurve[i].mv) {
            const Point& hi = kCurve[i - 1];
            const Point& lo = kCurve[i];
            const float f = static_cast<float>(mv - lo.mv) / static_cast<float>(hi.mv - lo.mv);
            return static_cast<uint8_t>(lo.pct + f * static_cast<float>(hi.pct - lo.pct) + 0.5f);
        }
    }
    return 0;
}

void BatteryGauge::update(uint16_t mvRaw, bool chargingKnown, bool charging) {
    if (mvRaw < 2500 || mvRaw > 4500) return;  // leitura impossível (divisor solto, ADC saturado)
    if (!init_) {
        emaMv_ = mvRaw;
        init_ = true;
        pct_ = lipoPercentFromMv(mvRaw);
    } else {
        emaMv_ += kAlpha * (static_cast<float>(mvRaw) - emaMv_);
    }
    const uint8_t candidate = lipoPercentFromMv(mv());
    const bool isCharging = chargingKnown && charging;
    if (isCharging || candidate <= pct_) {
        // descarregando: só desce; carregando: acompanha
        pct_ = candidate;
        riseCount_ = 0;
    } else if (++riseCount_ >= kRiseSteps) {
        // subida sustentada sem sinal de carga (carregador sem pino ligado, recuperação após pico)
        pct_ = candidate;
        riseCount_ = 0;
    }
    if (!isCharging && mv() <= kCriticalMv) {
        if (criticalCount_ < 255) criticalCount_++;
    } else {
        criticalCount_ = 0;
    }
}

}  // namespace ew
