#pragma once
// Periféricos simples: motor de vibração, leitura da bateria e LED de status.
#include <Arduino.h>

#include "BatteryGauge.h"

namespace ew {

/// Motor de vibração 1027 acionado por transistor/MOSFET com diodo de roda livre (PWM).
class Motor {
public:
    void begin();
    void set(uint8_t duty);  ///< 0 desliga, 255 intensidade máxima
private:
    uint8_t last_ = 0;
};

/// Bateria pelo divisor no GPIO0 (ADC1) e, se ligado, pelo pino CHRG do TP4056.
class BatteryMonitor {
public:
    void begin();
    void sample();  ///< ~16 leituras do ADC com média; chamar a cada ~30 s
    bool valid() const { return gauge_.valid(); }
    uint8_t percent() const { return gauge_.percent(); }
    uint16_t mv() const { return gauge_.mv(); }
    /// -1 = desconhecido (pino não ligado), 0 = não, 1 = carregando
    int8_t charging() const { return charging_; }
    bool critical() const { return gauge_.critical(); }
    uint16_t lastRawMv() const { return lastRaw_; }

private:
    BatteryGauge gauge_;
    int8_t charging_ = -1;
    uint16_t lastRaw_ = 0;
};

/// LED azul da placa (ativo em nível baixo). Usado só em depuração para economizar bateria.
class StatusLed {
public:
    enum class Mode : uint8_t { Off, On, SlowBlink, FastBlink };
    void begin();
    void setMode(Mode m) { mode_ = m; }
    void update(uint32_t now);

private:
    Mode mode_ = Mode::Off;
    bool lit_ = false;
};

}  // namespace ew
