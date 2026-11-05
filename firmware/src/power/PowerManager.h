#pragma once
// Gestão de energia (D07).
//  * Ambiente esp32c3: CPU a 80 MHz, Wi-Fi em modem sleep (WifiManager), sensores ligados só
//    quando preciso e sono profundo de proteção com a bateria crítica.
//  * Ambiente esp32c3-lowpower (CONFIG_PM_ENABLE): além disso, light sleep automático entre as
//    tarefas (frequência 80/40 MHz), GPIOs desligados no sono com exceções explícitas e
//    despertar por nível nos pinos do acelerômetro (INT1) e do botão de toque.
#include <Arduino.h>

namespace ew {

class PowerManager {
public:
    void begin();
    /// Light sleep automático ativo (esp_pm_configure aceito).
    bool autoLightSleep() const { return autoLightSleep_; }
    /// Habilita o despertar do light sleep por nível alto no pino (INT1 do ADXL345, TTP223).
    static void enableGpioWake(uint8_t pin);
    /// Acordou do sono de proteção (reset por deep sleep).
    static bool wokeFromDeepSleep();
    static const char* wakeCauseName();
    /// Sono profundo até o carregador ser ligado (se o pino CHRG estiver ligado), o botão ser
    /// tocado ou passarem 30 min. Não retorna.
    [[noreturn]] static void enterProtectiveSleep();

private:
    bool autoLightSleep_ = false;
};

}  // namespace ew
