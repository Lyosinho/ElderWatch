#pragma once
// Estimativa da carga da bateria LiPo (3,7 V) pela tensão (RF20).
#include <cstdint>

namespace ew {

/// Curva típica de uma célula LiPo em repouso/carga leve: tensão (mV) → carga (%).
uint8_t lipoPercentFromMv(uint16_t mv);

class BatteryGauge {
public:
    static constexpr uint16_t kCriticalMv = 3400;  ///< abaixo disso: modo de proteção
    static constexpr uint8_t kCriticalReadings = 3;

    /// Nova leitura da tensão (já corrigida pelo divisor). `charging` vale só se `chargingKnown`.
    void update(uint16_t mvRaw, bool chargingKnown, bool charging);

    bool valid() const { return init_; }
    uint16_t mv() const { return static_cast<uint16_t>(emaMv_ + 0.5f); }
    uint8_t percent() const { return pct_; }
    /// Bateria crítica de forma sustentada e sem carregar.
    bool critical() const { return criticalCount_ >= kCriticalReadings; }

private:
    float emaMv_ = 0.0f;
    bool init_ = false;
    uint8_t pct_ = 0;
    uint8_t riseCount_ = 0;
    uint8_t criticalCount_ = 0;
};

}  // namespace ew
