#pragma once
// Aplicativo da pulseira: liga os módulos e organiza as tarefas.
//
//  * Laço principal (loop do Arduino, a cada 20 ms): botão, máquina de estados do alerta,
//    vibração, bateria, aviso de "sem conexão", console serial e autoteste pós-atualização.
//  * Tarefa de sensores (prioridade alta): lê o FIFO do acelerômetro a cada interrupção e roda o
//    detector de quedas e o rastreador de imobilidade — nunca espera a rede.
//  * Tarefa de batimentos: janelas de medição do MAX30102 (rotina e alerta) e verificação de
//    contato com a pele.
//  * Tarefa de rede: envia a fila de eventos e a telemetria, aplica a configuração do servidor e
//    conduz a atualização remota.
#include <Arduino.h>

#include <atomic>

#include "AlertStateMachine.h"
#include "DeviceConfig.h"
#include "EventQueue.h"
#include "FallDetector.h"
#include "Haptics.h"
#include "MotionTracker.h"
#include "TouchLogic.h"
#include "hw/Adxl345.h"
#include "hw/Peripherals.h"
#include "hw/PpgSensor.h"
#include "net/ApiClient.h"
#include "net/WifiProvisioning.h"
#include "net/Protocol.h"
#include "net/TimeSync.h"
#include "net/WifiManager.h"
#include "ota/OtaManager.h"
#include "power/PmLocks.h"
#include "power/PowerManager.h"
#include "storage/ConfigStore.h"
#include "storage/LittleFsQueueStorage.h"

namespace ew {

class App {
public:
    void setup();
    void loop();

    // ---- comandos do console serial ----
    void printStatus();
    void printQueue();
    void printConfig();
    void scanI2c();
    void setWifi(const String& ssid, const String& pass);
    void listNetworks();
    void forgetNetwork(const String& ssid);
    /// Abre a janela de troca de Wi-Fi pelo app (o mesmo que dois toques no botão).
    void openProvisioning();
    void setApi(const String& url);
    bool setToken(const String& token);
    void testVibrate();
    void testFall();
    /// Modo manequim: quedas valem mesmo sem pele no sensor (testes com manequim, PI 3.2/3.5 "b").
    void setMannequinMode(bool on);
    void factoryReset();

private:
    struct NetMsg {
        enum class Type : uint8_t { AlertAcked, AlertRejected, FollowUp, SendFailed, ConfigChanged };
        Type type;
        bool flag;
        char id[33];
    };
    struct PendingReading {
        uint32_t uptimeMs;
        int16_t hr;
        int16_t spo2;
        float q;
        bool alert;
    };

    static void sensorTaskEntry(void* arg);
    static void ppgTaskEntry(void* arg);
    static void netTaskEntry(void* arg);
    static void IRAM_ATTR onAccelInterrupt();
    static void IRAM_ATTR onTouchInterrupt();

    void sensorTask();
    void ppgTask();
    void netTask();

    // laço principal
    void handleTouch(uint32_t now);
    void handleFalls(uint32_t now);
    void handleNetMessages();
    void handleAlertActions(uint32_t now);
    void handleOfflineSignal(uint32_t now);
    void handleCriticalBattery(uint32_t now);
    void startProvisioning(uint32_t now);
    void handleProvisioning(uint32_t now);

    // eventos
    bool enqueueEvent(EventPriority prio, const std::string& json,
                      const std::vector<std::pair<const char*, uint32_t>>& uptimeFields);
    void enqueueAlert(const AlertRecord& r);
    void enqueueCancelled(const AlertRecord& r);
    void enqueueBoot();
    void reportOta(const String& jobId, const char* status, const String& version, const char* error);
    static void newEventId(char out[33], void* ctx);

    // rede
    bool sendEvents(uint32_t now);
    bool sendTelemetry(uint32_t now);
    void sendPpgRaw();
    void handleOtaOffer(const proto::OtaOffer& offer);
    void logHttpError(int status, uint32_t now);
    void applyServerConfig(const DeviceConfig& c);
    void postNet(const NetMsg& m);

    // leituras
    void pushReading(const PendingReading& r);
    void notifyNet();

    DeviceConfig configCopy();

    ConfigStore store_;
    LittleFsQueueStorage queueStorage_;
    EventQueue queue_;
    SemaphoreHandle_t queueMutex_ = nullptr;
    SemaphoreHandle_t cfgMutex_ = nullptr;
    SemaphoreHandle_t readingsMutex_ = nullptr;
    QueueHandle_t fallQueue_ = nullptr;
    QueueHandle_t netQueue_ = nullptr;
    TaskHandle_t sensorTask_ = nullptr;
    TaskHandle_t ppgTask_ = nullptr;
    TaskHandle_t netTask_ = nullptr;
    TaskHandle_t loopTask_ = nullptr;

    DeviceConfig cfg_;
    std::atomic<uint32_t> cfgGeneration_{0};

    Adxl345 accel_;
    PpgSensor ppg_;
    Motor motor_;
    BatteryMonitor battery_;
    StatusLed led_;
    WifiManager wifi_;
    WifiProvisioning prov_;
    TimeSync time_;
    ApiClient api_;
    OtaManager ota_;
    PowerManager power_;

    FallDetector detector_;   // só a tarefa de sensores usa
    MotionTracker motion_;    // idem
    AlertStateMachine alerts_{&App::newEventId, this};
    TouchLogic touch_;
    HapticPlayer haptics_;

    // estado compartilhado entre tarefas
    std::atomic<int8_t> onWrist_{-1};
    std::atomic<bool> alertFlow_{false};
    std::atomic<bool> alertSensing_{false};
    std::atomic<bool> accelOk_{false};
    std::atomic<bool> ppgOk_{false};
    std::atomic<uint32_t> lastMovementMs_{0};
    std::atomic<bool> motionKnown_{false};
    std::atomic<bool> lidDown_{false};  ///< tampa virada para o chão: toques ignorados
    std::atomic<bool> motorShook_{false};  ///< o motor vibrou desde o último lote do acelerômetro
    uint32_t lastMotorBusyMs_ = 0;           ///< só no laço principal
    std::atomic<int16_t> lastHr_{-1};
    std::atomic<int16_t> lastSpo2_{-1};
    std::atomic<uint8_t> batteryPct_{0};
    std::atomic<uint16_t> batteryMv_{0};
    std::atomic<int8_t> charging_{-1};
    std::atomic<bool> batteryValid_{false};
    std::atomic<uint32_t> lastServerOkMs_{0};
    std::atomic<bool> forceTelemetry_{true};
    std::atomic<uint32_t> telemetryOkCount_{0};
    std::atomic<bool> simulatedFall_{false};
    std::atomic<bool> mannequinMode_{false};  ///< não descarta quedas "fora do pulso" (testes com manequim)
    std::atomic<bool> urgentEvent_{false};    ///< alerta novo na fila: ignora a espera entre tentativas
    std::atomic<bool> touchIrqArmed_{false};  ///< baixo consumo: interrupção de nível do botão armada
    std::atomic<bool> provisioning_{false};   ///< janela de troca de Wi-Fi aberta: a tarefa de rede espera
    std::atomic<bool> netParked_{false};      ///< a tarefa de rede viu a janela e fechou a conexão TLS

    static constexpr size_t kMaxReadings = 64;
    PendingReading readings_[kMaxReadings];
    size_t readingCount_ = 0;
    // último trecho analisado pelo estimador (válido ou não), protegido por readingsMutex_
    struct PpgDiag {
        uint32_t atMs;
        uint32_t dc;
        float perf;
        float corr;
        float q;
        float sat;
        int16_t hr;
        uint8_t led;
    };
    PpgDiag lastPpg_{};
    bool hasPpg_ = false;
    // trecho bruto para calibrar o estimador (só na pulseira de bancada), protegido por readingsMutex_
    static constexpr size_t kRawMax = 640;
    uint32_t rawIr_[kRawMax]{};
    uint32_t rawRed_[kRawMax]{};
    size_t rawN_ = 0;
    uint8_t rawLed_ = 0;
    uint32_t rawGaps_ = 0;
    int64_t rawTs_ = 0;
    std::atomic<bool> rawPending_{false};
    // últimos ~12,8 s do acelerômetro em mg (bancada): vão junto com o trecho bruto para estudar o
    // artefato de movimento; protegidos por accelMutex_
    static constexpr size_t kAccelRing = 640;
    struct AccelSample {
        uint32_t t;
        int16_t x;
        int16_t y;
        int16_t z;
    };
    AccelSample accelRing_[kAccelRing]{};
    size_t accelHead_ = 0;
    size_t accelCount_ = 0;
    SemaphoreHandle_t accelMutex_ = nullptr;
    int16_t rawAx_[kRawMax]{};
    int16_t rawAy_[kRawMax]{};
    int16_t rawAz_[kRawMax]{};
    size_t rawAccelN_ = 0;
    int32_t rawAccelT0_ = 0;  ///< atraso (ms) da 1ª amostra do acelerômetro em relação ao início do trecho

    // laço principal
    uint32_t lastBatteryRead_ = 0;
    uint32_t lastOfflineVibration_ = 0;
    bool offlineSignaled_ = false;
    uint32_t criticalSince_ = 0;
    bool protectiveSleepPending_ = false;
    uint32_t protectiveSleepRequestedAt_ = 0;
    uint32_t telemetryOkAtRequest_ = 0;
    char serial_[33] = "pulseira";
    uint32_t lastAlertBusyMs_ = 0;  ///< último instante com alerta em andamento (dois toques logo depois não abrem a janela)
    uint32_t provRestartAt_ = 0;    ///< fim da janela de troca de Wi-Fi: reinicia neste instante
    uint32_t provRequestedAt_ = 0;
    bool provStartPending_ = false;  ///< dois toques recebidos; a janela abre quando a rede estacionar
    bool provSaved_ = false;

    // tarefa de rede
    uint32_t lastTelemetry_ = 0;
    // esperas medidas como "tempo desde a falha" (seguro contra o estouro do millis)
    uint32_t eventFailAt_ = 0;
    uint32_t eventWaitMs_ = 0;
    uint8_t eventBackoffIdx_ = 0;
    uint32_t telemetryFailAt_ = 0;
    uint32_t telemetryWaitMs_ = 0;
    uint32_t authFailAt_ = 0;
    uint32_t authWaitMs_ = 0;
    bool wasWifiConnected_ = false;
    std::atomic<bool> apiReconfigure_{false};
    bool provisioned_ = false;

    static App* instance_;
};

}  // namespace ew
