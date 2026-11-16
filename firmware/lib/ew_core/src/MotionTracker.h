#pragma once
// Acompanha há quanto tempo a pessoa está sem se mexer ("Sem se mexer 57 s" no painel).
// Movimento = variação de |a| (pico a pico) acima de 2 × limiar dentro de ~0,5 s.
// Também sabe se a tampa (o botão de toque) está virada para o chão, pela média da gravidade.
#include <cstddef>
#include <cstdint>

namespace ew {

class MotionTracker {
public:
    static constexpr size_t kWindow = 25;            ///< ~0,5 s a 50 Hz
    static constexpr uint32_t kStillAfterMs = 2000;  ///< considera "parado" após 2 s sem movimento

    void setThresholdG(float devG) { thresholdG_ = devG; }
    /// +1 se o eixo +Z do acelerômetro aponta para a tampa; -1 se o chip foi montado ao contrário.
    void setLidSign(float sign) { lidSign_ = sign < 0.0f ? -1.0f : 1.0f; }
    void update(uint32_t tMs, float ax, float ay, float az);

    /// Milissegundos desde o último movimento (0 se nunca recebeu amostras).
    uint32_t stillForMs(uint32_t now) const;
    bool isStill(uint32_t now) const { return initialized_ && stillForMs(now) >= kStillAfterMs; }
    uint32_t lastMovementMs() const { return lastMovement_; }
    /// Marca movimento agora (usado ao abrir a janela para medir a imobilidade a partir dali).
    void markMovement(uint32_t now) { lastMovement_ = now; }
    /// Tampa virada para o chão (até ~50° de inclinação): o que encosta no botão é o chão ou a
    /// mesa, não um dedo.
    bool lidDown() const { return lidDown_; }

private:
    float window_[kWindow]{};
    size_t count_ = 0;
    size_t head_ = 0;
    float thresholdG_ = 0.15f;
    uint32_t lastMovement_ = 0;
    bool initialized_ = false;
    static constexpr float kLidAlpha = 0.05f;  ///< média móvel da gravidade, ~0,4 s a 50 Hz
    static constexpr float kLidDownG = -0.6f;  ///< entra em "virada para baixo"
    static constexpr float kLidUpG = -0.45f;   ///< sai (histerese contra oscilação na borda)
    float lidSign_ = 1.0f;
    float lidG_ = 0.0f;
    bool lidDown_ = false;
};

}  // namespace ew
