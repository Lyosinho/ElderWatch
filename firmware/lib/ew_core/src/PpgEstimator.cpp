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
// a linha de base é tirada num trecho com as pontas espelhadas (até kMaxPad amostras de cada lado)
constexpr size_t kMaxPad = 192;
float gExt[PpgEstimator::kMaxSamples + 2 * kMaxPad];
float gExtTmp[PpgEstimator::kMaxSamples + 2 * kMaxPad];
double gPrefix[PpgEstimator::kMaxSamples + 2 * kMaxPad + 1];
float gAcf[PpgEstimator::kMaxAcfLag + 2];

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

// Tira a componente lenta (respiração, movimento lento) subtraindo a média móvel de ~1,5 s três vezes.
// No pulso a oscilação lenta é dezenas de vezes maior que o batimento; com 1,5 s o batimento lento de
// quem está em repouso (~50 bpm) passa inteiro (com 1 s perdia um quarto), e três passadas deixam a
// sobra da respiração abaixo de 0,1% (com duas, ficava do tamanho de um pulso fraco).
// As pontas são estendidas por reflexão ímpar (pelo ponto da borda, como o filtfilt do scipy), que
// mantém a inclinação contínua: com a janela encolhendo nas bordas, a sobra da oscilação lenta
// avançava ~2 s para dentro do trecho e, a 90 bpm, já pesava mais que o pulso; o espelho simples
// deixava uma quina na emenda, que as passadas também espalhavam.
double removeBaseline(const uint32_t* raw, size_t n, size_t win, float* out) {
    constexpr int kPasses = 3;
    const size_t pad = std::min(std::min(n - 1, kMaxPad), kPasses * (win / 2));
    const size_t m = n + 2 * pad;
    double sum = 0.0;
    for (size_t i = 0; i < n; ++i) sum += raw[i];
    const float first = static_cast<float>(raw[0]);
    const float last = static_cast<float>(raw[n - 1]);
    for (size_t i = 0; i < m; ++i) {
        const long j = static_cast<long>(i) - static_cast<long>(pad);
        if (j < 0) {
            gExt[i] = 2.0f * first - static_cast<float>(raw[-j]);
        } else if (j >= static_cast<long>(n)) {
            gExt[i] = 2.0f * last - static_cast<float>(raw[2 * static_cast<long>(n) - 2 - j]);
        } else {
            gExt[i] = static_cast<float>(raw[j]);
        }
    }
    for (int pass = 0; pass < kPasses; ++pass) {
        movingAverage(gExt, m, win, gExtTmp);
        for (size_t i = 0; i < m; ++i) gExt[i] -= gExtTmp[i];
    }
    for (size_t i = 0; i < n; ++i) out[i] = gExt[pad + i];
    return sum / static_cast<double>(n);
}

float rms(const float* x, size_t lo, size_t hi) {
    double s = 0.0;
    for (size_t i = lo; i < hi; ++i) s += static_cast<double>(x[i]) * x[i];
    return static_cast<float>(std::sqrt(s / static_cast<double>(std::max<size_t>(hi - lo, 1))));
}

// autocorrelação normalizada do trecho [lo, hi) no atraso `lag`
float correlation(const float* x, size_t lo, size_t hi, size_t lag) {
    double sxy = 0.0, sxx = 0.0, syy = 0.0;
    for (size_t i = lo; i + lag < hi; ++i) {
        const double a = x[i];
        const double b = x[i + lag];
        sxy += a * b;
        sxx += a * a;
        syy += b * b;
    }
    return sxx > 0.0 && syy > 0.0 ? static_cast<float>(sxy / std::sqrt(sxx * syy)) : 0.0f;
}

bool isLocalMax(const float* acf, size_t lag) { return acf[lag] >= acf[lag - 1] && acf[lag] >= acf[lag + 1]; }

float clamp01(float v) { return v < 0.0f ? 0.0f : (v > 1.0f ? 1.0f : v); }

constexpr float kSpo2MinPeriodicity = 0.8f;

PpgResult baseResult(const PpgWindow& w) {
    PpgResult res;
    res.contact = w.contact;
    res.irDc = w.irDc;
    res.saturation = w.saturation;
    res.perfusion = w.perfusion;
    return res;
}
}  // namespace

float PpgEstimator::spo2FromRatio(float r) { return -45.060f * r * r + 30.354f * r + 94.845f; }

void PpgEstimator::analyze(const uint32_t* ir, const uint32_t* red, size_t n, float fs, PpgWindow& w, float* acf) {
    w = PpgWindow{};
    w.fs = fs;
    if (n > kMaxSamples) n = kMaxSamples;
    if (fs < 10.0f || n < static_cast<size_t>(fs * 4.0f)) return;

    size_t saturated = 0;
    for (size_t i = 0; i < n; ++i) saturated += ir[i] >= kSaturatedLevel ? 1u : 0u;
    w.saturation = static_cast<float>(saturated) / static_cast<float>(n);

    const size_t win = static_cast<size_t>(fs * 1.5f) | 1u;
    const double irMean = removeBaseline(ir, n, win, gIrAc);
    const double redMean = removeBaseline(red, n, win, gRedAc);
    w.irDc = static_cast<uint32_t>(irMean);
    w.contact = skinContact(w.irDc);
    if (!w.contact || redMean <= 1.0) return;

    // as bordas da janela têm a média móvel incompleta: ficam fora da análise
    const size_t edge = static_cast<size_t>(fs * 0.4f);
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

    // CA medida no sinal já suavizado: com pulso fraco, o ruído inflava o vermelho e puxava a SpO2 para baixo
    const float acIr = rms(gSmooth, lo, hi);
    w.perfusion = static_cast<float>(acIr / irMean);

    // SpO2: razão das razões. A CA do vermelho vem da regressão do vermelho contra o infravermelho: o
    // ruído do vermelho não acompanha o formato do pulso e se anula, em vez de inflar a CA.
    double sxy = 0.0, sxx = 0.0;
    for (size_t i = lo; i < hi; ++i) {
        sxy += static_cast<double>(gRedSmooth[i]) * -gSmooth[i];
        sxx += static_cast<double>(gSmooth[i]) * gSmooth[i];
    }
    const double slope = sxx > 0.0 ? sxy / sxx : 0.0;
    w.ratio = slope > 0.0 ? static_cast<float>(slope * irMean / redMean) : 0.0f;

    // Autocorrelação nos atrasos de 180 a 40 bpm e no dobro deles. Contar picos falhava no pulso, onde
    // o batimento é tão fraco que o ruído cria picos entre um e outro.
    const size_t span = hi - lo;
    w.minLag = std::max<size_t>(2, static_cast<size_t>(fs * 60.0f / 180.0f));
    w.maxLag = std::min<size_t>(static_cast<size_t>(std::ceil(fs * 60.0f / 40.0f)), span / 3);
    if (w.maxLag <= w.minLag + 1) return;
    w.acfTop = std::min<size_t>(std::min(2 * w.maxLag + 2, span / 2), kMaxAcfLag + 1);
    acf[0] = 1.0f;
    for (size_t lag = 1; lag <= w.acfTop; ++lag) acf[lag] = correlation(gSmooth, lo, hi, lag);
    w.hasAcf = true;
}

PpgResult PpgEstimator::decide(const PpgWindow& w, const float* acf) {
    PpgResult res = baseResult(w);
    if (!w.contact || !w.hasAcf) return res;

    size_t bestLag = 0;
    float best = -1.0f;
    for (size_t lag = w.minLag; lag <= w.maxLag && lag + 1 <= w.acfTop; ++lag) {
        if (isLocalMax(acf, lag) && acf[lag] > best) {
            best = acf[lag];
            bestLag = lag;
        }
    }
    if (bestLag == 0) return res;
    // um pulso também se repete em 2 e 3 períodos: fica o menor atraso quase tão bom quanto o melhor
    for (size_t lag = w.minLag; lag < bestLag; ++lag) {
        if (isLocalMax(acf, lag) && acf[lag] >= 0.85f * best) {
            best = acf[lag];
            bestLag = lag;
            break;
        }
    }
    // pulso fraco: o melhor atraso pode ser o dobro do período. Se na metade dele também há um pico
    // positivo forte, o período é a metade (no meio de um período de verdade a autocorrelação é negativa)
    const size_t half = bestLag / 2;
    if (half > w.minLag) {
        size_t halfLag = 0;
        float halfBest = -1.0f;
        for (size_t lag = std::max(w.minLag, half - 2); lag <= half + 2; ++lag) {
            if (isLocalMax(acf, lag) && acf[lag] > halfBest) {
                halfBest = acf[lag];
                halfLag = lag;
            }
        }
        if (halfLag != 0 && halfBest >= 0.6f * best) {
            best = halfBest;
            bestLag = halfLag;
        }
    }
    const float a = acf[bestLag - 1];
    const float b = acf[bestLag];
    const float c = acf[bestLag + 1];
    const float den = a - 2.0f * b + c;
    const float off = std::fabs(den) > 1e-9f ? 0.5f * (a - c) / den : 0.0f;
    const float lag = static_cast<float>(bestLag) + std::max(-0.5f, std::min(0.5f, off));
    res.periodicity = best;

    // repetição no dobro do período: o pulso se repete de novo; o ruído, que às vezes alinha por acaso
    // num atraso, quase nunca alinha nos dois
    const size_t lag2 = static_cast<size_t>(std::lround(2.0f * lag));
    float second = best;
    if (lag2 + 1 <= w.acfTop) second = std::max(acf[lag2 - 1], std::max(acf[lag2], acf[lag2 + 1]));

    // a perfusão só barra o que é quase plano (o ruído quem barra é a periodicidade): o pulso do braço
    // em repouso fica em ~0,01–0,03% da luz
    const float qPerf = clamp01(w.perfusion / 0.0001f);
    const float qPeriod = clamp01((best - 0.45f) / 0.3f);
    const float qRepeat = clamp01((second - 0.1f) / 0.3f);
    res.quality = std::min(qPerf, std::min(qPeriod, qRepeat));

    const int hr = static_cast<int>(std::lround(60.0f * w.fs / lag));
    res.hr = hr;
    res.hrValid = res.quality >= 0.5f && hr >= 40 && hr <= 180;

    // a SpO2 exige sinal mais limpo que o batimento: com pulso fraco o ruído ainda puxa a razão R
    const float r = w.ratio;
    if (res.hrValid && res.quality >= 0.8f && best >= kSpo2MinPeriodicity && r >= 0.2f && r <= 1.6f) {
        float s = spo2FromRatio(r);
        if (s > 100.0f) s = 100.0f;
        if (s >= 70.0f) {
            res.spo2 = static_cast<int>(std::lround(s));
            res.spo2Valid = true;
        }
    }
    return res;
}

PpgResult PpgEstimator::estimate(const uint32_t* ir, const uint32_t* red, size_t n, float fs) {
    PpgWindow w;
    analyze(ir, red, n, fs, w, gAcf);
    return decide(w, gAcf);
}

PpgResult PpgTracker::update(const uint32_t* ir, const uint32_t* red, size_t n, float fs) {
    PpgWindow w;
    float* slot = acf_[head_];
    PpgEstimator::analyze(ir, red, n, fs, w, slot);
    if (!w.contact || !w.hasAcf) {
        reset();  // sem pele (ou trecho curto): a média recomeça quando o sensor voltar a encostar
        return PpgEstimator::decide(w, slot);
    }
    top_[head_] = w.acfTop;
    ratio_[head_] = w.ratio;
    head_ = (head_ + 1) % kWindows;
    if (count_ < kWindows) count_++;

    // média dos trechos guardados nos atrasos que todos têm
    size_t top = w.acfTop;
    for (size_t k = 0; k < count_; ++k) top = std::min(top, top_[k]);
    for (size_t lag = 0; lag <= top; ++lag) {
        float s = 0.0f;
        for (size_t k = 0; k < count_; ++k) s += acf_[k][lag];
        avg_[lag] = s / static_cast<float>(count_);
    }
    w.acfTop = top;
    w.maxLag = std::min(w.maxLag, top > 0 ? top - 1 : 0);
    // a razão R da SpO2 também é a média: de um trecho só, com pulso fraco, ela variava demais
    float ratioSum = 0.0f;
    size_t ratioCount = 0;
    for (size_t k = 0; k < count_; ++k) {
        if (ratio_[k] <= 0.0f) continue;
        ratioSum += ratio_[k];
        ratioCount++;
    }
    w.ratio = ratioCount ? ratioSum / static_cast<float>(ratioCount) : 0.0f;
    PpgResult r = PpgEstimator::decide(w, avg_);
    // antes de juntar os kWindows trechos (~30 s), o ruído ainda vira batimento em ~1% das vezes
    if (count_ < kWindows) {
        r.hrValid = false;
        r.spo2Valid = false;
    }
    return r;
}

}  // namespace ew
