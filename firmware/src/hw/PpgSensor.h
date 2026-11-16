#pragma once
// Sensor óptico MAX30102 (batimentos e SpO2). A biblioteca da SparkFun cuida da configuração e
// do liga/desliga; a leitura do FIFO é feita aqui direto pelos registradores, porque o buffer
// interno da biblioteca guarda só 4 amostras e perderia dados entre as leituras.
#include <Arduino.h>
#include <Wire.h>

namespace ew {

class PpgSensor {
public:
    static constexpr float kSampleRateHz = 50.0f;  // 100 amostras/s com média de 2
    // Calibrado no protótipo (MAX30102 verde): com 6,4 mA e faixa de 16384 nA o dedo ficava em ~27 mil,
    // abaixo do limite de contato (PpgEstimator::kContactIrThreshold). 7,2 mA e 4096 nA dão ~4,6x mais sinal.
    static constexpr uint8_t kLedAmplitude = 0x24;  // ~7,2 mA
    static constexpr int kAdcRangeNa = 4096;

    bool begin(TwoWire& wire);
    bool ok() const { return ok_; }
    bool probe();

    /// Liga os LEDs e começa a amostrar vermelho + infravermelho.
    bool start();
    /// Corrente dos LEDs vermelho e infravermelho (registradores de amplitude do pulso, 0,2 mA por passo).
    bool setLedAmplitude(uint8_t amplitude);
    /// Desliga (modo shutdown, ~0,7 µA).
    void stop();
    bool running() const { return running_; }
    /// Quantas vezes a fila do sensor transbordou (amostras perdidas) desde que ligou o firmware.
    uint32_t overflows() const { return overflows_; }
    /// Lê as amostras disponíveis no FIFO (até `max`). Retorna -1 em erro de comunicação.
    int read(uint32_t* ir, uint32_t* red, int max);
    /// Verificação rápida de contato com a pele: liga, mede ~300 ms e desliga. Retorna o nível
    /// CC do infravermelho (0 em erro).
    uint32_t skinCheck();

private:
    bool readRegs(uint8_t reg, uint8_t* buf, size_t len);
    bool writeReg(uint8_t reg, uint8_t value);

    TwoWire* wire_ = nullptr;
    bool ok_ = false;
    bool running_ = false;
    uint32_t overflows_ = 0;
};

}  // namespace ew
