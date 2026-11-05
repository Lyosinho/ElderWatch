#pragma once
// Exclusão mútua do barramento I2C, compartilhado pelo acelerômetro (tarefa de sensores) e pelo
// sensor óptico (tarefa de batimentos). O Wire do Arduino trava cada transação, mas a leitura dos
// bytes recebidos (Wire.read) acontece fora da trava: sem este guarda, duas tarefas poderiam
// misturar os dados uma da outra. No baixo consumo, o guarda também impede o light sleep durante
// a rajada (pm::Lock::I2c).
#include <Arduino.h>

#include "../power/PmLocks.h"

namespace ew {

void i2cBusInit();
SemaphoreHandle_t i2cBusMutex();

class I2cGuard {
public:
    I2cGuard() : pm_(pm::Lock::I2c), ok_(xSemaphoreTake(i2cBusMutex(), pdMS_TO_TICKS(500)) == pdTRUE) {}
    ~I2cGuard() {
        if (ok_) xSemaphoreGive(i2cBusMutex());
    }
    bool ok() const { return ok_; }
    I2cGuard(const I2cGuard&) = delete;
    I2cGuard& operator=(const I2cGuard&) = delete;

private:
    pm::Guard pm_;
    bool ok_;
};

}  // namespace ew
