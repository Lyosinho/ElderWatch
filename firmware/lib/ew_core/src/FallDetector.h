#pragma once
// Detector de quedas sem giroscópio (RF01): queda livre → impacto → imobilidade.
//
// Lógica pura (sem Arduino), alimentada amostra a amostra pelo acelerômetro (ADXL345 a 50 Hz)
// e testada no computador (test/test_fall_detector). Todos os limiares vêm do servidor
// (cfg.fall) e podem ser calibrados sem regravar o firmware.
//
// Caminhos de detecção:
//  1. Com queda livre: |a| < freeFallG por ≥ freeFallMinMs; depois, até impactWindowMs após o
//     fim da queda livre, um impacto ≥ impactG.
//  2. Sem queda livre (desmaio, escorregão contra um móvel): impacto ≥ noFreeFallImpactG.
// Nos dois casos: espera settleMs (quiques do impacto) e exige imobilidade por stillCheckMs
// (no máximo 5% das amostras com |a| afastado da média mais que stillMaxDevG). Se
// minOrientationDeg > 0, exige também mudança de orientação (gravidade antes × depois).
#include <cstddef>
#include <cstdint>

#include "DeviceConfig.h"
#include "Types.h"

namespace ew {

class FallDetector {
public:
    enum class State : uint8_t { Monitor, FreeFall, ImpactWait, Settle, StillCheck };

    /// 30 s a 50 Hz com folga (stillCheckMs máximo do protocolo).
    static constexpr size_t kMaxStillSamples = 1600;

    explicit FallDetector(const FallConfig& cfg = FallConfig());

    /// Troca os limiares e reinicia a análise em andamento.
    void setConfig(const FallConfig& cfg);
    const FallConfig& config() const { return cfg_; }

    /// Processa uma amostra (aceleração em g, instante em ms). Retorna true quando a queda é
    /// confirmada nesta amostra; as medidas ficam em lastFeatures().
    /// O tempo é tratado como monotônico: uma amostra com instante anterior ao da anterior (lotes do
    /// FIFO carimbados no momento da leitura) conta como simultânea, nunca como ~49 dias depois.
    bool update(uint32_t tMs, float ax, float ay, float az);

    const FallFeatures& lastFeatures() const { return features_; }
    /// Medidas do último candidato descartado (útil para calibração pelo log serial).
    const FallFeatures& lastRejected() const { return rejectedFeatures_; }
    State state() const { return state_; }
    uint32_t candidates() const { return candidates_; }
    uint32_t rejected() const { return rejected_; }
    void reset();

private:
    struct Snapshot {
        uint32_t t;
        Vec3 g;
    };
    static constexpr size_t kSnapshots = 16;

    void trackGravity(uint32_t t, const Vec3& a, float m);
    bool gravityBefore(uint32_t t, Vec3& out) const;
    void beginImpact(uint32_t t, float m, uint32_t freeFallMs, float threshold, bool preValid, const Vec3& pre);
    bool evaluateStillness(uint32_t t);
    void reject();

    FallConfig cfg_;
    State state_ = State::Monitor;

    Vec3 gravity_{};
    bool gravityValid_ = false;
    Snapshot snapshots_[kSnapshots]{};
    size_t snapCount_ = 0;
    size_t snapHead_ = 0;
    uint32_t lastSnapshotT_ = 0;

    bool lowActive_ = false;
    uint32_t ffStart_ = 0;
    uint32_t ffEnd_ = 0;
    uint32_t freeFallMs_ = 0;

    uint32_t impactT_ = 0;
    float peak_ = 0.0f;
    float threshold_ = 0.0f;
    bool preValid_ = false;
    Vec3 preGravity_{};

    uint32_t stillStartT_ = 0;
    size_t stillCount_ = 0;
    float stillMags_[kMaxStillSamples]{};
    Vec3 stillSum_{};

    bool refractory_ = false;
    uint32_t refractoryStart_ = 0;

    uint32_t lastT_ = 0;
    bool haveT_ = false;

    FallFeatures features_{};
    FallFeatures rejectedFeatures_{};
    uint32_t candidates_ = 0;
    uint32_t rejected_ = 0;
};

/// Ângulo em graus entre dois vetores (0 se algum for nulo).
float angleBetweenDeg(const Vec3& a, const Vec3& b);

}  // namespace ew
