#include "Adxl345.h"

#include "../Log.h"
#include "I2cBus.h"

namespace ew {

namespace {
constexpr uint8_t REG_DEVID = 0x00;
constexpr uint8_t REG_BW_RATE = 0x2C;
constexpr uint8_t REG_POWER_CTL = 0x2D;
constexpr uint8_t REG_INT_ENABLE = 0x2E;
constexpr uint8_t REG_INT_MAP = 0x2F;
constexpr uint8_t REG_INT_SOURCE = 0x30;
constexpr uint8_t REG_DATA_FORMAT = 0x31;
constexpr uint8_t REG_DATAX0 = 0x32;
constexpr uint8_t REG_FIFO_CTL = 0x38;
constexpr uint8_t REG_FIFO_STATUS = 0x39;

constexpr uint8_t RATE_50HZ = 0x09;
constexpr uint8_t BW_LOW_POWER = 0x10;
constexpr uint8_t FORMAT_FULL_RES_16G = 0x0B;  // FULL_RES | ±16 g, interrupções ativas em nível alto
constexpr uint8_t FIFO_STREAM = 0x80;
constexpr uint8_t INT_WATERMARK = 0x02;
constexpr uint8_t POWER_MEASURE = 0x08;
}  // namespace

bool Adxl345::writeReg(uint8_t reg, uint8_t value) {
    wire_->beginTransmission(addr_);
    wire_->write(reg);
    wire_->write(value);
    return wire_->endTransmission() == 0;
}

bool Adxl345::readRegs(uint8_t reg, uint8_t* buf, size_t len) {
    wire_->beginTransmission(addr_);
    wire_->write(reg);
    if (wire_->endTransmission(false) != 0) return false;
    const size_t got = wire_->requestFrom(addr_, static_cast<uint8_t>(len));
    if (got != len) return false;
    for (size_t i = 0; i < len; ++i) buf[i] = static_cast<uint8_t>(wire_->read());
    return true;
}

bool Adxl345::probe() {
    if (!wire_) return false;
    I2cGuard guard;
    uint8_t id = 0;
    return guard.ok() && readRegs(REG_DEVID, &id, 1) && id == kDevId;
}

bool Adxl345::begin(TwoWire& wire, uint8_t addr) {
    wire_ = &wire;
    addr_ = addr;
    ok_ = probe();
    if (!ok_) LOGE("accel", "ADXL345 nao respondeu em 0x%02X (confira SDA/SCL e alimentacao)", addr);
    return ok_;
}

bool Adxl345::configure(bool lowPower) {
    if (!wire_) return false;
    bool good = false;
    {
        I2cGuard guard;
        good = guard.ok() && writeReg(REG_POWER_CTL, 0x00);  // standby durante a configuração
        good = good && writeReg(REG_BW_RATE, RATE_50HZ | (lowPower ? BW_LOW_POWER : 0));
        good = good && writeReg(REG_DATA_FORMAT, FORMAT_FULL_RES_16G);
        good = good && writeReg(REG_FIFO_CTL, FIFO_STREAM | kWatermark);
        good = good && writeReg(REG_INT_MAP, 0x00);  // todas as interrupções no INT1
        good = good && writeReg(REG_INT_ENABLE, INT_WATERMARK);
        uint8_t dummy = 0;
        readRegs(REG_INT_SOURCE, &dummy, 1);  // limpa pendências
        good = good && writeReg(REG_POWER_CTL, POWER_MEASURE);
    }
    ok_ = good && probe();
    if (ok_) {
        LOGI("accel", "ADXL345 pronto: 50 Hz, +-16 g, FIFO stream (marca %u)%s", kWatermark,
             lowPower ? ", baixo consumo" : "");
    } else {
        LOGE("accel", "falha ao configurar o ADXL345");
    }
    return ok_;
}

int Adxl345::readFifo(float* xyz, int maxSamples) {
    I2cGuard guard;
    if (!guard.ok()) return 0;
    uint8_t status = 0;
    if (!readRegs(REG_FIFO_STATUS, &status, 1)) {
        ok_ = false;
        return -1;
    }
    int entries = status & 0x3F;
    if (entries > maxSamples) entries = maxSamples;
    uint8_t raw[6];
    for (int i = 0; i < entries; ++i) {
        // cada leitura dos 6 bytes de dados retira uma entrada do FIFO
        if (!readRegs(REG_DATAX0, raw, sizeof(raw))) {
            ok_ = false;
            return i;
        }
        const int16_t x = static_cast<int16_t>(raw[1] << 8 | raw[0]);
        const int16_t y = static_cast<int16_t>(raw[3] << 8 | raw[2]);
        const int16_t z = static_cast<int16_t>(raw[5] << 8 | raw[4]);
        xyz[3 * i + 0] = x * kScaleG;
        xyz[3 * i + 1] = y * kScaleG;
        xyz[3 * i + 2] = z * kScaleG;
    }
    ok_ = true;
    return entries;
}

}  // namespace ew
