#include "PpgEstimator.h"

#include <algorithm>
#include <cmath>

namespace ew {

namespace {
float gIrAc[PpgEstimator::kMaxSamples];
float gRedAc[PpgEstimator::kMaxSamples];
float gTmp[PpgEstimator::kMaxSamples];
float gSmooth[PpgEstimator::kMaxSamples];
float gRedSmooth[PpgEstimator::kMaxSamples];
float gPeaks[PpgEstimator::kMaxSamples / 4];
float gIbis[PpgEstimator::kMaxSamples / 4];
float gMed[PpgEstimator::kMaxSamples / 4];
double gPrefix[PpgEstimator::kMaxSamples + 1];

// Média móvel centrada de `win` amostras (a janela encolhe nas bordas).
void movingAverage(const float* x, size_t n, size_t win, float* out) {
    gPrefix[0] = 0.0;
    for (size_t i = 0; i < n; ++i) gPrefix[i + 1] = gPrefix[i] + static_cast<double>(x[i]);
    const size_t half = win / 2;
    for (size_t i = 0; i < n; ++i) {
        const size_t lo = i >= half ? i - half : 0;
        const size_t hi = std::min(n, i + half + 1);
        out[i] = static_cast<float>((gPrefix[hi] - gPrefix[lo]) / static_cast<double>(hi - lo));
    }
}

// Tira a componente lenta (respiração, movimento lento) subtraindo a média móvel de ~1 s duas vezes:
// no pulso a oscilação lenta tem o tamanho do batimento, e uma passada só deixava sobra demais.
double removeBaseline(const uint32_t* raw, size_t n, size_t win, float* out) {
    double sum = 0.0;
    for (size_t i = 0; i < n; ++i) {
        out[i] = static_cast<float>(raw[i]);
        sum += raw[i];
    }
    for (int pass = 0; pass < 2; ++pass) {
        movingAverage(out, n, win, gTmp);
        for (size_t i = 0; i < n; ++i) out[i] -= gTmp[i];
    }
    return sum / static_cast<double>(n);
}

float rms(const float* x, size_t lo, size_t hi) {
    double s = 0.0;
    for (size_t i = lo; i < hi; ++i) s += static_cast<double>(x[i]) * x[i];
    return static_cast<float>(std::sqrt(s / static_cast<double>(std::max<size_t>(hi - lo, 1))));
}

float clamp01(float v) { return v < 0.0f ? 0.0f : (v > 1.0f ? 1.0f : v); }

constexpr float kSpo2MinPeriodicity = 0.8f;
}  // namespace

float PpgEstimator::spo2FromRatio(float r) { return -45.060f * r * r + 30.354f * r + 94.845f; }

PpgResult PpgEstimator::estimate(const uint32_t* ir, const uint32_t* red, size_t n, float fs) {
    PpgResult res;
    if (n > kMaxSamples) n = kMaxSamples;
    if (fs < 10.0f || n < static_cast<size_t>(fs * 4.0f)) return res;

    size_t saturated = 0;
    for (size_t i = 0; i < n; ++i) saturated += ir[i] >= kSaturatedLevel ? 1u : 0u;
    res.saturation = static_cast<float>(saturated) / static_cast<float>(n);

    const size_t win = static_cast<size_t>(fs * 1.0f) | 1u;
    const double irMean = removeBaseline(ir, n, win, gIrAc);
    const double redMean = removeBaseline(red, n, win, gRedAc);
    res.irDc = static_cast<uint32_t>(irMean);
    res.contact = skinContact(res.irDc);
    if (!res.contact || redMean <= 1.0) return res;

    // as bordas da janela têm a média móvel incompleta: ficam fora da análise
    const size_t edge = static_cast<size_t>(fs * 0.6f);
    const size_t lo = edge;
    const size_t hi = n - edge;

    // suavização em duas passadas de ~140 ms (corta o ruído do pulso) e inversão: a absorção aumenta
    // na sístole, então o pulso vira um pico
    const size_t sw = std::max<size_t>(3, static_cast<size_t>(fs * 0.12f) | 1u);
    movingAverage(gIrAc, n, sw, gTmp);
    movingAverage(gTmp, n, sw, gSmooth);
    for (size_t i = 0; i < n; ++i) gSmooth[i] = -gSmooth[i];
    movingAverage(gRedAc, n, sw, gTmp);
    movingAverage(gTmp, n, sw, gRedSmooth);

    // limiar adaptativo: fração do percentil 90 da amplitude positiva (histograma de 64 faixas)
    float sorted90 = 0.0f;
    {
        float mx = 0.0f;
        for (size_t i = lo; i < hi; ++i) mx = std::max(mx, gSmooth[i]);
        if (mx <= 0.0f) return res;
        size_t hist[64] = {0};
        size_t pos = 0;
        for (size_t i = lo; i < hi; ++i) {
            if (gSmooth[i] > 0.0f) {
                hist[static_cast<size_t>(gSmooth[i] / mx * 63.0f)]++;
                pos++;
            }
        }
        size_t acc = 0;
        for (size_t b = 0; b < 64; ++b) {
            acc += hist[b];
            if (acc >= pos * 9 / 10) {
                sorted90 = mx * static_cast<float>(b + 1) / 64.0f;
                break;
            }
        }
    }
    const float thr = 0.3f * sorted90;
    const size_t minDist = static_cast<size_t>(fs * 0.33f);

    size_t peakCount = 0;
    size_t lastIdx = 0;
    bool haveLast = false;
    for (size_t i = std::max<size_t>(lo, 1); i + 1 < hi; ++i) {
        const float v = gSmooth[i];
        if (v <= thr || v <= gSmooth[i - 1] || v < gSmooth[i + 1]) continue;
        // interpolação parabólica para precisão abaixo de uma amostra
        const float a = gSmooth[i - 1];
        const float c = gSmooth[i + 1];
        const float den = a - 2.0f * v + c;
        const float off = std::fabs(den) > 1e-9f ? 0.5f * (a - c) / den : 0.0f;
        const float t = static_cast<float>(i) + off;
        if (haveLast && i - lastIdx < minDist) {
            if (v > gSmooth[lastIdx] && peakCount > 0) {
                gPeaks[peakCount - 1] = t;
                lastIdx = i;
            }
            continue;
        }
        if (peakCount < kMaxSamples / 4) gPeaks[peakCount++] = t;
        lastIdx = i;
        haveLast = true;
    }

    // intervalos entre batimentos (s) dentro de 40–180 bpm
    size_t nIbi = 0;
    size_t totalIbi = 0;
    for (size_t k = 1; k < peakCount; ++k) {
        const float ibi = (gPeaks[k] - gPeaks[k - 1]) / fs;
        totalIbi++;
        if (ibi >= 0.33f && ibi <= 1.5f) gIbis[nIbi++] = ibi;
    }
    // CA medida no sinal já suavizado: com pulso fraco, o ruído inflava o vermelho e puxava a SpO2 para baixo
    const float acIr = rms(gSmooth, lo, hi);
    res.perfusion = static_cast<float>(acIr / irMean);
    if (nIbi < 3) return res;

    std::copy(gIbis, gIbis + nIbi, gMed);
    std::nth_element(gMed, gMed + nIbi / 2, gMed + nIbi);
    const float median = gMed[nIbi / 2];
    double sum = 0.0;
    double sum2 = 0.0;
    size_t valid = 0;
    for (size_t k = 0; k < nIbi; ++k) {
        if (gIbis[k] >= 0.75f * median && gIbis[k] <= 1.25f * median) {
            sum += gIbis[k];
            sum2 += static_cast<double>(gIbis[k]) * gIbis[k];
            valid++;
        }
    }
    if (valid < 3) return res;
    const double meanIbi = sum / static_cast<double>(valid);
    const double var = std::max(0.0, sum2 / static_cast<double>(valid) - meanIbi * meanIbi);
    const float cv = static_cast<float>(std::sqrt(var) / meanIbi);

    // periodicidade: autocorrelação normalizada no intervalo típico entre batimentos. É o que separa
    // pulso de ruído: ruído suavizado fica perto de 0 nesse atraso; pulso, mesmo fraco, bem acima.
    float bestCorr = 0.0f;
    const long lag0 = std::lround(meanIbi * fs);
    for (long lag = lag0 - 2; lag <= lag0 + 2; ++lag) {
        if (lag < 1 || static_cast<size_t>(lag) >= (hi - lo) / 2) continue;
        double sxy = 0.0, sxx = 0.0, syy = 0.0;
        for (size_t i = lo; i + static_cast<size_t>(lag) < hi; ++i) {
            const double x = gSmooth[i];
            const double y = gSmooth[i + static_cast<size_t>(lag)];
            sxy += x * y;
            sxx += x * x;
            syy += y * y;
        }
        if (sxx > 0.0 && syy > 0.0) bestCorr = std::max(bestCorr, static_cast<float>(sxy / std::sqrt(sxx * syy)));
    }

    const float qIbi = static_cast<float>(valid) / static_cast<float>(std::max<size_t>(totalIbi, 1));
    const float qPerf = clamp01(res.perfusion / 0.0003f);
    const float qReg = clamp01(1.0f - (cv - 0.12f) / 0.18f);
    const float qPeriod = clamp01((bestCorr - 0.45f) / 0.3f);
    res.quality = std::min(std::min(qIbi, qPerf), std::min(qReg, qPeriod));
    res.periodicity = bestCorr;

    const int hr = static_cast<int>(std::lround(60.0 / meanIbi));
    res.hr = hr;
    res.hrValid = res.quality >= 0.5f && hr >= 40 && hr <= 180;

    // SpO2: razão das razões (CA/CC do vermelho sobre CA/CC do infravermelho). A CA do vermelho vem da
    // regressão do vermelho contra o infravermelho: o ruído do vermelho não acompanha o formato do
    // pulso e se anula, em vez de inflar a CA (o que puxava a SpO2 para baixo com pulso fraco).
    double sxy = 0.0, sxx = 0.0;
    for (size_t i = lo; i < hi; ++i) {
        sxy += static_cast<double>(gRedSmooth[i]) * -gSmooth[i];
        sxx += static_cast<double>(gSmooth[i]) * gSmooth[i];
    }
    const double slope = sxx > 0.0 ? sxy / sxx : 0.0;
    if (slope > 0.0) {
        const float r = static_cast<float>(slope * irMean / redMean);
        // a SpO2 exige sinal mais limpo que o batimento: com pulso fraco o ruído ainda puxa a razão R
        // para cima (SpO2 para baixo), e um "abaixo do normal" falso é pior que não mostrar
        if (res.hrValid && res.quality >= 0.8f && bestCorr >= kSpo2MinPeriodicity && r >= 0.2f && r <= 1.6f) {
            float s = spo2FromRatio(r);
            if (s > 100.0f) s = 100.0f;
            if (s >= 70.0f) {
                res.spo2 = static_cast<int>(std::lround(s));
                res.spo2Valid = true;
            }
        }
    }
    return res;
}

}  // namespace ew
