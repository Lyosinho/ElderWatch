#include "PpgSensor.h"

// A biblioteca da SparkFun redefine I2C_BUFFER_LENGTH (32) por cima do valor do ESP32 (128);
// isolamos a inclusão aqui e restauramos o valor original logo depois.
#pragma push_macro("I2C_BUFFER_LENGTH")
#undef I2C_BUFFER_LENGTH
#include <MAX30105.h>
#pragma pop_macro("I2C_BUFFER_LENGTH")

#include "../Log.h"
#include "I2cBus.h"
#include "config.h"

namespace ew {

namespace {
MAX30105 dev_;  // um único sensor por pulseira
constexpr uint8_t REG_FIFO_WR_PTR = 0x04;
constexpr uint8_t REG_FIFO_DATA = 0x07;
constexpr int kChunk = 5;  // 5 amostras × 6 bytes = 30 bytes por leitura I2C
}  // namespace

bool PpgSensor::readRegs(uint8_t reg, uint8_t* buf, size_t len) {
    wire_->beginTransmission(MAX30102_ADDR);
    wire_->write(reg);
    if (wire_->endTransmission(false) != 0) return false;
    const size_t got = wire_->requestFrom(static_cast<uint8_t>(MAX30102_ADDR), static_cast<uint8_t>(len));
    if (got != len) return false;
    for (size_t i = 0; i < len; ++i) buf[i] = static_cast<uint8_t>(wire_->read());
    return true;
}

bool PpgSensor::writeReg(uint8_t reg, uint8_t value) {
    wire_->beginTransmission(MAX30102_ADDR);
    wire_->write(reg);
    wire_->write(value);
    return wire_->endTransmission() == 0;
}

bool PpgSensor::begin(TwoWire& wire) {
    wire_ = &wire;
    I2cGuard guard;
    if (!guard.ok()) return false;
    ok_ = dev_.begin(wire, I2C_FREQ_HZ, MAX30102_ADDR);
    if (ok_) {
        dev_.shutDown();
        LOGI("ppg", "MAX30102 encontrado (revisao %u)", dev_.getRevisionID());
    } else {
        LOGE("ppg", "MAX30102 nao respondeu em 0x%02X (confira os resistores de pull-up do modulo)", MAX30102_ADDR);
    }
    return ok_;
}

bool PpgSensor::probe() {
    if (!wire_) return false;
    I2cGuard guard;
    return guard.ok() && dev_.readPartID() == 0x15;
}

bool PpgSensor::start() {
    if (!ok_) return false;
    I2cGuard guard;
    if (!guard.ok()) return false;
    dev_.wakeUp();
    // LEDs vermelho + infravermelho, 100 amostras/s com média 2 (= 50/s), pulso de 411 µs (18 bits)
    dev_.setup(kLedAmplitude, 2, 2, 100, 411, kAdcRangeNa);
    dev_.clearFIFO();
    running_ = true;
    return true;
}

bool PpgSensor::setLedAmplitude(uint8_t amplitude) {
    if (!running_) return false;
    I2cGuard guard;
    if (!guard.ok()) return false;
    dev_.setPulseAmplitudeRed(amplitude);
    dev_.setPulseAmplitudeIR(amplitude);
    return true;
}

void PpgSensor::stop() {
    if (!ok_) return;
    I2cGuard guard;
    if (!guard.ok()) return;
    dev_.shutDown();
    running_ = false;
}

int PpgSensor::read(uint32_t* ir, uint32_t* red, int max) {
    if (!running_) return 0;
    I2cGuard guard;
    if (!guard.ok()) return 0;
    uint8_t ptrs[3];
    if (!readRegs(REG_FIFO_WR_PTR, ptrs, 3)) return -1;  // 0x04 WR_PTR, 0x05 OVF_COUNTER, 0x06 RD_PTR
    int available = (ptrs[0] - ptrs[2]) & 0x1F;
    if (ptrs[1] != 0) {  // FIFO transbordou: há 32 amostras (as mais antigas se perderam)
        available = 32;
        overflows_++;
    }
    if (available > max) available = max;
    int done = 0;
    uint8_t buf[kChunk * 6];
    while (done < available) {
        const int k = (available - done) > kChunk ? kChunk : (available - done);
        if (!readRegs(REG_FIFO_DATA, buf, static_cast<size_t>(k) * 6)) return done > 0 ? done : -1;
        for (int i = 0; i < k; ++i) {
            const uint8_t* p = buf + i * 6;
            const uint32_t led1 = (static_cast<uint32_t>(p[0]) << 16 | static_cast<uint32_t>(p[1]) << 8 | p[2]) & 0x3FFFF;
            const uint32_t led2 = (static_cast<uint32_t>(p[3]) << 16 | static_cast<uint32_t>(p[4]) << 8 | p[5]) & 0x3FFFF;
#if PPG_SWAP_RED_IR
            red[done + i] = led2;
            ir[done + i] = led1;
#else
            red[done + i] = led1;  // LED1 = vermelho, LED2 = infravermelho
            ir[done + i] = led2;
#endif
        }
        done += k;
    }
    return done;
}

uint32_t PpgSensor::skinCheck() {
    if (!ok_) return 0;
    const bool wasRunning = running_;
    if (!wasRunning && !start()) return 0;
    uint32_t ir[32];
    uint32_t red[32];
    uint64_t sum = 0;
    uint32_t count = 0;
    const uint32_t start = millis();
    while (millis() - start < 320) {
        vTaskDelay(pdMS_TO_TICKS(60));
        const int n = read(ir, red, 32);
        if (n < 0) break;
        // descarta as primeiras amostras (o LED ainda está estabilizando)
        for (int i = 0; i < n; ++i) {
            if (millis() - start > 100) {
                sum += ir[i];
                count++;
            }
        }
    }
    if (!wasRunning) stop();
    return count ? static_cast<uint32_t>(sum / count) : 0;
}

}  // namespace ew
