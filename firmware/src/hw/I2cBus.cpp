#include "I2cBus.h"

namespace ew {

namespace {
SemaphoreHandle_t gMutex = nullptr;
}

void i2cBusInit() {
    if (!gMutex) gMutex = xSemaphoreCreateMutex();
}

SemaphoreHandle_t i2cBusMutex() {
    if (!gMutex) i2cBusInit();
    return gMutex;
}

}  // namespace ew
