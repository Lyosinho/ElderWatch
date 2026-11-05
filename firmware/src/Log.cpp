#include "Log.h"

#include <cstdarg>

namespace ew {
namespace log {

namespace {
volatile Level gLevel = Info;
SemaphoreHandle_t gMutex = nullptr;
const char kLetters[] = {'E', 'W', 'I', 'D'};
}  // namespace

void begin() {
    if (!gMutex) gMutex = xSemaphoreCreateMutex();
}

void setLevel(Level l) { gLevel = l; }
Level level() { return gLevel; }

void write(Level l, const char* tag, const char* fmt, ...) {
    if (l > gLevel) return;
#if ARDUINO_USB_CDC_ON_BOOT
    // sem computador conectado, não perde tempo formatando nem espera o buffer da USB
    if (!HWCDC::isConnected()) return;
#endif
    char buf[256];
    va_list ap;
    va_start(ap, fmt);
    vsnprintf(buf, sizeof(buf), fmt, ap);
    va_end(ap);
    const uint32_t ms = millis();
    if (gMutex && xSemaphoreTake(gMutex, pdMS_TO_TICKS(50)) == pdTRUE) {
        Serial.printf("[%6lu.%03lu] %c %-6s %s\n", static_cast<unsigned long>(ms / 1000),
                      static_cast<unsigned long>(ms % 1000), kLetters[l], tag, buf);
        xSemaphoreGive(gMutex);
    }
}

}  // namespace log
}  // namespace ew
