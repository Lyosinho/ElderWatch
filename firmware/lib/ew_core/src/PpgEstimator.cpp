#include "PpgEstimator.h"

#include <algorithm>
#include <cmath>

namespace ew {

namespace {
float gIrAc[PpgEstimator::kMaxSamples];
float gRedAc[PpgEstimator::kMaxSamples];
float gSmooth[PpgEstimator::kMaxSamples];
float gPeaks[PpgEstimator::kMaxSamples / 4];
float gIbis[PpgEstimator::kMaxSamples / 4];
float gMed[PpgEstimator::kMaxSamples / 4];
double gPrefix[PpgEstimator::kMaxSamples + 1];

// Remove a componente lenta (respiração, movimento lento) com média móvel centrada.
void detrend(const uint32_t* x, size_t n, size_t win, float* out, double& mean) {
    gPrefix[0] = 0.0;
    for (size_t i = 0; i < n; ++i) gPrefix[i + 1] = gPrefix[i] + static_cast<double>(x[i]);
    mean = gPrefix[n] / static_cast<double>(n);
    const size_t half = win / 2;
    for (size_t i = 0; i < n; ++i) {
        const size_t lo = i >= half ? i - half : 0;
        const size_t hi = std::min(n, i + half + 1);
        const double avg = (gPrefix[hi] - gPrefix[lo]) / static_cast<double>(hi - lo);
        out[i] = static_cast<float>(static_cast<double>(x[i]) - avg);
    }
}

float rms(const float* x, size_t n) {
    double s = 0.0;
    for (size_t i = 0; i < n; ++i) s += static_cast<double>(x[i]) * x[i];
    return static_cast<float>(std::sqrt(s / static_cast<double>(n)));
}

float clamp01(float v) { return v < 0.0f ? 0.0f : (v > 1.0f ? 1.0f : v); }
}  // namespace

float PpgEstimator::spo2FromRatio(float r) { return -45.060f * r * r + 30.354f * r + 94.845f; }

PpgResult PpgEstimator::estimate(const uint32_t* ir, const uint32_t* red, size_t n, float fs) {
    PpgResult res;
    if (n > kMaxSamples) n = kMaxSamples;
    if (fs < 10.0f || n < static_cast<size_t>(fs * 4.0f)) return res;

    double irMean = 0.0;
    double redMean = 0.0;
    size_t win = static_cast<size_t>(fs * 1.0f) | 1u;
    detrend(ir, n, win, gIrAc, irMean);
    detrend(red, n, win, gRedAc, redMean);
    res.irDc = static_cast<uint32_t>(irMean);
    res.contact = skinContact(res.irDc);
    if (!res.contact || redMean <= 1.0) return res;

    // suavização curta (~100 ms) e inversão: a absorção aumenta na sístole, o pulso vira um pico
    const size_t sw = std::max<size_t>(3, static_cast<size_t>(fs * 0.1f) | 1u);
    const size_t sh = sw / 2;
    for (size_t i = 0; i < n; ++i) {
        const size_t lo = i >= sh ? i - sh : 0;
        const size_t hi = std::min(n, i + sh + 1);
        float s = 0.0f;
        for (size_t k = lo; k < hi; ++k) s += gIrAc[k];
        gSmooth[i] = -s / static_cast<float>(hi - lo);
    }

    // limiar adaptativo: fração do percentil 90 da amplitude positiva
    float sorted90 = 0.0f;
    {
        // percentil aproximado por histograma de 64 faixas (evita ordenar)
        float mx = 0.0f;
        for (size_t i = 0; i < n; ++i) mx = std::max(mx, gSmooth[i]);
        if (mx <= 0.0f) return res;
        size_t hist[64] = {0};
        size_t pos = 0;
        for (size_t i = 0; i < n; ++i) {
            if (gSmooth[i] > 0.0f) {
                size_t b = static_cast<size_t>(gSmooth[i] / mx * 63.0f);
                hist[b]++;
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
    for (size_t i = 1; i + 1 < n; ++i) {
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
    float* ibis = gIbis;
    size_t nIbi = 0;
    size_t totalIbi = 0;
    for (size_t k = 1; k < peakCount; ++k) {
        const float ibi = (gPeaks[k] - gPeaks[k - 1]) / fs;
        totalIbi++;
        if (ibi >= 0.33f && ibi <= 1.5f) ibis[nIbi++] = ibi;
    }
    res.perfusion = static_cast<float>(rms(gIrAc, n) / irMean);
    if (nIbi < 3) return res;

    float* med = gMed;
    std::copy(ibis, ibis + nIbi, med);
    std::nth_element(med, med + nIbi / 2, med + nIbi);
    const float median = med[nIbi / 2];
    double sum = 0.0;
    double sum2 = 0.0;
    size_t valid = 0;
    for (size_t k = 0; k < nIbi; ++k) {
        if (ibis[k] >= 0.8f * median && ibis[k] <= 1.2f * median) {
            sum += ibis[k];
            sum2 += static_cast<double>(ibis[k]) * ibis[k];
            valid++;
        }
    }
    if (valid < 3) return res;
    const double meanIbi = sum / static_cast<double>(valid);
    const double var = std::max(0.0, sum2 / static_cast<double>(valid) - meanIbi * meanIbi);
    const float cv = static_cast<float>(std::sqrt(var) / meanIbi);

    // periodicidade: autocorrelação normalizada no intervalo típico entre batimentos. Pulso real
    // fica acima de 0,6; ruído e artefato de movimento ficam bem abaixo.
    float bestCorr = 0.0f;
    const long lag0 = std::lround(meanIbi * fs);
    for (long lag = lag0 - 2; lag <= lag0 + 2; ++lag) {
        if (lag < 1 || static_cast<size_t>(lag) >= n / 2) continue;
        double sxy = 0.0, sxx = 0.0, syy = 0.0;
        for (size_t i = 0; i + static_cast<size_t>(lag) < n; ++i) {
            const double x = gSmooth[i];
            const double y = gSmooth[i + static_cast<size_t>(lag)];
            sxy += x * y;
            sxx += x * x;
            syy += y * y;
        }
        if (sxx > 0.0 && syy > 0.0) bestCorr = std::max(bestCorr, static_cast<float>(sxy / std::sqrt(sxx * syy)));
    }

    const float qIbi = static_cast<float>(valid) / static_cast<float>(std::max<size_t>(totalIbi, 1));
    const float qPerf = clamp01(res.perfusion / 0.001f);
    const float qReg = clamp01(1.0f - (cv - 0.10f) / 0.15f);
    const float qPeriod = clamp01((bestCorr - 0.3f) / 0.4f);
    res.quality = std::min(std::min(qIbi, qPerf), std::min(qReg, qPeriod));

    const int hr = static_cast<int>(std::lround(60.0 / meanIbi));
    res.hr = hr;
    res.hrValid = res.quality >= 0.5f && hr >= 40 && hr <= 180;

    // SpO2: razão das razões (CA/CC do vermelho sobre CA/CC do infravermelho)
    const float acIr = rms(gIrAc, n);
    const float acRed = rms(gRedAc, n);
    if (acIr > 0.0f) {
        const float r = static_cast<float>((acRed / redMean) / (acIr / irMean));
        if (res.hrValid && res.quality >= 0.6f && r >= 0.2f && r <= 1.6f) {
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
