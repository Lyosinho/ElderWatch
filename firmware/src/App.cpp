#include "App.h"

#include <LittleFS.h>
#include <Wire.h>
#include <driver/gpio.h>
#include <esp_ota_ops.h>
#include <esp_random.h>
#include <esp_task_wdt.h>

#include <algorithm>
#include <cstring>

#include "Log.h"
#include "PpgEstimator.h"
#include "LedGain.h"
#include "Util.h"
#include "config.h"
#include "hw/I2cBus.h"

namespace ew {

App* App::instance_ = nullptr;

namespace {
constexpr uint32_t kTelemetryRetryMs = 10000;
constexpr uint32_t kBackoffSteps[] = {1000, 2000, 4000, 8000, 15000, 30000};
constexpr float kMotionThresholdG = 0.1f;  // movimento = variação pico a pico > 0,2 g em 0,5 s
constexpr uint32_t kMotorSettleMs = 300;   // o motor ainda sacode o acelerômetro logo depois de parar

#ifndef EW_PPG_CONTINUA
#define EW_PPG_CONTINUA 0
#endif
// Pulseira de demonstração (ambiente esp32c3): o sensor de pulso não desliga, cada trecho de 10 s vira
// uma leitura e a telemetria sai a cada 10 s, para o painel mostrar o pulso quase ao vivo.
constexpr bool kPpgContinua = EW_PPG_CONTINUA;
constexpr uint32_t kTelemetriaContinuaS = 5;  // pulseira de demonstração: o painel recebe cada leitura
constexpr uint32_t kRawEveryMs = 180000;  // trecho bruto do sensor óptico para calibração (bancada)
constexpr uint32_t kPpgHopMs = 5000;  // um trecho de 10 s a cada 5 s: leitura nova a cada 5 s

int16_t toMg(float g) { return static_cast<int16_t>(std::lround(std::max(-16.0f, std::min(16.0f, g)) * 1000.0f)); }

template <typename T>
void appendSamples(std::string& out, const T* v, size_t n) {
    char num[14];
    for (size_t i = 0; i < n; ++i) {
        const int len = std::snprintf(num, sizeof num, i ? ",%ld" : "%ld", static_cast<long>(v[i]));
        if (len > 0) out.append(num, static_cast<size_t>(len));
    }
}

const char* resetReasonName(esp_reset_reason_t r) {
    switch (r) {
        case ESP_RST_POWERON: return "poweron";
        case ESP_RST_SW: return "software";
        case ESP_RST_PANIC: return "panic";
        case ESP_RST_INT_WDT:
        case ESP_RST_TASK_WDT:
        case ESP_RST_WDT: return "watchdog";
        case ESP_RST_BROWNOUT: return "brownout";
        case ESP_RST_DEEPSLEEP: return "deepsleep";
        default: return "other";
    }
}

const char* partitionName() {
    const esp_partition_t* p = esp_ota_get_running_partition();
    if (!p) return "";
    if (p->subtype == ESP_PARTITION_SUBTYPE_APP_OTA_0) return "ota_0";
    if (p->subtype == ESP_PARTITION_SUBTYPE_APP_OTA_1) return "ota_1";
    if (p->subtype == ESP_PARTITION_SUBTYPE_APP_FACTORY) return "factory";
    return p->label;
}

class Lock {
public:
    explicit Lock(SemaphoreHandle_t m) : m_(m) { xSemaphoreTake(m_, portMAX_DELAY); }
    ~Lock() { xSemaphoreGive(m_); }

private:
    SemaphoreHandle_t m_;
};

/// Terminou a espera iniciada em `since`? (0 = sem espera). Usa diferença sem sinal: seguro
/// contra o estouro do millis() mesmo com o aparelho ligado por meses.
inline bool waited(uint32_t now, uint32_t since, uint32_t waitMs) { return waitMs == 0 || now - since >= waitMs; }

int medianOf(int* v, int n) {
    std::sort(v, v + n);
    return n % 2 ? v[n / 2] : (v[n / 2 - 1] + v[n / 2]) / 2;
}
}  // namespace

// =============================================================================================
// Inicialização
// =============================================================================================

void App::setup() {
    instance_ = this;
    // watchdog de tarefas: 60 s (cobre a pior requisição HTTPS bloqueante; ver config.h)
    esp_task_wdt_init(WATCHDOG_TIMEOUT_S, true);
    Serial.begin(115200);
    log::begin();
    delay(200);  // dá tempo de o monitor serial abrir
    LOGI("app", "ElderWatch %s | particao %s | reset %s", FW_VERSION, partitionName(),
         resetReasonName(esp_reset_reason()));

    loopTask_ = xTaskGetCurrentTaskHandle();  // setup() roda na tarefa do laço principal
    power_.begin();
    i2cBusInit();
    queueMutex_ = xSemaphoreCreateMutex();
    cfgMutex_ = xSemaphoreCreateMutex();
    readingsMutex_ = xSemaphoreCreateMutex();
    accelMutex_ = xSemaphoreCreateMutex();
    fallQueue_ = xQueueCreate(4, sizeof(FallFeatures));
    netQueue_ = xQueueCreate(16, sizeof(NetMsg));

    store_.begin();
    LOGI("app", "inicializacao numero %lu", static_cast<unsigned long>(store_.bootCount()));
    mannequinMode_ = store_.mannequinMode();
    if (mannequinMode_) {
        LOGW("queda", "MODO MANEQUIM LIGADO: quedas sem contato com a pele NAO sao descartadas "
                      "(desligue com \"manequim off\" depois dos testes)");
    }
    if (!store_.loadDeviceConfig(cfg_)) cfg_ = DeviceConfig{};
    alerts_.setCancelWindowS(cfg_.cancelWindowS);
    touch_.setHoldMs(cfg_.sosHoldMs);
    detector_.setConfig(cfg_.fall);
    motion_.setThresholdG(kMotionThresholdG);
    motion_.setLidSign(ACCEL_LID_SIGN);

    led_.begin();
    motor_.begin();
    pinMode(PIN_TOUCH, INPUT_PULLDOWN);
    battery_.begin();
    batteryPct_ = battery_.percent();
    batteryMv_ = battery_.mv();
    charging_ = battery_.charging();
    batteryValid_ = battery_.valid();
    lastBatteryRead_ = millis();

    // acordou do sono de proteção e a bateria continua crítica: volta a dormir sem ligar o Wi-Fi
    if (PowerManager::wokeFromDeepSleep() && battery_.valid() && battery_.mv() <= BatteryGauge::kCriticalMv &&
        battery_.charging() != 1) {
        LOGW("energia", "acordou (%s) com a bateria ainda critica (%u mV)", PowerManager::wakeCauseName(),
             battery_.mv());
        for (int i = 0; i < 2; ++i) {
            motor_.set(255);
            delay(80);
            motor_.set(0);
            delay(120);
        }
        PowerManager::enterProtectiveSleep();
    }

    queueStorage_.begin();
    {
        Lock l(queueMutex_);
        queue_.begin(&queueStorage_, QUEUE_MAX_ENTRIES);
    }
    LOGI("fila", "%u eventos aguardando envio", static_cast<unsigned>(queue_.size()));

    Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL, I2C_FREQ_HZ);
    accelOk_ = accel_.begin(Wire, ADXL345_ADDR) && accel_.configure(true);
    ppgOk_ = ppg_.begin(Wire);

    enqueueBoot();
    ota_.begin(&store_, [this](const String& job, const char* status, const String& version, const char* error) {
        reportOta(job, status, version, error);
    });

    xTaskCreate(&App::sensorTaskEntry, "sensores", 4096, this, 5, &sensorTask_);
    pinMode(PIN_ACCEL_INT1, INPUT);
#if EW_LOW_POWER
    // No light sleep só o nível de um GPIO acorda o chip; a interrupção usa o mesmo nível alto,
    // se desarma ao disparar e é rearmada pela tarefa depois de atender (sem tempestade de IRQs).
    attachInterrupt(digitalPinToInterrupt(PIN_ACCEL_INT1), &App::onAccelInterrupt, ONHIGH);
    PowerManager::enableGpioWake(PIN_ACCEL_INT1);
    touchIrqArmed_ = true;
    attachInterrupt(digitalPinToInterrupt(PIN_TOUCH), &App::onTouchInterrupt, ONHIGH);
    PowerManager::enableGpioWake(PIN_TOUCH);
#else
    attachInterrupt(digitalPinToInterrupt(PIN_ACCEL_INT1), &App::onAccelInterrupt, RISING);
#endif
    xTaskCreate(&App::ppgTaskEntry, "batimentos", 4096, this, 3, &ppgTask_);

    const Provisioning p = store_.provisioning();
    provisioned_ = p.complete();
    api_.configure(p.apiUrl, p.token);
    serialFromToken(p.token.c_str(), serial_, sizeof(serial_));
    String host = String("elderwatch-") + serial_;
    host.toLowerCase();
    wifi_.begin(p.networks, host);
    time_.begin();
    xTaskCreate(&App::netTaskEntry, "rede", 8192, this, 2, &netTask_);

    esp_task_wdt_add(nullptr);  // o laço principal também é vigiado

    lastServerOkMs_ = millis();
    if (!provisioned_) {
        LOGW("app", "pulseira sem configuracao de rede: digite \"help\" no console serial (115200)");
    } else {
        LOGI("app", "servidor %s | %u rede(s), primeira \"%s\" | serial %s", p.apiUrl.c_str(),
             static_cast<unsigned>(p.networks.size()), p.networks.at(0).ssid.c_str(), serial_);
    }
}

// =============================================================================================
// Laço principal
// =============================================================================================

void App::loop() {
    const uint32_t now = millis();
    esp_task_wdt_reset();

    wifi_.loop(now);
    String joined;
    if (wifi_.takeNewConnection(joined)) store_.promoteNetwork(joined);
    handleTouch(now);
    handleFalls(now);
    handleNetMessages();
    alerts_.tick(now);
    handleAlertActions(now);
    alertFlow_ = alerts_.flowActive();
    if (alerts_.state() != AlertStateMachine::State::Idle) lastAlertBusyMs_ = now;
    if (provisioning_) handleProvisioning(now);
    const auto motorLevel = haptics_.update(now);
    if (haptics_.busy()) lastMotorBusyMs_ = now;
    // a vibração do próprio motor não é movimento da pessoa: a tarefa de sensores descarta o lote
    if (haptics_.busy() || now - lastMotorBusyMs_ < kMotorSettleMs) motorShook_ = true;
    motor_.set(motorLevel);

    if (now - lastBatteryRead_ >= BATTERY_READ_EVERY_MS) {
        lastBatteryRead_ = now;
        pm::Guard adc(pm::Lock::Battery);
        battery_.sample();
        batteryPct_ = battery_.percent();
        batteryMv_ = battery_.mv();
        charging_ = battery_.charging();
        batteryValid_ = battery_.valid();
    }
    handleOfflineSignal(now);
    handleCriticalBattery(now);
    if (ota_.loop(now, wifi_.connected(), accelOk_, ppgOk_)) haptics_.play(Haptic::OtaDone, now);

    if (alerts_.state() == AlertStateMachine::State::Window) {
        led_.setMode(StatusLed::Mode::FastBlink);
    } else if (!provisioned_) {
        led_.setMode(StatusLed::Mode::SlowBlink);
    } else {
        led_.setMode(StatusLed::Mode::Off);
    }
    led_.update(now);
#if EW_LOW_POWER
    // Sem light sleep enquanto algo depende do laço a cada 20 ms: janela de 15 s, botão
    // pressionado, vibração (o PWM do motor para no sono) ou console USB (o USB desconecta no sono).
    const bool ui = alerts_.state() == AlertStateMachine::State::Window || touch_.pressed() ||
                    digitalRead(PIN_TOUCH) == HIGH || protectiveSleepPending_;
    const bool usb = HWCDC::isPlugged() || now < USB_CONSOLE_GRACE_MS;
    pm::set(pm::Lock::Ui, ui);
    pm::set(pm::Lock::Haptic, haptics_.busy());
    pm::set(pm::Lock::Usb, usb);
    // ocioso: espera até 200 ms; toque (interrupção), queda e mensagens da rede acordam antes
    const bool busy = ui || haptics_.busy() || usb;
    ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(busy ? LOOP_PERIOD_MS : LOOP_IDLE_MS));
#else
    vTaskDelay(pdMS_TO_TICKS(LOOP_PERIOD_MS));
#endif
}

void App::handleTouch(uint32_t now) {
    const bool level = digitalRead(PIN_TOUCH) == HIGH;
    // Com a tampa virada para o chão, o que encosta no botão é o chão, não um dedo: não abre SOS nem
    // cancela a janela (quem cai com o pulso no chão não pode cancelar o próprio alerta).
    touch_.update(now, level && !lidDown_);
#if EW_LOW_POWER
    if (!level && !touchIrqArmed_) {  // soltou: rearma a interrupção de nível
        touchIrqArmed_ = true;
        gpio_intr_enable(static_cast<gpio_num_t>(PIN_TOUCH));
    }
#endif
    TouchEvent e;
    while (touch_.poll(e)) {
        if (e.type == TouchEvent::Type::Press) {
            // dentro da janela, o toque cancela assim que é confirmado (não espera o dedo sair)
            alerts_.onTouchPress(now, e.pressStart);
        } else if (e.type == TouchEvent::Type::Hold) {
            LOGI("botao", "toque segurado por %lu ms", static_cast<unsigned long>(e.durationMs));
            alerts_.onSosHold(now);
        } else if (e.type == TouchEvent::Type::Release) {
            alerts_.onTouchRelease(now, e.pressStart);
        } else if (e.type == TouchEvent::Type::DoubleTap) {
            startProvisioning(now);
        }
    }
}

// Dois toques: abre a janela para o app trocar o Wi-Fi. Não abre com alerta em andamento nem
// logo depois de um (os toques que cancelaram a janela de 15 s não podem virar dois toques).
void App::startProvisioning(uint32_t now) {
    if (provisioning_) return;
    if (alerts_.state() != AlertStateMachine::State::Idle || now - lastAlertBusyMs_ < PROV_AFTER_ALERT_MS) {
        LOGI("prov", "dois toques ignorados: alerta em andamento");
        return;
    }
    // primeiro a tarefa de rede fecha a conexão TLS; a janela só abre depois (memória)
    provisioning_ = true;
    provStartPending_ = true;
    provRequestedAt_ = now;
    provSaved_ = false;
    wifi_.pause(true);
    haptics_.play(Haptic::ProvOpen, now);
    notifyNet();
}

void App::handleProvisioning(uint32_t now) {
    if (provStartPending_) {
        if (!netParked_ && now - provRequestedAt_ < PROV_NET_PARK_MS) return;
        provStartPending_ = false;
        if (!prov_.start(serial_, serial_, now, PROV_WINDOW_MS, PROV_EXTEND_MS)) {
            haptics_.play(Haptic::ProvFail, now);
            provRestartAt_ = now + PROV_RESTART_DELAY_MS;
            return;
        }
        LOGI("prov", "rede \"%s\" aberta por %lu s para o app trocar o Wi-Fi", serial_,
             static_cast<unsigned long>(PROV_WINDOW_MS / 1000));
        return;
    }
    if (provRestartAt_) {
        // reinicia para devolver o rádio e a memória ao normal, mas nunca no meio de um alerta
        if (static_cast<int32_t>(now - provRestartAt_) < 0 || alerts_.state() != AlertStateMachine::State::Idle ||
            haptics_.busy()) {
            return;
        }
        LOGI("prov", "reiniciando para voltar ao normal");
        Serial.flush();
        ESP.restart();
    }
    String ssid;
    String pass;
    switch (prov_.poll(now, ssid, pass)) {
        case WifiProvisioning::Result::PhoneJoined:
            LOGI("prov", "um celular entrou na rede da pulseira (a janela fica aberta pelo menos mais %lu s)",
                 static_cast<unsigned long>(PROV_EXTEND_MS / 1000));
            break;
        case WifiProvisioning::Result::PhoneLeft:
            LOGI("prov", "o celular saiu da rede da pulseira");
            break;
        case WifiProvisioning::Result::Connected:
            store_.addNetwork(ssid, pass);
            provisioned_ = store_.provisioning().complete();
            provSaved_ = true;
            haptics_.play(Haptic::ProvDone, now);
            LOGI("prov", "rede \"%s\" salva pelo app", ssid.c_str());
            break;
        case WifiProvisioning::Result::WrongPassword:
            haptics_.play(Haptic::ProvFail, now);
            LOGW("prov", "senha errada; o app pode tentar de novo");
            break;
        case WifiProvisioning::Result::NotFound:
            haptics_.play(Haptic::ProvFail, now);
            LOGW("prov", "rede fora do alcance; o app pode tentar de novo");
            break;
        case WifiProvisioning::Result::Closed:
            if (!provSaved_) haptics_.play(Haptic::ProvFail, now);
            LOGI("prov", "janela de troca de Wi-Fi fechada%s", provSaved_ ? "" : " sem trocar a rede");
            provRestartAt_ = now + PROV_RESTART_DELAY_MS;
            break;
        case WifiProvisioning::Result::None:
            break;
    }
}

void App::handleFalls(uint32_t now) {
    FallFeatures f;
    while (xQueueReceive(fallQueue_, &f, 0) == pdTRUE) {
        const bool simulated = simulatedFall_.exchange(false);
        if (onWrist_ == 0 && !simulated && !mannequinMode_) {
            // pulseira em cima da mesa ou no carregador: um tombo dela não é queda da pessoa
            LOGW("queda", "padrao de queda com a pulseira fora do pulso: ignorado (testes com manequim: \"manequim on\")");
            continue;
        }
        LOGW("queda", "%sQUEDA detectada: impacto %.2f g, queda livre %lu ms, orientacao %.0f graus",
             simulated ? "[SIMULADA] " : "", f.impactG, static_cast<unsigned long>(f.freeFallMs), f.orientationDeg);
        alerts_.onFall(now, f);
    }
}

void App::handleNetMessages() {
    NetMsg m;
    while (xQueueReceive(netQueue_, &m, 0) == pdTRUE) {
        switch (m.type) {
            case NetMsg::Type::AlertAcked:
                if (alerts_.onAlertAck(m.id)) LOGI("alerta", "alerta registrado no servidor");
                break;
            case NetMsg::Type::AlertRejected:
                if (alerts_.onAlertRejected(m.id)) LOGE("alerta", "alerta NAO foi registrado pelo servidor; pronto para novos alertas");
                break;
            case NetMsg::Type::FollowUp:
                alerts_.onFollowUp(m.flag);
                break;
            case NetMsg::Type::SendFailed:
                alerts_.onSendFailed();
                break;
            case NetMsg::Type::ConfigChanged: {
                const DeviceConfig c = configCopy();
                alerts_.setCancelWindowS(c.cancelWindowS);
                touch_.setHoldMs(c.sosHoldMs);
                break;
            }
        }
    }
}

void App::handleAlertActions(uint32_t now) {
    AlertAction a;
    while (alerts_.poll(a)) {
        switch (a.type) {
            case AlertAction::Type::Vibrate:
                haptics_.play(a.haptic, now);
                break;
            case AlertAction::Type::SendAlert:
                LOGW("alerta", "janela expirou sem cancelamento: enviando alerta (%s)", triggerName(a.record.trigger));
                enqueueAlert(a.record);
                break;
            case AlertAction::Type::SendCancelled:
                LOGI("alerta", "cancelado pelo idoso em %lu ms", static_cast<unsigned long>(a.record.endedMs - a.record.triggeredMs));
                enqueueCancelled(a.record);
                break;
            case AlertAction::Type::AlertSensingOn:
                alertSensing_ = true;
                break;
            case AlertAction::Type::AlertSensingOff:
                alertSensing_ = false;
                break;
        }
    }
}

void App::handleOfflineSignal(uint32_t now) {
    // RF08: avisa o idoso, por vibração, que a pulseira não está conseguindo falar com o servidor
    if (!provisioned_ || charging_ == 1) {
        offlineSignaled_ = false;
        return;
    }
    if (now - lastServerOkMs_ < OFFLINE_SIGNAL_AFTER_MS) {
        if (offlineSignaled_) LOGI("rede", "conexao com o servidor restabelecida");
        offlineSignaled_ = false;
        return;
    }
    const uint32_t every = configCopy().offlineVibrateMin * 60000UL;
    if (!offlineSignaled_) {
        offlineSignaled_ = true;
        lastOfflineVibration_ = now;
        LOGW("rede", "sem conexao com o servidor ha mais de 2 min");
        haptics_.play(Haptic::Offline, now);
    } else if (every > 0 && now - lastOfflineVibration_ >= every) {
        lastOfflineVibration_ = now;
        haptics_.play(Haptic::Offline, now);
    }
}

void App::handleCriticalBattery(uint32_t now) {
    if (!battery_.critical() || alerts_.flowActive() || ota_.busy()) {
        protectiveSleepPending_ = false;
        return;
    }
    if (!protectiveSleepPending_) {
        protectiveSleepPending_ = true;
        protectiveSleepRequestedAt_ = now;
        telemetryOkAtRequest_ = telemetryOkCount_;
        forceTelemetry_ = true;  // avisa o servidor da bateria antes de dormir
        notifyNet();
        haptics_.play(Haptic::LowBattery, now);
        LOGW("energia", "bateria critica (%u mV): avisando o servidor antes do sono de protecao", battery_.mv());
        return;
    }
    const bool reported = telemetryOkCount_ != telemetryOkAtRequest_;
    if ((reported || now - protectiveSleepRequestedAt_ > 30000) && !haptics_.busy()) {
        motor_.set(0);
        PowerManager::enterProtectiveSleep();
    }
}

// =============================================================================================
// Eventos
// =============================================================================================

void App::newEventId(char out[33], void*) {
    uint8_t b[16];
    esp_fill_random(b, sizeof(b));
    formatEventId(b, out);
}

void App::notifyNet() {
    if (netTask_) xTaskNotifyGive(netTask_);
}

bool App::enqueueEvent(EventPriority prio, const std::string& json,
                       const std::vector<std::pair<const char*, uint32_t>>& uptimeFields) {
    const std::string stored =
        uptimeFields.empty() ? json : proto::withRelativeTimes(json, store_.bootCount(), uptimeFields);
    bool ok;
    {
        Lock l(queueMutex_);
        ok = queue_.push(prio, stored);
    }
    if (!ok) LOGE("fila", "evento descartado (fila cheia ou falha de gravacao)");
    if (prio == EventPriority::High) urgentEvent_ = true;
    notifyNet();
    return ok;
}

void App::enqueueAlert(const AlertRecord& r) {
    proto::AlertEventData d;
    d.id = r.eventId;
    d.trigger = r.trigger;
    d.fw = FW_VERSION;
    d.battery = batteryValid_ ? static_cast<int16_t>(batteryPct_) : -1;
    d.hr = lastHr_;
    d.spo2 = lastSpo2_;
    d.hasFall = r.hasFall;
    d.fall = r.fall;
    if (r.hasFall && motionKnown_) {
        // imobilidade até o envio (o detector só observou a janela de avaliação)
        d.fall.stillS = static_cast<float>(millis() - lastMovementMs_) / 1000.0f;
    }
    const int64_t trig = time_.epochAtUptime(r.triggeredMs);
    const int64_t end = time_.epochAtUptime(r.endedMs);
    d.triggeredAt = trig;
    d.windowEndedAt = end;
    const std::string json = proto::buildAlertEvent(d);
    const bool queued = trig > 0 ? enqueueEvent(EventPriority::High, json, {})
                                 : enqueueEvent(EventPriority::High, json,
                                                {{"triggeredAt", r.triggeredMs}, {"windowEndedAt", r.endedMs}});
    // sem lugar na fila o alerta nunca seria confirmado: não deixa a máquina presa aguardando
    if (!queued) alerts_.onAlertRejected(r.eventId);
}

void App::enqueueCancelled(const AlertRecord& r) {
    proto::CancelEventData d;
    d.id = r.eventId;
    d.trigger = r.trigger;
    d.fw = FW_VERSION;
    d.hasFall = r.hasFall;
    d.fall = r.fall;
    const int64_t trig = time_.epochAtUptime(r.triggeredMs);
    const int64_t end = time_.epochAtUptime(r.endedMs);
    d.triggeredAt = trig;
    d.cancelledAt = end;
    const std::string json = proto::buildAlertCancelledEvent(d);
    if (trig > 0) {
        enqueueEvent(EventPriority::Medium, json, {});
    } else {
        enqueueEvent(EventPriority::Medium, json, {{"triggeredAt", r.triggeredMs}, {"cancelledAt", r.endedMs}});
    }
}

void App::enqueueBoot() {
    char id[33];
    newEventId(id, this);
    const int64_t at = time_.nowMs();
    const std::string json = proto::buildBootEvent(id, at, FW_VERSION, resetReasonName(esp_reset_reason()), partitionName());
    if (at > 0) {
        enqueueEvent(EventPriority::Low, json, {});
    } else {
        enqueueEvent(EventPriority::Low, json, {{"at", millis()}});
    }
}

void App::reportOta(const String& jobId, const char* status, const String& version, const char* error) {
    if (!jobId.length()) return;
    char id[33];
    newEventId(id, this);
    const int64_t at = time_.nowMs();
    const std::string json = proto::buildOtaEvent(id, at, jobId.c_str(), status, version.c_str(), error);
    LOGI("ota", "status %s%s%s (job %s)", status, error ? ": " : "", error ? error : "", jobId.c_str());
    if (at > 0) {
        enqueueEvent(EventPriority::Low, json, {});
    } else {
        enqueueEvent(EventPriority::Low, json, {{"at", millis()}});
    }
}

DeviceConfig App::configCopy() {
    Lock l(cfgMutex_);
    return cfg_;
}

void App::postNet(const NetMsg& m) {
    xQueueSend(netQueue_, &m, 0);
    if (loopTask_) xTaskNotifyGive(loopTask_);
}

void App::pushReading(const PendingReading& r) {
    if (r.hr > 0) lastHr_ = r.hr;
    if (r.spo2 > 0) lastSpo2_ = r.spo2;
    Lock l(readingsMutex_);
    if (readingCount_ == kMaxReadings) {  // sem rede por muito tempo: mantém as mais recentes
        std::memmove(readings_, readings_ + 1, sizeof(PendingReading) * (kMaxReadings - 1));
        readingCount_--;
    }
    readings_[readingCount_++] = r;
}

// =============================================================================================
// Tarefa de sensores: acelerômetro → detector de quedas e imobilidade
// =============================================================================================

void App::sensorTaskEntry(void* arg) { static_cast<App*>(arg)->sensorTask(); }

void IRAM_ATTR App::onAccelInterrupt() {
#if EW_LOW_POWER
    gpio_intr_disable(static_cast<gpio_num_t>(PIN_ACCEL_INT1));  // nível: rearmada após ler o FIFO
#endif
    BaseType_t woken = pdFALSE;
    if (instance_ && instance_->sensorTask_) vTaskNotifyGiveFromISR(instance_->sensorTask_, &woken);
    if (woken == pdTRUE) portYIELD_FROM_ISR();
}

void IRAM_ATTR App::onTouchInterrupt() {
    gpio_intr_disable(static_cast<gpio_num_t>(PIN_TOUCH));  // nível: rearmada quando o dedo sair
    BaseType_t woken = pdFALSE;
    if (instance_) {
        instance_->touchIrqArmed_ = false;
        if (instance_->loopTask_) vTaskNotifyGiveFromISR(instance_->loopTask_, &woken);
    }
    if (woken == pdTRUE) portYIELD_FROM_ISR();
}

void App::sensorTask() {
    esp_task_wdt_add(nullptr);
    static float xyz[32 * 3];
    uint32_t generation = cfgGeneration_;
    uint32_t lastReinit = 0;
    uint32_t lastRejected = 0;
    for (;;) {
        ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(400));
        esp_task_wdt_reset();
        if (generation != cfgGeneration_) {
            generation = cfgGeneration_;
            detector_.setConfig(configCopy().fall);
        }
        const uint32_t now = millis();
        if (!accelOk_) {
            if (now - lastReinit > 5000) {
                lastReinit = now;
                accelOk_ = accel_.configure(true);
            }
            continue;
        }
        const int n = accel_.readFifo(xyz, 32);
        if (n < 0) {
            accelOk_ = false;
            LOGE("accel", "erro de leitura do ADXL345; tentando reconfigurar");
            continue;
        }
        const bool motorShook = motorShook_.exchange(false);
        for (int i = 0; i < n; ++i) {
            const uint32_t t = now - static_cast<uint32_t>(n - 1 - i) * Adxl345::kSamplePeriodMs;
            const float x = xyz[3 * i], y = xyz[3 * i + 1], z = xyz[3 * i + 2];
            if (!motorShook) motion_.update(t, x, y, z);
            if (kPpgContinua) {
                Lock la(accelMutex_);
                accelRing_[accelHead_] = AccelSample{t, toMg(x), toMg(y), toMg(z)};
                accelHead_ = (accelHead_ + 1) % kAccelRing;
                if (accelCount_ < kAccelRing) accelCount_++;
            }
            if (detector_.update(t, x, y, z)) {
                const FallFeatures f = detector_.lastFeatures();
                xQueueSend(fallQueue_, &f, 0);
                if (loopTask_) xTaskNotifyGive(loopTask_);  // abre a janela sem esperar o laço ocioso
            }
        }
#if EW_LOW_POWER
        gpio_intr_enable(static_cast<gpio_num_t>(PIN_ACCEL_INT1));  // FIFO lido: rearma o nível
#endif
        if (n > 0) {
            lastMovementMs_ = motion_.lastMovementMs();
            motionKnown_ = true;
            const bool lidDown = motion_.lidDown();
            if (lidDown_.exchange(lidDown) != lidDown) {
                LOGI("botao", "%s", lidDown ? "tampa virada para o chao: toques ignorados" : "tampa liberada: toques valem de novo");
            }
        }
        if (detector_.rejected() != lastRejected) {
            lastRejected = detector_.rejected();
            const FallFeatures& r = detector_.lastRejected();
            LOGD("queda", "candidato descartado: impacto %.2f g, queda livre %lu ms, orientacao %.0f", r.impactG,
                 static_cast<unsigned long>(r.freeFallMs), r.orientationDeg);
        }
    }
}

// =============================================================================================
// Tarefa de batimentos: janelas do MAX30102 e contato com a pele
// =============================================================================================

void App::ppgTaskEntry(void* arg) { static_cast<App*>(arg)->ppgTask(); }

void App::ppgTask() {
    esp_task_wdt_add(nullptr);
    constexpr size_t kCap = PpgEstimator::kMaxSamples;  // 12,8 s a 50 Hz
    constexpr size_t kWindow = 500;                     // trecho analisado: 10 s
    static uint32_t ir[kCap];
    static uint32_t red[kCap];
    enum class Mode : uint8_t { Idle, Routine, Alert };
    Mode mode = Mode::Idle;
    size_t count = 0;
    uint32_t lastRoutine = millis();
    bool firstRoutine = true;
    uint32_t routineEnd = 0;
    uint32_t chunkStart = 0;
    uint32_t lastAlertReading = 0;
    uint32_t lastSkin = millis() - SKIN_CHECK_EVERY_MS + 5000;  // primeira verificação ~5 s após ligar
    uint32_t lastRetry = 0;
    int hrVals[16];
    int spo2Vals[16];
    int nHr = 0;
    int nSpo2 = 0;
    float qSum = 0.0f;
    int qCount = 0;
    int8_t candidate = -1;
    uint8_t votes = 0;
    LedGain gain;  // cada ligada do sensor recomeça na corrente padrão (PpgSensor::start)
    static PpgTracker tracker;  // ~5 KB: fora da pilha da tarefa
    uint32_t lastRaw = millis() - kRawEveryMs + 60000;  // primeiro trecho bruto ~1 min depois de ligar
    uint32_t overflowMark = 0;

    auto vote = [&](bool contact) {
        const int8_t v = contact ? 1 : 0;
        if (onWrist_ < 0) {  // primeiro resultado após ligar: aceita direto
            onWrist_ = v;
            LOGI("ppg", "pulseira %s", v ? "no pulso" : "fora do pulso");
            return;
        }
        if (v == onWrist_) {
            candidate = -1;
            votes = 0;
            return;
        }
        if (v != candidate) {
            candidate = v;
            votes = 1;
        } else if (++votes >= 2) {  // duas leituras seguidas para mudar (evita oscilação)
            onWrist_ = v;
            LOGI("ppg", "pulseira %s", v ? "no pulso" : "fora do pulso");
            candidate = -1;
            votes = 0;
        }
    };
    auto estimate = [&](size_t n) -> PpgResult {
        const size_t len = n > kWindow ? kWindow : n;
        const PpgResult r = tracker.update(ir + (n - len), red + (n - len), len, PpgSensor::kSampleRateHz);
        vote(r.contact);
        const uint8_t ledUsed = gain.amplitude();
        if (kPpgContinua && r.contact && millis() - lastRaw >= kRawEveryMs) {
            lastRaw = millis();
            Lock l(readingsMutex_);
            std::memcpy(rawIr_, ir + (n - len), len * sizeof(uint32_t));
            std::memcpy(rawRed_, red + (n - len), len * sizeof(uint32_t));
            rawN_ = len;
            rawLed_ = ledUsed;
            rawGaps_ = ppg_.overflows() - overflowMark;
            const int64_t span = static_cast<int64_t>(static_cast<float>(len) * 1000.0f / PpgSensor::kSampleRateHz);
            rawTs_ = std::max<int64_t>(0, time_.nowMs() - span);
            // o acelerômetro do mesmo intervalo (a última amostra óptica é de agora, com ~60 ms de folga)
            const uint32_t end = millis();
            const uint32_t start = end - static_cast<uint32_t>(span);
            {
                Lock la(accelMutex_);
                rawAccelN_ = 0;
                for (size_t k = 0; k < accelCount_ && rawAccelN_ < kRawMax; ++k) {
                    const AccelSample& s = accelRing_[(accelHead_ + kAccelRing - accelCount_ + k) % kAccelRing];
                    if (static_cast<int32_t>(s.t - start) < 0 || static_cast<int32_t>(s.t - end) > 0) continue;
                    if (rawAccelN_ == 0) rawAccelT0_ = static_cast<int32_t>(s.t - start);
                    rawAx_[rawAccelN_] = s.x;
                    rawAy_[rawAccelN_] = s.y;
                    rawAz_[rawAccelN_] = s.z;
                    rawAccelN_++;
                }
            }
            rawPending_ = true;
        }
        overflowMark = ppg_.overflows();
        // corrente nova: o trecho seguinte recomeça do zero, sem o degrau no meio
        if (gain.update(r.irDc, r.saturation) && ppg_.setLedAmplitude(gain.amplitude())) count = 0;
        {
            Lock l(readingsMutex_);
            lastPpg_ = PpgDiag{millis(), r.irDc, r.perfusion, r.periodicity, r.quality, r.saturation,
                               static_cast<int16_t>(r.hr), ledUsed};
            hasPpg_ = true;
        }
        return r;
    };
    auto readingOf = [](uint32_t t, const PpgResult& r, bool alert) {
        return PendingReading{t, static_cast<int16_t>(r.hrValid ? r.hr : -1), static_cast<int16_t>(r.spo2Valid ? r.spo2 : -1),
                              r.quality, alert};
    };

    for (;;) {
        esp_task_wdt_reset();
        const uint32_t now = millis();
        if (!ppgOk_) {
            if (now - lastRetry > 30000) {
                lastRetry = now;
                ppgOk_ = ppg_.begin(Wire);
            }
            vTaskDelay(pdMS_TO_TICKS(500));
            continue;
        }
        const DeviceConfig c = configCopy();
        const bool wantAlert = alertSensing_;
        if (wantAlert && mode != Mode::Alert) {
            if (!ppg_.running()) {
                gain.reset();  // ligar o sensor volta à corrente padrão
                tracker.reset();
                if (!ppg_.start()) {
                    ppgOk_ = false;
                    continue;
                }
            }
            mode = Mode::Alert;
            count = 0;
            lastAlertReading = now;
        } else if (!wantAlert && mode == Mode::Alert) {
            ppg_.stop();
            mode = Mode::Idle;
            lastSkin = now;
        }
        const uint32_t routineDelay = firstRoutine ? 30000 : (kPpgContinua ? 0 : c.readingEveryS * 1000UL);
        if (mode == Mode::Idle && now - lastRoutine >= routineDelay) {
            firstRoutine = false;
            lastRoutine = now;
            gain.reset();
            tracker.reset();
            if (ppg_.start()) {
                mode = Mode::Routine;
                routineEnd = now + c.readingWindowS * 1000UL;
                chunkStart = now;
                count = 0;
                nHr = nSpo2 = qCount = 0;
                qSum = 0.0f;
            }
        }
        pm::set(pm::Lock::Ppg, mode != Mode::Idle);  // janela de medição sem light sleep
        if (mode == Mode::Idle) {
            if (now - lastSkin >= SKIN_CHECK_EVERY_MS) {
                lastSkin = now;
                pm::Guard awake(pm::Lock::Ppg);
                const uint32_t dc = ppg_.skinCheck();
                if (dc > 0) vote(PpgEstimator::skinContact(dc));
            }
            vTaskDelay(pdMS_TO_TICKS(250));
            continue;
        }

        if (count + 32 > kCap) {  // janela deslizante: mantém os 10 s mais recentes
            const size_t keep = kWindow - 32;
            std::memmove(ir, ir + (count - keep), keep * sizeof(uint32_t));
            std::memmove(red, red + (count - keep), keep * sizeof(uint32_t));
            count = keep;
        }
        const int n = ppg_.read(ir + count, red + count, static_cast<int>(kCap - count));
        if (n < 0) {
            LOGE("ppg", "erro de leitura do MAX30102");
            ppg_.stop();
            ppgOk_ = false;
            mode = Mode::Idle;
            continue;
        }
        count += static_cast<size_t>(n);

        if (mode == Mode::Routine) {
            if (now - chunkStart >= kPpgHopMs && count >= 400) {
                const PpgResult r = estimate(count);
                if (kPpgContinua && (r.hrValid || r.spo2Valid)) pushReading(readingOf(now, r, false));
                if (r.hrValid && nHr < 16) hrVals[nHr++] = r.hr;
                if (r.spo2Valid && nSpo2 < 16) spo2Vals[nSpo2++] = r.spo2;
                if (r.hrValid) {
                    qSum += r.quality;
                    qCount++;
                }
                count = 0;
                chunkStart = now;
            }
            if (!kPpgContinua && static_cast<int32_t>(now - routineEnd) >= 0) {
                ppg_.stop();
                mode = Mode::Idle;
                lastSkin = now;
                if (nHr > 0 || nSpo2 > 0) {
                    PendingReading pr{now, static_cast<int16_t>(nHr ? medianOf(hrVals, nHr) : -1),
                                      static_cast<int16_t>(nSpo2 ? medianOf(spo2Vals, nSpo2) : -1),
                                      qCount ? qSum / qCount : 0.0f, false};
                    pushReading(pr);
                    LOGI("ppg", "leitura de rotina: %d bpm, SpO2 %d%%", pr.hr, pr.spo2);
                } else {
                    LOGI("ppg", "leitura de rotina descartada (sinal fraco ou movimento)");
                }
            }
        } else if (now - lastAlertReading >= c.alertReadingS * 1000UL && count >= 300) {
            lastAlertReading = now;
            const PpgResult r = estimate(count);
            if (r.hrValid || r.spo2Valid) pushReading(readingOf(now, r, true));
        }
        vTaskDelay(pdMS_TO_TICKS(60));
    }
}

// =============================================================================================
// Tarefa de rede: eventos, telemetria, configuração e OTA
// =============================================================================================

void App::netTaskEntry(void* arg) { static_cast<App*>(arg)->netTask(); }

void App::netTask() {
    esp_task_wdt_add(nullptr);
    for (;;) {
        esp_task_wdt_reset();
        ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(1000));
        esp_task_wdt_reset();
        if (provisioning_) {  // janela de troca de Wi-Fi: solta a conexão TLS e espera (a pulseira reinicia depois)
            if (!netParked_) api_.disconnect();
            netParked_ = true;
            continue;
        }
        netParked_ = false;
        const uint32_t now = millis();
        if (apiReconfigure_.exchange(false)) {
            const Provisioning p = store_.provisioning();
            api_.configure(p.apiUrl, p.token);
            authWaitMs_ = 0;
            telemetryWaitMs_ = 0;
            eventWaitMs_ = 0;
            forceTelemetry_ = true;
        }
        if (urgentEvent_.exchange(false)) {  // RNF01: alerta novo sai na hora, sem esperar o recuo
            eventWaitMs_ = 0;
            eventBackoffIdx_ = 0;
        }
        const bool up = wifi_.connected();
        if (up && !wasWifiConnected_) {
            forceTelemetry_ = true;
            telemetryWaitMs_ = 0;
            eventWaitMs_ = 0;
            eventBackoffIdx_ = 0;
        }
        wasWifiConnected_ = up;
        if (!up || !api_.configured()) continue;
        if (!waited(now, authFailAt_, authWaitMs_)) continue;
        authWaitMs_ = 0;

        // sem hora válida, a telemetria vem primeiro (a resposta traz serverTime)
        if (!time_.valid()) {
            if (waited(now, telemetryFailAt_, telemetryWaitMs_)) sendTelemetry(now);
            continue;
        }
        size_t pending;
        {
            Lock l(queueMutex_);
            pending = queue_.size();
        }
        if (pending > 0 && waited(now, eventFailAt_, eventWaitMs_)) sendEvents(now);

        const DeviceConfig c = configCopy();
        const uint32_t telemetryS = kPpgContinua ? std::min<uint32_t>(c.telemetryS, kTelemetriaContinuaS) : c.telemetryS;
        const uint32_t interval = (alertSensing_ ? c.alertReadingS : telemetryS) * 1000UL;
        size_t backlog;
        {
            Lock l(readingsMutex_);
            backlog = readingCount_;
        }
        const bool due = forceTelemetry_ || now - lastTelemetry_ >= interval ||
                         (backlog >= READINGS_PER_TELEMETRY && now - lastTelemetry_ >= 5000);
        if (due && waited(now, telemetryFailAt_, telemetryWaitMs_)) sendTelemetry(now);
        if (kPpgContinua && rawPending_) sendPpgRaw();
    }
}

// Trecho bruto do sensor óptico (pulseira de bancada), para calibrar o estimador com o sinal real.
void App::sendPpgRaw() {
    std::string body;
    {
        Lock l(readingsMutex_);
        if (!rawPending_) return;
        rawPending_ = false;
        char head[160];
        std::snprintf(head, sizeof head, "{\"ts\":%lld,\"fs\":%.1f,\"led\":%u,\"gaps\":%lu,\"ir\":[",
                      static_cast<long long>(rawTs_), static_cast<double>(PpgSensor::kSampleRateHz),
                      static_cast<unsigned>(rawLed_), static_cast<unsigned long>(rawGaps_));
        body.reserve(rawN_ * 14 + rawAccelN_ * 21 + 128);
        body += head;
        appendSamples(body, rawIr_, rawN_);
        body += "],\"red\":[";
        appendSamples(body, rawRed_, rawN_);
        body += "]";
        if (rawAccelN_ > 0) {
            char t0[48];
            std::snprintf(t0, sizeof t0, ",\"accelT0\":%ld,\"ax\":[", static_cast<long>(rawAccelT0_));
            body += t0;
            appendSamples(body, rawAx_, rawAccelN_);
            body += "],\"ay\":[";
            appendSamples(body, rawAy_, rawAccelN_);
            body += "],\"az\":[";
            appendSamples(body, rawAz_, rawAccelN_);
            body += "]";
        }
        body += "}";
    }
    const HttpResult r = api_.postJson(DEVICE_API_PREFIX "/ppg-raw", body);
    if (!r.ok()) LOGW("ppg", "trecho bruto nao enviado (%d)", r.status);
}

void App::logHttpError(int status, uint32_t now) {
    if (status == 401 || status == 403) {
        authFailAt_ = now;
        authWaitMs_ = 5UL * 60UL * 1000UL;
        LOGE("rede", "servidor recusou o token (HTTP %d): confira o comando \"token\"", status);
    } else if (status == 429) {
        LOGW("rede", "limite de requisicoes (HTTP 429): aguardando 30 s");
    } else {
        LOGW("rede", "falha de comunicacao (%d)", status);
    }
}

bool App::sendTelemetry(uint32_t now) {
    forceTelemetry_ = false;
    esp_task_wdt_reset();

    proto::Reading rs[READINGS_PER_TELEMETRY];
    size_t n = 0;
    size_t consumed = 0;
    {
        Lock l(readingsMutex_);
        for (size_t i = 0; i < readingCount_ && n < READINGS_PER_TELEMETRY; ++i) {
            const int64_t ts = time_.epochAtUptime(readings_[i].uptimeMs);
            if (ts <= 0) break;  // sem hora válida ainda: fica para depois
            rs[n].ts = ts;
            rs[n].hr = readings_[i].hr;
            rs[n].spo2 = readings_[i].spo2;
            rs[n].q = readings_[i].q;
            rs[n].alertMode = readings_[i].alert;
            n++;
            consumed = i + 1;
        }
    }
    const String ssid = wifi_.ssid();
    proto::TelemetryData d;
    d.fw = FW_VERSION;
    d.boot = store_.bootCount();
    d.uptimeS = millis() / 1000;
    d.tsMs = time_.nowMs();
    d.batteryPct = batteryPct_;
    d.batteryMv = batteryMv_;
    d.charging = charging_;
    d.ssid = ssid.c_str();
    d.rssi = static_cast<int16_t>(wifi_.rssi());
    d.onWrist = onWrist_;
    if (alertSensing_ && motionKnown_) {
        const uint32_t still = millis() - lastMovementMs_;
        d.hasMotion = true;
        d.still = still >= MotionTracker::kStillAfterMs;
        d.stillMs = still;
    }
    {
        Lock l(queueMutex_);
        d.queue = queue_.size();
    }
    d.hasHeap = true;
    d.heap = ESP.getFreeHeap();
    d.cfgVersion = configCopy().version;
    {
        Lock l(readingsMutex_);
        // só o diagnóstico recente: sensor desligado não deve parecer medição de agora
        if (hasPpg_ && millis() - lastPpg_.atMs < 60000) {
            d.hasPpg = true;
            d.ppgDc = lastPpg_.dc;
            d.ppgPerf = lastPpg_.perf;
            d.ppgCorr = lastPpg_.corr;
            d.ppgQ = lastPpg_.q;
            d.ppgSat = lastPpg_.sat;
            d.ppgHr = lastPpg_.hr;
            d.ppgLed = lastPpg_.led;
        }
    }
    d.readings = rs;
    d.readingCount = n;
    std::string body;
    proto::buildTelemetry(d, body);

    const HttpResult r = api_.postJson(DEVICE_API_PREFIX "/telemetry", body);
    if (!r.ok()) {
        logHttpError(r.status, now);
        telemetryFailAt_ = now;
        telemetryWaitMs_ = r.status == 429 ? 30000 : kTelemetryRetryMs;
        return false;
    }
    lastTelemetry_ = now;
    telemetryWaitMs_ = 0;
    lastServerOkMs_ = millis();
    telemetryOkCount_++;
    if (consumed > 0) {
        Lock l(readingsMutex_);
        const size_t k = consumed > readingCount_ ? readingCount_ : consumed;
        std::memmove(readings_, readings_ + k, sizeof(PendingReading) * (readingCount_ - k));
        readingCount_ -= k;
    }
    proto::TelemetryResponse resp;
    std::string err;
    if (!proto::parseTelemetryResponse(r.body.data(), r.body.size(), resp, &err)) {
        LOGW("rede", "resposta da telemetria ilegivel: %s", err.c_str());
        return true;
    }
    time_.onServerTime(resp.serverTime, r.rttMs);
    ota_.noteTelemetryAccepted();
    if (resp.cfgRejected) LOGW("config", "configuracao do servidor fora das faixas: mantida a atual");
    if (resp.hasCfg && resp.cfg.version != configCopy().version) applyServerConfig(resp.cfg);
    NetMsg fu{NetMsg::Type::FollowUp, resp.followUp, {0}};
    postNet(fu);
    if (resp.hasOta) handleOtaOffer(resp.ota);
    return true;
}

bool App::sendEvents(uint32_t now) {
    std::vector<QueueEntry> entries;
    {
        Lock l(queueMutex_);
        queue_.peek(EVENT_BATCH_MAX, entries);
    }
    if (entries.empty()) return true;
    std::vector<std::string> bodies;
    std::vector<uint32_t> seqs;
    std::vector<std::string> ids;
    std::vector<bool> alerts;
    const int64_t epoch = time_.nowMs();
    const uint32_t up = millis();
    for (const auto& e : entries) {
        std::string stored;
        bool ok;
        {
            Lock l(queueMutex_);
            ok = queue_.read(e, stored);
            if (!ok) queue_.remove(e.seq);  // registro ilegível
        }
        if (!ok) continue;
        std::string ready;
        if (!proto::resolveEventTimes(stored, store_.bootCount(), up, epoch, ready)) continue;
        std::string id, type;
        if (!proto::eventMeta(ready, id, type)) {
            Lock l(queueMutex_);
            queue_.remove(e.seq);
            continue;
        }
        bodies.push_back(ready);
        seqs.push_back(e.seq);
        ids.push_back(id);
        alerts.push_back(type == "alert");
    }
    if (bodies.empty()) return false;
    const bool hasAlert = std::find(alerts.begin(), alerts.end(), true) != alerts.end();
    esp_task_wdt_reset();
    const HttpResult r = api_.postJson(DEVICE_API_PREFIX "/events", proto::buildEventsBatch(bodies));
    if (r.status == 400) {
        LOGE("rede", "lote de eventos recusado (400): descartado");
        {
            Lock l(queueMutex_);
            for (uint32_t s : seqs) queue_.remove(s);
        }
        for (size_t i = 0; i < ids.size(); ++i) {
            if (!alerts[i]) continue;
            NetMsg m{NetMsg::Type::AlertRejected, false, {0}};
            std::strncpy(m.id, ids[i].c_str(), sizeof(m.id) - 1);
            postNet(m);
        }
        return false;
    }
    if (!r.ok()) {
        logHttpError(r.status, now);
        uint32_t wait = kBackoffSteps[eventBackoffIdx_];
        if (eventBackoffIdx_ + 1 < sizeof(kBackoffSteps) / sizeof(kBackoffSteps[0])) eventBackoffIdx_++;
        if (r.status == 429 && wait < 30000) wait = 30000;
        eventFailAt_ = now;
        eventWaitMs_ = wait;
        if (hasAlert) {
            NetMsg m{NetMsg::Type::SendFailed, false, {0}};
            postNet(m);
            LOGW("alerta", "alerta na fila: nova tentativa em %lu s", static_cast<unsigned long>(wait / 1000));
        }
        return false;
    }
    lastServerOkMs_ = millis();
    eventBackoffIdx_ = 0;
    eventWaitMs_ = 0;
    int64_t serverTime = 0;
    std::vector<proto::EventResult> results;
    if (!proto::parseEventsResponse(r.body.data(), r.body.size(), serverTime, results)) {
        LOGW("rede", "resposta de eventos ilegivel");
        return false;
    }
    time_.onServerTime(serverTime, r.rttMs);
    for (const auto& res : results) {
        if (res.status == proto::EventStatus::Unknown) continue;
        for (size_t i = 0; i < ids.size(); ++i) {
            if (ids[i] != res.id) continue;
            {
                Lock l(queueMutex_);
                queue_.remove(seqs[i]);
            }
            if (res.status == proto::EventStatus::Ignored) LOGW("rede", "evento ignorado pelo servidor: %s", res.reason.c_str());
            if (res.status == proto::EventStatus::Invalid) LOGE("rede", "evento recusado como invalido: %s", res.id.c_str());
            if (alerts[i] && (res.status == proto::EventStatus::Created || res.status == proto::EventStatus::Duplicate)) {
                NetMsg m{NetMsg::Type::AlertAcked, false, {0}};
                std::strncpy(m.id, res.id.c_str(), sizeof(m.id) - 1);
                postNet(m);
                forceTelemetry_ = true;  // começa o acompanhamento logo
            } else if (alerts[i]) {
                // "ignored" (pulseira inativa/sem vínculo) ou "invalid": ninguém será avisado
                NetMsg m{NetMsg::Type::AlertRejected, false, {0}};
                std::strncpy(m.id, res.id.c_str(), sizeof(m.id) - 1);
                postNet(m);
            }
            break;
        }
    }
    return true;
}

void App::applyServerConfig(const DeviceConfig& c) {
    {
        Lock l(cfgMutex_);
        cfg_ = c;
    }
    store_.saveDeviceConfig(c);
    cfgGeneration_++;
    NetMsg m{NetMsg::Type::ConfigChanged, false, {0}};
    postNet(m);
    LOGI("config", "configuracao %lu aplicada (janela %lu s, impacto %.2f g)", static_cast<unsigned long>(c.version),
         static_cast<unsigned long>(c.cancelWindowS), c.fall.impactG);
}

void App::handleOtaOffer(const proto::OtaOffer& offer) {
    const OtaManager::Decision decision = ota_.decide(offer, batteryValid_, batteryPct_, alertFlow_ || alertSensing_);
    if (decision != OtaManager::Decision::Start) {
        eventWaitMs_ = 0;  // envia logo o adiamento
        return;
    }
    sendEvents(millis());  // esvazia a fila antes de ocupar a rede com o download
    const OtaManager::Result result = ota_.install(offer, api_, [this]() { return alertFlow_.load(); });
    if (result == OtaManager::Result::Installed) {
        for (int i = 0; i < 3; ++i) {  // avisa "installed" antes de reiniciar (melhor esforço)
            esp_task_wdt_reset();
            if (sendEvents(millis())) break;
            delay(500);
        }
        LOGI("ota", "reiniciando na versao nova...");
        delay(300);
        ESP.restart();
    }
    eventWaitMs_ = 0;
}

// =============================================================================================
// Comandos do console
// =============================================================================================

void App::printStatus() {
    const Provisioning p = store_.provisioning();
    const uint32_t now = millis();
    String tokenHint = p.token.length() > 8 ? p.token.substring(0, p.token.indexOf('.', 4) + 1) + "..." : String("(vazio)");
    Serial.printf("\n== ElderWatch %s ==\n", FW_VERSION);
    Serial.printf("particao %s | boot %lu | reset %s | ligado ha %lu s\n", partitionName(),
                  static_cast<unsigned long>(store_.bootCount()), resetReasonName(esp_reset_reason()),
                  static_cast<unsigned long>(now / 1000));
    Serial.printf("memoria livre %u bytes (minimo %u)\n", ESP.getFreeHeap(), ESP.getMinFreeHeap());
    Serial.printf("Wi-Fi: \"%s\" %s | IP %s | RSSI %d dBm | %u rede(s) salva(s)%s\n", wifi_.ssid().c_str(),
                  wifi_.connected() ? "conectado" : "desconectado", wifi_.ip().c_str(), wifi_.rssi(),
                  static_cast<unsigned>(p.networks.size()), provisioning_ ? " | troca de Wi-Fi aberta" : "");
    Serial.printf("servidor: %s | token %s | provisionada: %s\n", p.apiUrl.length() ? p.apiUrl.c_str() : "(vazio)",
                  tokenHint.c_str(), p.complete() ? "sim" : "NAO");
    Serial.printf("hora: %s (SNTP %s) | ultimo contato com o servidor ha %lu s\n", time_.valid() ? "ok" : "desconhecida",
                  time_.ntpSynced() ? "ok" : "pendente", static_cast<unsigned long>((now - lastServerOkMs_) / 1000));
    Serial.printf("bateria: %u mV, %u%%, carregando %s%s\n", battery_.mv(), battery_.percent(),
                  battery_.charging() < 0 ? "?" : (battery_.charging() ? "sim" : "nao"), battery_.critical() ? " (CRITICA)" : "");
    Serial.printf("no pulso: %s | ultima leitura: %d bpm, SpO2 %d%%%s\n",
                  onWrist_ < 0 ? "?" : (onWrist_ ? "sim" : "nao"), static_cast<int>(lastHr_), static_cast<int>(lastSpo2_),
                  mannequinMode_ ? " | MODO MANEQUIM LIGADO" : "");
    Serial.printf("sensores: ADXL345 %s, MAX30102 %s\n", accelOk_ ? "ok" : "FALHA", ppgOk_ ? "ok" : "FALHA");
    {
        Lock l(queueMutex_);
        Serial.printf("alerta: %s | fila: %u eventos (descartados %lu)\n", stateName(alerts_.state()),
                      static_cast<unsigned>(queue_.size()), static_cast<unsigned long>(queue_.dropped()));
    }
    const DeviceConfig c = configCopy();
    Serial.printf("config v%lu | autoteste OTA pendente: %s\n", static_cast<unsigned long>(c.version),
                  ota_.selfTestPending() ? "sim" : "nao");
    Serial.printf("energia: light sleep %s | travas ativas: %s\n",
                  power_.autoLightSleep() ? "automatico" : "indisponivel (ambiente esp32c3)", pm::describe().c_str());
    Serial.printf("LittleFS: %u/%u bytes\n\n", static_cast<unsigned>(LittleFS.usedBytes()), static_cast<unsigned>(LittleFS.totalBytes()));
}

void App::printQueue() {
    std::vector<QueueEntry> entries;
    Lock l(queueMutex_);
    queue_.peek(QUEUE_MAX_ENTRIES * 2, entries);
    Serial.printf("%u eventos na fila (alertas primeiro):\n", static_cast<unsigned>(entries.size()));
    for (const auto& e : entries) {
        std::string s;
        if (queue_.read(e, s)) Serial.printf("  #%lu p%u %s\n", static_cast<unsigned long>(e.seq), static_cast<unsigned>(e.prio), s.c_str());
    }
}

void App::printConfig() {
    const std::string json = proto::deviceConfigToJson(configCopy());
    Serial.printf("%s\n", json.c_str());
}

void App::scanI2c() {
    I2cGuard guard;
    if (!guard.ok()) return;
    Serial.println("procurando dispositivos I2C (SDA=GPIO6, SCL=GPIO7)...");
    int found = 0;
    for (uint8_t addr = 1; addr < 127; ++addr) {
        Wire.beginTransmission(addr);
        if (Wire.endTransmission() == 0) {
            const char* name = addr == ADXL345_ADDR ? "ADXL345" : (addr == MAX30102_ADDR ? "MAX30102" : "?");
            Serial.printf("  0x%02X %s\n", addr, name);
            found++;
        }
    }
    Serial.printf("%d dispositivo(s)\n", found);
}

void App::setWifi(const String& ssid, const String& pass) {
    store_.addNetwork(ssid, pass);
    const Provisioning p = store_.provisioning();
    provisioned_ = p.complete();
    wifi_.setNetworks(p.networks);
    Serial.printf("rede salva: \"%s\" (%u na lista)\n", ssid.c_str(), static_cast<unsigned>(p.networks.size()));
}

void App::listNetworks() {
    const Provisioning p = store_.provisioning();
    const String current = wifi_.connected() ? wifi_.ssid() : String("");
    for (size_t i = 0; i < p.networks.size(); ++i) {
        const char* ssid = p.networks.at(i).ssid.c_str();
        Serial.printf("%u. \"%s\"%s\n", static_cast<unsigned>(i + 1), ssid, current == ssid ? " (conectada)" : "");
    }
    if (p.networks.empty()) Serial.println("nenhuma rede salva (use wifi \"<rede>\" <senha> ou dois toques no botao)");
}

void App::forgetNetwork(const String& ssid) {
    if (!store_.forgetNetwork(ssid)) {
        Serial.printf("rede \"%s\" nao esta na lista\n", ssid.c_str());
        return;
    }
    const Provisioning p = store_.provisioning();
    provisioned_ = p.complete();
    wifi_.setNetworks(p.networks);
    Serial.printf("rede \"%s\" esquecida (%u na lista)\n", ssid.c_str(), static_cast<unsigned>(p.networks.size()));
}

void App::openProvisioning() {
    startProvisioning(millis());
    Serial.println(provisioning_ ? "janela de troca de Wi-Fi abrindo (2 min)" : "a janela nao abriu (veja o log)");
}

void App::setApi(const String& url) {
    if (!url.startsWith("http://") && !url.startsWith("https://")) {
        Serial.println("use o endereco completo, ex.: https://elderwatch.exemplo.com");
        return;
    }
    store_.setApiUrl(url);
    provisioned_ = store_.provisioning().complete();
    apiReconfigure_ = true;
    notifyNet();
    Serial.printf("servidor salvo: %s\n", store_.provisioning().apiUrl.c_str());
}

bool App::setToken(const String& token) {
    if (!isValidDeviceToken(token.c_str())) {
        Serial.println("token invalido: copie o token completo mostrado no painel (ewd.<serial>.<segredo>)");
        return false;
    }
    store_.setToken(token);
    serialFromToken(token.c_str(), serial_, sizeof(serial_));
    provisioned_ = store_.provisioning().complete();
    apiReconfigure_ = true;
    notifyNet();
    Serial.println("token salvo");
    return true;
}

void App::testVibrate() { haptics_.play(Haptic::Test, millis()); }

void App::testFall() {
    LOGW("teste", "QUEDA SIMULADA pelo console (comando de teste)");
    const FallFeatures f{4.0f, 250, 4.0f, 80.0f, configCopy().fall.impactG};
    simulatedFall_ = true;
    xQueueSend(fallQueue_, &f, 0);
}

void App::setMannequinMode(bool on) {
    store_.setMannequinMode(on);
    mannequinMode_ = on;
    Serial.printf("modo manequim %s: %s\n", on ? "LIGADO" : "desligado",
                  on ? "quedas valem mesmo sem pele no sensor (so para testes)"
                     : "quedas fora do pulso voltam a ser ignoradas");
}

void App::factoryReset() {
    Serial.println("apagando configuracao e fila de eventos...");
    store_.factoryReset();
    {
        Lock l(queueMutex_);
        queueStorage_.clear();
    }
    delay(200);
    ESP.restart();
}

}  // namespace ew
