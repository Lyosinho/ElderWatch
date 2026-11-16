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
    float periodicity = 0.0f; ///< autocorrelação no período do batimento (pulso real > 0,6)
    float saturation = 0.0f;  ///< fração das amostras do infravermelho no teto do conversor
    uint32_t irDc = 0;
};

/// Análise de um trecho antes de decidir o batimento (o PpgTracker junta vários trechos).
struct PpgWindow {
    bool contact = false;
    bool hasAcf = false;
    uint32_t irDc = 0;
    float saturation = 0.0f;
    float perfusion = 0.0f;
    float ratio = 0.0f;  ///< razão das razões R para a SpO2 (0 = sem cálculo)
    float fs = 0.0f;
    size_t minLag = 0;   ///< atrasos do período (180 a 40 bpm)
    size_t maxLag = 0;
    size_t acfTop = 0;   ///< maior atraso calculado na autocorrelação
};

class PpgEstimator {
public:
    static constexpr size_t kMaxSamples = 640;
    /// Autocorrelação até o dobro do maior período (40 bpm a 50 Hz = 75 amostras) com folga.
    static constexpr size_t kMaxAcfLag = 160;
    /// Nível CC do infravermelho que indica contato com a pele (calibrar no protótipo).
    static constexpr uint32_t kContactIrThreshold = 50000;
    /// Perto do teto do conversor de 18 bits (262143): o pulso some achatado.
    static constexpr uint32_t kSaturatedLevel = 260000;

    /// Um trecho sozinho. `fs` = amostras por segundo. Não é reentrante (usa buffers estáticos).
    static PpgResult estimate(const uint32_t* ir, const uint32_t* red, size_t n, float fs);
    /// Analisa um trecho: preenche `w` e a autocorrelação `acf` (atrasos 0..w.acfTop, kMaxAcfLag + 2 posições).
    static void analyze(const uint32_t* ir, const uint32_t* red, size_t n, float fs, PpgWindow& w, float* acf);
    /// Batimento, qualidade e SpO2 a partir de uma autocorrelação (de um trecho ou a média de vários).
    static PpgResult decide(const PpgWindow& w, const float* acf);
    static bool skinContact(uint32_t irDc) { return irDc >= kContactIrThreshold; }
    /// SpO2 pela razão das razões R (curva empírica da nota de aplicação da Maxim).
    static float spo2FromRatio(float r);
};

/// Junta a autocorrelação dos últimos trechos. No pulso o batimento é tão fraco que, num trecho de 10 s
/// sozinho, a periodicidade do pulso fica do tamanho da que o ruído alcança por acaso; o ruído não se
/// repete de um trecho para o outro e se anula na média, o pulso se repete e fica.
class PpgTracker {
public:
    /// trechos de 10 s, um a cada 5 s: a média cobre os últimos ~30 s
    static constexpr size_t kWindows = 5;

    PpgResult update(const uint32_t* ir, const uint32_t* red, size_t n, float fs);
    void reset() {
        count_ = 0;
        head_ = 0;
    }

private:
    float acf_[kWindows][PpgEstimator::kMaxAcfLag + 2]{};
    size_t top_[kWindows]{};
    float ratio_[kWindows]{};
    float avg_[PpgEstimator::kMaxAcfLag + 2]{};
    size_t count_ = 0;
    size_t head_ = 0;
};

}  // namespace ew
