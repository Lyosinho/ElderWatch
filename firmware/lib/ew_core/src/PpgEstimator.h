#pragma once
// Estimativa de frequência cardíaca e SpO2 por fotopletismografia (MAX30102) — RF06, D03.
// Processa um trecho de ~10 s (até kMaxSamples amostras) dos canais vermelho e infravermelho.
// Os valores são estimativas de acompanhamento, nunca diagnóstico (RN09).
#include <cstddef>
#include <cstdint>

namespace ew {

struct PpgResult {
    bool contact = false;   ///< sensor encostado na pele
    bool hrValid = false;
    int hr = 0;             ///< bpm
    bool spo2Valid = false;
    int spo2 = 0;           ///< %
    float quality = 0.0f;   ///< 0–1
    float perfusion = 0.0f; ///< índice de perfusão (CA/CC do infravermelho)
    float periodicity = 0.0f; ///< autocorrelação no intervalo entre batimentos (pulso real > 0,6)
    float saturation = 0.0f;  ///< fração das amostras do infravermelho no teto do conversor
    uint32_t irDc = 0;
};

class PpgEstimator {
public:
    static constexpr size_t kMaxSamples = 640;
    /// Nível CC do infravermelho que indica contato com a pele (calibrar no protótipo).
    static constexpr uint32_t kContactIrThreshold = 50000;
    /// Perto do teto do conversor de 18 bits (262143): o pulso some achatado.
    static constexpr uint32_t kSaturatedLevel = 260000;

    /// `fs` = amostras por segundo. Não é reentrante (usa buffers estáticos).
    static PpgResult estimate(const uint32_t* ir, const uint32_t* red, size_t n, float fs);
    static bool skinContact(uint32_t irDc) { return irDc >= kContactIrThreshold; }
    /// SpO2 pela razão das razões R (curva empírica da nota de aplicação da Maxim).
    static float spo2FromRatio(float r);
};

}  // namespace ew
