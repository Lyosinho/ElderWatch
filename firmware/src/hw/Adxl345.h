#pragma once
// Driver do acelerômetro ADXL345 (módulo GY-291) por registradores: ±16 g em resolução total,
// 50 amostras/s, FIFO em modo "stream" com interrupção de marca d'água no pino INT1.
#include <Arduino.h>
#include <Wire.h>

namespace ew {

class Adxl345 {
public:
    static constexpr uint8_t kDevId = 0xE5;
    static constexpr uint8_t kWatermark = 16;  // interrupção a cada 16 amostras (~320 ms)
    static constexpr float kScaleG = 0.0039f;  // 3,9 mg/LSB em resolução total
    static constexpr uint32_t kSamplePeriodMs = 20;

    bool begin(TwoWire& wire, uint8_t addr);
    /// Configura 50 Hz, ±16 g, FIFO stream + marca d'água. `lowPower` reduz o consumo pela metade.
    bool configure(bool lowPower);
    /// Lê as amostras acumuladas no FIFO (até `maxSamples`) em g: xyz[3*i + 0..2].
    int readFifo(float* xyz, int maxSamples);
    bool probe();  ///< confere o DEVID (usado no autoteste)
    bool ok() const { return ok_; }

private:
    bool writeReg(uint8_t reg, uint8_t value);
    bool readRegs(uint8_t reg, uint8_t* buf, size_t len);

    TwoWire* wire_ = nullptr;
    uint8_t addr_ = 0x53;
    bool ok_ = false;
};

}  // namespace ew
