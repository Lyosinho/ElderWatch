#include "FallDetector.h"

#include <cmath>

namespace ew {

namespace {
constexpr float kGravityLo = 0.85f;           // faixa de |a| considerada "em repouso" para a gravidade
constexpr float kGravityHi = 1.15f;
constexpr float kGravityAlpha = 0.05f;        // ~0,4 s de constante de tempo a 50 Hz
constexpr uint32_t kSnapshotEveryMs = 100;
constexpr uint32_t kPreEventMs = 1000;        // referência de orientação ~1 s antes do evento
constexpr uint32_t kPeakTrackMs = 300;        // o pico do impacto pode vir logo depois do limiar
constexpr uint32_t kMaxFreeFallMs = 2000;     // queda livre mais longa que isso é encerrada
constexpr uint32_t kRefractoryMs = 2000;      // evita reavaliar o fim do mesmo evento
constexpr float kMaxOutlierFraction = 0.05f;  // até 5% de amostras fora do desvio (ruído, tremor)
constexpr size_t kMinStillSamples = 5;

inline float magnitude(float x, float y, float z) { return std::sqrt(x * x + y * y + z * z); }
}  // namespace

float angleBetweenDeg(const Vec3& a, const Vec3& b) {
    const float na = magnitude(a.x, a.y, a.z);
    const float nb = magnitude(b.x, b.y, b.z);
    if (na < 1e-6f || nb < 1e-6f) return 0.0f;
    float c = (a.x * b.x + a.y * b.y + a.z * b.z) / (na * nb);
    if (c > 1.0f) c = 1.0f;
    if (c < -1.0f) c = -1.0f;
    return std::acos(c) * 57.29578f;
}

FallDetector::FallDetector(const FallConfig& cfg) : cfg_(cfg) {}

void FallDetector::setConfig(const FallConfig& cfg) {
    cfg_ = cfg;
    reset();
}

void FallDetector::reset() {
    state_ = State::Monitor;
    lowActive_ = false;
    refractory_ = false;
    stillCount_ = 0;
    // a referência de gravidade e o histórico continuam válidos
}

void FallDetector::trackGravity(uint32_t t, const Vec3& a, float m) {
    if (state_ == State::Monitor && m > kGravityLo && m < kGravityHi) {
        if (!gravityValid_) {
            gravity_ = a;
            gravityValid_ = true;
        } else {
            gravity_.x += kGravityAlpha * (a.x - gravity_.x);
            gravity_.y += kGravityAlpha * (a.y - gravity_.y);
            gravity_.z += kGravityAlpha * (a.z - gravity_.z);
        }
    }
    if (gravityValid_ && (snapCount_ == 0 || elapsed(t, lastSnapshotT_) >= kSnapshotEveryMs)) {
        snapshots_[snapHead_] = Snapshot{t, gravity_};
        snapHead_ = (snapHead_ + 1) % kSnapshots;
        if (snapCount_ < kSnapshots) snapCount_++;
        lastSnapshotT_ = t;
    }
}

bool FallDetector::gravityBefore(uint32_t t, Vec3& out) const {
    if (snapCount_ == 0) return false;
    // percorre do mais novo para o mais antigo; usa o primeiro com pelo menos kPreEventMs de antecedência
    for (size_t i = 0; i < snapCount_; ++i) {
        const size_t idx = (snapHead_ + kSnapshots - 1 - i) % kSnapshots;
        const Snapshot& s = snapshots_[idx];
        const int32_t age = static_cast<int32_t>(t - s.t);
        if (age >= static_cast<int32_t>(kPreEventMs)) {
            out = s.g;
            return true;
        }
    }
    // histórico curto (logo após ligar): usa o mais antigo disponível
    out = snapshots_[(snapHead_ + kSnapshots - snapCount_) % kSnapshots].g;
    return true;
}

void FallDetector::beginImpact(uint32_t t, float m, uint32_t freeFallMs, float threshold, bool preValid,
                               const Vec3& pre) {
    state_ = State::Settle;
    impactT_ = t;
    peak_ = m;
    freeFallMs_ = freeFallMs;
    threshold_ = threshold;
    preValid_ = preValid;
    preGravity_ = pre;
    candidates_++;
}

void FallDetector::reject() {
    rejectedFeatures_ = FallFeatures{peak_, freeFallMs_, 0.0f, 0.0f, threshold_};
    rejected_++;
    state_ = State::Monitor;
    lowActive_ = false;
    stillCount_ = 0;
}

bool FallDetector::update(uint32_t t, float ax, float ay, float az) {
    // Carimbos fora de ordem (o lote do FIFO recebe o horário da leitura) não podem fazer elapsed()
    // estourar no início de uma fase; a diferença com sinal continua segura no estouro do millis().
    if (haveT_ && static_cast<int32_t>(t - lastT_) < 0) t = lastT_;
    lastT_ = t;
    haveT_ = true;
    const Vec3 a{ax, ay, az};
    const float m = magnitude(ax, ay, az);
    trackGravity(t, a, m);

    switch (state_) {
        case State::Monitor: {
            if (refractory_) {
                if (elapsed(t, refractoryStart_) < kRefractoryMs) return false;
                refractory_ = false;
            }
            if (m < cfg_.freeFallG) {
                if (!lowActive_) {
                    lowActive_ = true;
                    ffStart_ = t;
                }
                ffEnd_ = t;
                if (elapsed(t, ffStart_) >= cfg_.freeFallMinMs) {
                    Vec3 pre{};
                    preValid_ = gravityBefore(ffStart_, pre);
                    preGravity_ = pre;
                    state_ = State::FreeFall;
                }
            } else {
                lowActive_ = false;
                if (m >= cfg_.noFreeFallImpactG) {
                    Vec3 pre{};
                    const bool ok = gravityBefore(t, pre);
                    beginImpact(t, m, 0, cfg_.noFreeFallImpactG, ok, pre);
                }
            }
            break;
        }
        case State::FreeFall: {
            if (m < cfg_.freeFallG && elapsed(t, ffStart_) < kMaxFreeFallMs) {
                ffEnd_ = t;
                break;
            }
            // fim da queda livre: duração até a primeira amostra acima do limiar
            freeFallMs_ = elapsed(t, ffStart_);
            ffEnd_ = t;
            state_ = State::ImpactWait;
            peak_ = m;
            threshold_ = cfg_.impactG;
            if (m >= cfg_.impactG) beginImpact(t, m, freeFallMs_, cfg_.impactG, preValid_, preGravity_);
            break;
        }
        case State::ImpactWait: {
            if (m > peak_) peak_ = m;  // maior valor visto, registrado se o candidato for descartado
            if (m >= cfg_.impactG) {
                beginImpact(t, m, freeFallMs_, cfg_.impactG, preValid_, preGravity_);
            } else if (elapsed(t, ffEnd_) > cfg_.impactWindowMs) {
                reject();
            }
            break;
        }
        case State::Settle: {
            if (elapsed(t, impactT_) <= kPeakTrackMs && m > peak_) peak_ = m;
            if (elapsed(t, impactT_) >= cfg_.settleMs) {
                state_ = State::StillCheck;
                stillStartT_ = t;
                stillCount_ = 0;
                stillSum_ = Vec3{};
            }
            break;
        }
        case State::StillCheck: {
            if (stillCount_ < kMaxStillSamples) {
                stillMags_[stillCount_++] = m;
                stillSum_.x += ax;
                stillSum_.y += ay;
                stillSum_.z += az;
            }
            if (elapsed(t, stillStartT_) >= cfg_.stillCheckMs) return evaluateStillness(t);
            break;
        }
    }
    return false;
}

bool FallDetector::evaluateStillness(uint32_t t) {
    const size_t n = stillCount_;
    if (n < kMinStillSamples) {
        reject();
        return false;
    }
    double sum = 0.0;
    for (size_t i = 0; i < n; ++i) sum += stillMags_[i];
    const float mean = static_cast<float>(sum / static_cast<double>(n));
    size_t outliers = 0;
    for (size_t i = 0; i < n; ++i) {
        if (std::fabs(stillMags_[i] - mean) > cfg_.stillMaxDevG) outliers++;
    }
    const float stillS = static_cast<float>(elapsed(t, stillStartT_)) / 1000.0f;
    const Vec3 post{stillSum_.x / n, stillSum_.y / n, stillSum_.z / n};
    const float orientation = preValid_ ? angleBetweenDeg(preGravity_, post) : 0.0f;

    if (static_cast<float>(outliers) > kMaxOutlierFraction * static_cast<float>(n)) {
        reject();
        rejectedFeatures_.stillS = 0.0f;
        rejectedFeatures_.orientationDeg = orientation;
        return false;
    }
    // sem referência de orientação (recém-ligado) não bloqueia: a segurança vem antes
    if (cfg_.minOrientationDeg > 0.0f && preValid_ && orientation < cfg_.minOrientationDeg) {
        reject();
        rejectedFeatures_.stillS = stillS;
        rejectedFeatures_.orientationDeg = orientation;
        return false;
    }
    features_ = FallFeatures{peak_, freeFallMs_, stillS, orientation, threshold_};
    state_ = State::Monitor;
    lowActive_ = false;
    stillCount_ = 0;
    refractory_ = true;
    refractoryStart_ = t;
    return true;
}

}  // namespace ew
