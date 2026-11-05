#pragma once
// Configuração da pulseira enviada pelo servidor (PROTOCOLO.md, seção 1, campo "cfg").
// Os padrões são os mesmos de DEFAULT_DEVICE_CONFIG em packages/shared/src/domain.ts e as
// faixas aceitas são as mesmas do deviceConfigSchema (Zod).
#include <cstdint>

namespace ew {

struct FallConfig {
    float freeFallG = 0.5f;          ///< |a| abaixo disto conta como queda livre (0,1–1)
    uint32_t freeFallMinMs = 60;     ///< duração mínima da queda livre (0–1000)
    float impactG = 2.5f;            ///< impacto mínimo depois da queda livre (1,2–16)
    uint32_t impactWindowMs = 1000;  ///< prazo entre o fim da queda livre e o impacto (100–3000)
    uint32_t settleMs = 1500;        ///< espera após o impacto antes de avaliar a imobilidade (0–5000)
    uint32_t stillCheckMs = 4000;    ///< duração da avaliação de imobilidade (500–30000)
    float stillMaxDevG = 0.15f;      ///< desvio máximo de |a| para considerar imóvel (0,01–1)
    float noFreeFallImpactG = 3.5f;  ///< impacto mínimo quando não houve queda livre (1,2–16)
    float minOrientationDeg = 0.0f;  ///< mudança mínima de orientação; 0 desliga (0–180)
};

struct DeviceConfig {
    uint32_t version = 1;
    uint32_t telemetryS = 60;        ///< 10–3600
    uint32_t readingEveryS = 600;    ///< 60–7200
    uint32_t readingWindowS = 30;    ///< 10–120
    uint32_t alertReadingS = 20;     ///< 5–120
    uint32_t cancelWindowS = 15;     ///< 5–60 (RF03, RN01)
    uint32_t sosHoldMs = 1000;       ///< 0–5000 (D08)
    uint32_t offlineVibrateMin = 10; ///< 0–120 (RF08)
    FallConfig fall;
};

/// Verdadeiro se todos os campos estão dentro das faixas do protocolo.
bool isValid(const DeviceConfig& c);

}  // namespace ew
