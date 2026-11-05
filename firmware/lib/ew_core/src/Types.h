#pragma once
// Tipos básicos compartilhados pela lógica pura do firmware.
#include <cstdint>

namespace ew {

/// Gatilho do alerta (protocolo: "fall" | "sos").
enum class Trigger : uint8_t { Fall, Sos };

inline const char* triggerName(Trigger t) { return t == Trigger::Fall ? "fall" : "sos"; }

/// Vetor de aceleração em g.
struct Vec3 {
    float x = 0.0f;
    float y = 0.0f;
    float z = 0.0f;
};

/// Medidas de uma queda detectada, enviadas no campo "fall" do evento (PROTOCOLO.md).
struct FallFeatures {
    float impactG = 0.0f;         ///< pico de aceleração no impacto
    uint32_t freeFallMs = 0;      ///< duração da fase de queda livre (0 = sem queda livre)
    float stillS = 0.0f;          ///< segundos de imobilidade observados
    float orientationDeg = 0.0f;  ///< mudança de orientação (gravidade antes × depois)
    float thresholdG = 0.0f;      ///< limite de impacto usado na decisão
};

/// Diferença de tempo segura contra o estouro de millis() (49,7 dias).
inline uint32_t elapsed(uint32_t now, uint32_t since) { return now - since; }

}  // namespace ew
