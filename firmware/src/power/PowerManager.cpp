#include "PowerManager.h"

#include <driver/gpio.h>
#include <esp_pm.h>
#include <esp_sleep.h>
#include <esp_system.h>
#include <sdkconfig.h>

#include "../Log.h"
#include "PmLocks.h"
#include "config.h"

namespace ew {

void PowerManager::begin() {
    pm::init();
#if CONFIG_PM_ENABLE
    // Frequência máxima 80 MHz (a mesma do outro ambiente), mínima 40 MHz (cristal) quando
    // acordado sem travas, e light sleep automático quando nenhuma tarefa precisa da CPU.
    esp_pm_config_esp32c3_t cfg = {};
    cfg.max_freq_mhz = 80;
    cfg.min_freq_mhz = 40;
    cfg.light_sleep_enable = true;
    const esp_err_t err = esp_pm_configure(&cfg);
    autoLightSleep_ = err == ESP_OK;
    LOGI("energia", "light sleep automatico: %s (CPU 40-80 MHz)", autoLightSleep_ ? "ativo" : esp_err_to_name(err));

#if CONFIG_PM_SLP_DISABLE_GPIO
    // No sono todos os GPIOs ficam desligados (economia de ~0,2–0,3 mA). Exceções:
    //  * motor: entrada com pull-down — o transistor nunca conduz durante o sono;
    //  * LED (ativo em baixo): pull-up — apagado;
    //  * INT1 e botão: mantêm a configuração normal para poder acordar o chip.
    gpio_sleep_set_direction(static_cast<gpio_num_t>(PIN_MOTOR), GPIO_MODE_INPUT);
    gpio_sleep_set_pull_mode(static_cast<gpio_num_t>(PIN_MOTOR), GPIO_PULLDOWN_ONLY);
    gpio_sleep_set_direction(static_cast<gpio_num_t>(PIN_STATUS_LED), GPIO_MODE_INPUT);
    gpio_sleep_set_pull_mode(static_cast<gpio_num_t>(PIN_STATUS_LED), GPIO_PULLUP_ONLY);
    gpio_sleep_sel_dis(static_cast<gpio_num_t>(PIN_ACCEL_INT1));
    gpio_sleep_sel_dis(static_cast<gpio_num_t>(PIN_TOUCH));
#endif
#else
    setCpuFrequencyMhz(80);  // menor frequência compatível com o Wi-Fi
    autoLightSleep_ = false;
    LOGI("energia", "CPU a %u MHz; light sleep automatico indisponivel neste SDK (use o ambiente esp32c3-lowpower)",
         static_cast<unsigned>(getCpuFrequencyMhz()));
#endif
}

void PowerManager::enableGpioWake(uint8_t pin) {
#if CONFIG_PM_ENABLE
    // No ESP32-C3 o despertar do light sleep por GPIO é por nível. O mesmo nível alto é usado pela
    // interrupção do pino (ONHIGH), que se desarma ao disparar e é rearmada pela tarefa.
    gpio_wakeup_enable(static_cast<gpio_num_t>(pin), GPIO_INTR_HIGH_LEVEL);
    esp_sleep_enable_gpio_wakeup();
#else
    (void)pin;
#endif
}

bool PowerManager::wokeFromDeepSleep() { return esp_reset_reason() == ESP_RST_DEEPSLEEP; }

const char* PowerManager::wakeCauseName() {
    switch (esp_sleep_get_wakeup_cause()) {
        case ESP_SLEEP_WAKEUP_GPIO: return "toque ou carregador";
        case ESP_SLEEP_WAKEUP_TIMER: return "temporizador";
        default: return "outro";
    }
}

void PowerManager::enterProtectiveSleep() {
    LOGW("energia", "bateria critica: entrando em sono profundo de protecao");
    Serial.flush();
    esp_deep_sleep_enable_gpio_wakeup(1ULL << PIN_TOUCH, ESP_GPIO_WAKEUP_GPIO_HIGH);
#if HAS_CHARGE_PIN
    esp_deep_sleep_enable_gpio_wakeup(1ULL << PIN_CHARGE_STATUS, ESP_GPIO_WAKEUP_GPIO_LOW);
#endif
    esp_sleep_enable_timer_wakeup(30ULL * 60ULL * 1000000ULL);
    esp_deep_sleep_start();
}

}  // namespace ew
