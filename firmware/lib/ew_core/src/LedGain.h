#pragma once
// Corrente dos LEDs do MAX30102 ajustada pelo nível do infravermelho de cada trecho analisado. No
// pulso o batimento é da ordem do ruído do próprio sensor (~0,015% da luz): mais luz reduz o peso
// desse ruído. Sobe quando o nível está baixo e desce antes de saturar o conversor (262 mil). Sem
// contato com a pele nunca sobe, para o ar ou a mesa não parecerem pele.
#include <cstddef>
#include <cstdint>

#include "PpgEstimator.h"

namespace ew {

class LedGain {
public:
    /// ~7,2 / 9,8 / 12,6 / 15,4 mA (passos de ~1,3x: um passo nunca pula a faixa-alvo inteira).
    static constexpr uint8_t kLevels[] = {0x24, 0x31, 0x3F, 0x4D};
    static constexpr size_t kLevelCount = sizeof(kLevels) / sizeof(kLevels[0]);
    static constexpr uint32_t kLowDc = 150000;
    static constexpr uint32_t kHighDc = 235000;
    static constexpr float kMaxSaturation = 0.005f;

    uint8_t amplitude() const { return kLevels[level_]; }
    size_t level() const { return level_; }
    void reset() { level_ = 0; }

    /// Depois de cada trecho analisado. Retorna true se a corrente mudou (o trecho seguinte recomeça).
    bool update(uint32_t irDc, float saturation) {
        if ((saturation > kMaxSaturation || irDc > kHighDc) && level_ > 0) {
            level_--;
            return true;
        }
        if (irDc >= PpgEstimator::kContactIrThreshold && irDc < kLowDc && level_ + 1 < kLevelCount) {
            level_++;
            return true;
        }
        return false;
    }

private:
    size_t level_ = 0;
};

}  // namespace ew
