#pragma once
// Travas do gerenciamento de energia (ESP-IDF esp_pm) usadas pelo ambiente esp32c3-lowpower.
//
// Com o light sleep automático ligado (CONFIG_PM_ENABLE + tickless idle), o chip dorme sozinho
// sempre que todas as tarefas estão bloqueadas. Cada trava abaixo impede o sono enquanto um
// trabalho sensível ao tempo está em andamento: rajadas I2C, janelas de medição do MAX30102,
// requisições HTTPS, download/gravação de firmware, padrões de vibração (o PWM para no sono),
// a janela de 15 s e o console USB. Sem CONFIG_PM_ENABLE (ambiente esp32c3) tudo vira no-op.
#include <Arduino.h>

namespace ew {
namespace pm {

enum class Lock : uint8_t {
    I2c,      ///< rajada no barramento I2C
    Ppg,      ///< janela de medição do MAX30102 / verificação de pele
    Net,      ///< requisição HTTP(S) (também mantém a CPU na frequência máxima)
    Ota,      ///< download e gravação de firmware (também CPU máxima)
    Haptic,   ///< padrão de vibração tocando (LEDC parado no sono)
    Ui,       ///< janela de 15 s, toque pressionado, desligamento de proteção
    Usb,      ///< computador conectado na USB / primeiros 60 s após ligar (console)
    Battery,  ///< leitura do ADC da bateria
    Count
};

/// Cria as travas. Chamar uma vez, antes de criar as tarefas.
void init();
/// Verdadeiro se este build tem gerenciamento de energia (light sleep automático possível).
bool available();
void acquire(Lock l);
void release(Lock l);
/// Liga/desliga uma trava de "estado" (idempotente). Cada trava deve ter um único dono (tarefa).
void set(Lock l, bool on);
bool held(Lock l);
/// Resumo das travas em uso, ex. "I2c Net" (diagnóstico pelo console).
String describe();

/// Trava pelo tempo de vida do objeto.
class Guard {
public:
    explicit Guard(Lock l) : l_(l) { acquire(l_); }
    ~Guard() { release(l_); }
    Guard(const Guard&) = delete;
    Guard& operator=(const Guard&) = delete;

private:
    Lock l_;
};

}  // namespace pm
}  // namespace ew
