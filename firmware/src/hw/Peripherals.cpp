#include "Peripherals.h"

#include "config.h"

namespace ew {

void Motor::begin() {
    ledcSetup(MOTOR_LEDC_CHANNEL, MOTOR_PWM_FREQ_HZ, MOTOR_PWM_BITS);
    ledcAttachPin(PIN_MOTOR, MOTOR_LEDC_CHANNEL);
    ledcWrite(MOTOR_LEDC_CHANNEL, 0);
}

void Motor::set(uint8_t duty) {
    if (duty == last_) return;
    last_ = duty;
    ledcWrite(MOTOR_LEDC_CHANNEL, duty);
}

void BatteryMonitor::begin() {
    analogSetPinAttenuation(PIN_BATTERY_ADC, ADC_11db);
#if HAS_CHARGE_PIN
    pinMode(PIN_CHARGE_STATUS, INPUT_PULLUP);
#endif
    sample();
}

void BatteryMonitor::sample() {
    uint32_t sum = 0;
    for (int i = 0; i < 16; ++i) sum += analogReadMilliVolts(PIN_BATTERY_ADC);
    const float mv = (static_cast<float>(sum) / 16.0f) * BATTERY_DIVIDER * BATTERY_CAL;
    lastRaw_ = static_cast<uint16_t>(mv + 0.5f);
#if HAS_CHARGE_PIN
    charging_ = digitalRead(PIN_CHARGE_STATUS) == LOW ? 1 : 0;
    gauge_.update(lastRaw_, true, charging_ == 1);
#else
    charging_ = -1;
    gauge_.update(lastRaw_, false, false);
#endif
}

void StatusLed::begin() {
    pinMode(PIN_STATUS_LED, OUTPUT);
    digitalWrite(PIN_STATUS_LED, HIGH);  // apagado
}

void StatusLed::update(uint32_t now) {
    bool on = false;
    switch (mode_) {
        case Mode::Off: on = false; break;
        case Mode::On: on = true; break;
        case Mode::SlowBlink: on = (now % 2000) < 100; break;
        case Mode::FastBlink: on = (now % 400) < 200; break;
    }
    if (on != lit_) {
        lit_ = on;
        digitalWrite(PIN_STATUS_LED, on ? LOW : HIGH);
    }
}

}  // namespace ew
