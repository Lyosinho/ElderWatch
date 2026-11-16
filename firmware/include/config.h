#pragma once
// =============================================================================================
// ElderWatch — configuração do firmware (pinagem, versão e constantes).
//
// Placa: ESP32-C3 SuperMini (flash de 4 MB). Detalhes e esquema de ligação em docs/FIRMWARE.md.
//
// Por que estes pinos:
//  * GPIO2, GPIO8 e GPIO9 são pinos de "strapping" (definem o modo de boot): GPIO9 em nível
//    baixo no boot entra em modo de gravação e GPIO8 tem o LED azul da placa. Não ligamos
//    entradas que possam estar em nível baixo no boot nesses pinos.
//  * O ADC2 do ESP32-C3 não é confiável com o Wi-Fi ligado; a bateria usa o ADC1 (GPIO0–4).
//  * Só GPIO0–GPIO5 acordam o chip do deep sleep; as entradas de toque, do acelerômetro e do
//    pino de carga ficam nessa faixa para permitir o modo de proteção de bateria.
//  * GPIO6/GPIO7 são livres e não são strapping: ideais para o barramento I2C.
// =============================================================================================
#include <stdint.h>

#if __has_include(<sdkconfig.h>)
#include <sdkconfig.h>
#endif

// Ambiente esp32c3-lowpower: o SDK foi compilado com gerenciamento de energia (light sleep
// automático). No ambiente esp32c3 (SDK pré-compilado do Arduino) vale 0 e o comportamento é o
// mesmo de sempre.
#if defined(CONFIG_PM_ENABLE) && CONFIG_PM_ENABLE
#define EW_LOW_POWER 1
#else
#define EW_LOW_POWER 0
#endif

// ---------------------------------------------------------------- versão --------------------
#ifndef FW_VERSION
#define FW_VERSION "1.0.3"
#endif

// ---------------------------------------------------------------- pinagem -------------------
#define PIN_I2C_SDA 6         // ADXL345 (0x53) e MAX30102 (0x57)
#define PIN_I2C_SCL 7
#define PIN_ACCEL_INT1 3      // ADXL345 INT1 (marca d'água do FIFO), ativo em nível alto
#define PIN_TOUCH 0           // TTP223 OUT, ativo em nível alto (modo padrão do módulo)
#define PIN_MOTOR 10          // base/gate do transistor do motor de vibração (PWM)
#define PIN_BATTERY_ADC 4     // divisor 100 kΩ + 100 kΩ da bateria, na saída da chave antes do 1N5819
#define PIN_CHARGE_STATUS 5   // TP4056 CHRG (dreno aberto: baixo = carregando) — opcional
#define PIN_STATUS_LED 8      // LED azul da placa, ativo em nível baixo

#ifndef HAS_CHARGE_PIN
#define HAS_CHARGE_PIN 0      // 1 se o pino CHRG do TP4056 estiver ligado ao GPIO5
#endif

#define I2C_FREQ_HZ 400000
#define ADXL345_ADDR 0x53     // SDO/ALT ligado ao GND (padrão do módulo GY-291)
// Chip do ADXL345 (lado da marcação) virado para a tampa: +Z aponta para o botão de toque.
// Montado ao contrário (chip para a pele), use -1.0f.
#ifndef ACCEL_LID_SIGN
#define ACCEL_LID_SIGN 1.0f
#endif
#define MAX30102_ADDR 0x57

// Divisor resistivo da bateria: V_bat = V_adc * BATTERY_DIVIDER
#define BATTERY_DIVIDER 2.0f
// Ajuste fino da leitura do ADC (multiplicador), calibrável com um multímetro.
#ifndef BATTERY_CAL
#define BATTERY_CAL 1.0f
#endif

// Troca os canais vermelho/infravermelho (alguns módulos MAX30102 vêm com os LEDs invertidos).
#ifndef PPG_SWAP_RED_IR
#define PPG_SWAP_RED_IR 0
#endif

// ---------------------------------------------------------------- motor ---------------------
#define MOTOR_LEDC_CHANNEL 0
#define MOTOR_PWM_FREQ_HZ 5000
#define MOTOR_PWM_BITS 8

// ---------------------------------------------------------------- rede ----------------------
// Potência de transmissão do Wi-Fi em unidades de 0,25 dBm. 34 = 8,5 dBm: além de economizar
// bateria, evita a instabilidade de conexão conhecida das placas SuperMini (antena compacta).
#ifndef WIFI_TX_POWER_QDBM
#define WIFI_TX_POWER_QDBM 34
#endif
#define HTTP_TIMEOUT_MS 10000
#define TLS_HANDSHAKE_TIMEOUT_S 10
#define NTP_SERVER_1 "a.st1.ntp.br"
#define NTP_SERVER_2 "pool.ntp.org"
#define DEVICE_API_PREFIX "/api/device/v1"

// ---------------------------------------------------------------- tempos --------------------
// Watchdog de tarefas. Precisa cobrir a pior requisição HTTPS bloqueante da tarefa de rede: DNS
// (até 15 s no núcleo do Arduino) + conexão TCP (10 s) + handshake TLS (10 s) + resposta (10 s) ≈ 45 s.
// Com 30 s, uma rede ruim reiniciava a pulseira pelo watchdog (e perdia uma janela de 15 s aberta).
#define WATCHDOG_TIMEOUT_S 60
#define OFFLINE_SIGNAL_AFTER_MS 120000UL   // vibra "sem conexão" após 2 min sem falar com o servidor (RF08)
#define BATTERY_READ_EVERY_MS 30000UL
#define SKIN_CHECK_EVERY_MS 60000UL
#define SELF_TEST_DEADLINE_MS 120000UL     // prazo para confirmar uma atualização (UC04 passo 6)
#define OTA_MIN_BATTERY_PCT 40             // RNF09
#define EVENT_BATCH_MAX 20                 // PROTOCOLO.md: lotes de até 20 eventos
#define READINGS_PER_TELEMETRY 30
#define QUEUE_MAX_ENTRIES 200
#define LOOP_PERIOD_MS 20                  // laço principal com algo em andamento (vibração, janela, toque)
#define LOOP_IDLE_MS 200                   // laço ocioso no baixo consumo (toque e quedas acordam antes)
#define USB_CONSOLE_GRACE_MS 60000UL       // baixo consumo: sem sono nos primeiros 60 s (console)

// Troca de Wi-Fi pelo app (ponto de acesso da pulseira), aberta com dois toques no botão
#define PROV_WINDOW_MS 300000UL            // a janela de troca de Wi-Fi fica aberta por 5 min
#define PROV_EXTEND_MS 180000UL            // celular conectado na rede da pulseira: mais 3 min para escolher a rede
#define PROV_AFTER_ALERT_MS 5000UL         // dois toques logo depois de um alerta não abrem a janela
#define PROV_NET_PARK_MS 15000UL           // espera a tarefa de rede soltar a conexão antes de abrir a janela
#define PROV_RESTART_DELAY_MS 2500UL       // ao fechar a janela, reinicia depois da vibração
// Senha fixa da rede da pulseira na janela: o app Android (biblioteca da Espressif) só conecta em
// WPA2. Não é segredo; quem protege a troca é a sessão cifrada e os dois toques na própria pulseira.
#define PROV_AP_PASSWORD "elderwatch"

// Build de teste para o critério "i" do PI: falha no autoteste de propósito para provar o
// retorno automático à versão anterior (env esp32c3-falha-autoteste).
#ifndef ELDERWATCH_FORCE_SELFTEST_FAIL
#define ELDERWATCH_FORCE_SELFTEST_FAIL 0
#endif
