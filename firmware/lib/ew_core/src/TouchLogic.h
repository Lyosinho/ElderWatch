#pragma once
// Interpretação do botão de toque (TTP223): filtra ruído e gera eventos de toque, de segurar
// (SOS, D08), de soltar (cancelamento dentro da janela) e de dois toques rápidos (abre a janela
// para trocar o Wi-Fi pelo app).
#include <cstddef>
#include <cstdint>

namespace ew {

struct TouchEvent {
    enum class Type : uint8_t { None, Press, Hold, Release, DoubleTap };
    Type type = Type::None;
    uint32_t t = 0;           ///< instante do evento
    uint32_t pressStart = 0;  ///< início do toque que gerou o evento
    uint32_t durationMs = 0;  ///< duração do toque (em Release e Hold)
};

class TouchLogic {
public:
    void setHoldMs(uint32_t ms) { holdMs_ = ms; }
    void setDebounceMs(uint32_t ms) { debounceMs_ = ms; }

    /// Amostra o nível do sensor (true = tocando).
    void update(uint32_t now, bool level);
    bool poll(TouchEvent& e);
    bool pressed() const { return stable_; }

    /// Dois toques: cada um de até tapMaxMs, o segundo começando até gapMaxMs depois do primeiro.
    void setDoubleTap(uint32_t tapMaxMs, uint32_t gapMaxMs) {
        tapMaxMs_ = tapMaxMs;
        gapMaxMs_ = gapMaxMs;
    }

private:
    void push(const TouchEvent& e);
    void registerTap(uint32_t now, uint32_t releasedAt, uint32_t durationMs);

    uint32_t holdMs_ = 1000;
    uint32_t debounceMs_ = 30;
    // folgados de propósito: o TTP223 fica sob a tampa e o plástico atrasa o toque e a soltura
    uint32_t tapMaxMs_ = 500;
    uint32_t gapMaxMs_ = 700;
    bool hasTap_ = false;
    uint32_t lastTapEnd_ = 0;
    bool raw_ = false;
    uint32_t rawSince_ = 0;
    bool stable_ = false;
    uint32_t pressStart_ = 0;
    bool holdFired_ = false;
    bool started_ = false;

    static constexpr size_t kQueue = 8;
    TouchEvent queue_[kQueue]{};
    size_t head_ = 0;
    size_t size_ = 0;
};

}  // namespace ew
