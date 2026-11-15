import os
import struct
import time
from machine import I2C, Pin

PLACA_C3 = "C3" in os.uname().machine
# ESP32-C3 do relogio usa 6/7; a ESP32 DevKit de teste usa os pinos I2C padrao 21/22.
SDA, SCL = (6, 7) if PLACA_C3 else (21, 22)
PINO_INT1, PINO_TOQUE = 3, 0
# Motor so no C3: no ESP32 classico o GPIO10 e ligado a memoria flash.
PINO_MOTOR = 10 if PLACA_C3 else None
ADXL, MAX = 0x53, 0x57

ADXL_DEVID = 0x00
ADXL_OFSX = 0x1E
ADXL_THRESH_ACT = 0x24
ADXL_ACT_INACT_CTL = 0x27
ADXL_BW_RATE = 0x2C
ADXL_POWER_CTL = 0x2D
ADXL_INT_ENABLE = 0x2E
ADXL_INT_MAP = 0x2F
ADXL_INT_SOURCE = 0x30
ADXL_DATA_FORMAT = 0x31
ADXL_DATAX0 = 0x32
ADXL_100HZ = 0x0A
ADXL_MEDIR = 0x08
ADXL_FULL_RES_16G = 0x0B
ADXL_SELF_TEST = 0x80
ADXL_DATA_READY = 0x80
ADXL_ACTIVITY = 0x10
ADXL_G_POR_LSB = 0.0039

MAX_INT_STATUS2 = 0x01
MAX_INT_ENABLE2 = 0x03
MAX_FIFO_WR = 0x04
MAX_FIFO_OVF = 0x05
MAX_FIFO_RD = 0x06
MAX_FIFO_DATA = 0x07
MAX_FIFO_CONFIG = 0x08
MAX_MODE = 0x09
MAX_SPO2_CONFIG = 0x0A
MAX_LED_RED = 0x0C
MAX_LED_IR = 0x0D
MAX_TEMP_INT = 0x1F
MAX_TEMP_FRAC = 0x20
MAX_TEMP_CONFIG = 0x21
MAX_REV_ID = 0xFE
MAX_PART_ID = 0xFF
MAX_RESET = 0x40
MAX_SHUTDOWN = 0x80
MAX_MODO_SPO2 = 0x03
MAX_FIFO_ROLLOVER = 0x10
# 4096 nA de fundo de escala, 100 amostras/s, pulso de 411 us (18 bits)
MAX_SPO2_100SPS_18BIT = 0x27
MAX_LED_7MA = 0x24
MAX_TEMP_EN = 0x01
MAX_DIE_TEMP_RDY = 0x02
MAX_18BIT = 0x3FFFF

i2c = None


def barramento(freq=400000):
    global i2c
    i2c = I2C(0, scl=Pin(SCL), sda=Pin(SDA), freq=freq)
    return i2c


def w(addr, reg, val):
    i2c.writeto_mem(addr, reg, bytes([val]))


def r(addr, reg):
    return i2c.readfrom_mem(addr, reg, 1)[0]


def esperar(cond, timeout_ms, erro):
    t0 = time.ticks_ms()
    while not cond():
        if time.ticks_diff(time.ticks_ms(), t0) > timeout_ms:
            raise OSError(erro)
        time.sleep_ms(1)


def adxl_config(int_enable=0):
    w(ADXL, ADXL_POWER_CTL, 0)
    w(ADXL, ADXL_INT_ENABLE, 0)
    w(ADXL, ADXL_INT_MAP, 0)
    w(ADXL, ADXL_BW_RATE, ADXL_100HZ)
    w(ADXL, ADXL_DATA_FORMAT, ADXL_FULL_RES_16G)
    w(ADXL, ADXL_INT_ENABLE, int_enable)
    w(ADXL, ADXL_POWER_CTL, ADXL_MEDIR)


def adxl_ler():
    esperar(lambda: r(ADXL, ADXL_INT_SOURCE) & ADXL_DATA_READY, 100, "ADXL345 nao gera amostras")
    return [v * ADXL_G_POR_LSB for v in struct.unpack("<hhh", i2c.readfrom_mem(ADXL, ADXL_DATAX0, 6))]


def max_zerar_fifo():
    for reg in (MAX_FIFO_WR, MAX_FIFO_OVF, MAX_FIFO_RD):
        w(MAX, reg, 0)


def max_config(led=MAX_LED_7MA, spo2_config=MAX_SPO2_100SPS_18BIT, fifo_config=MAX_FIFO_ROLLOVER):
    w(MAX, MAX_MODE, MAX_RESET)
    time.sleep_ms(10)
    esperar(lambda: not r(MAX, MAX_MODE) & MAX_RESET, 100, "MAX30102 nao sai do reset")
    w(MAX, MAX_FIFO_CONFIG, fifo_config)
    w(MAX, MAX_SPO2_CONFIG, spo2_config)
    w(MAX, MAX_LED_RED, led)
    w(MAX, MAX_LED_IR, led)
    max_zerar_fifo()
    w(MAX, MAX_MODE, MAX_MODO_SPO2)


def max_ler():
    n = (r(MAX, MAX_FIFO_WR) - r(MAX, MAX_FIFO_RD)) & 0x1F
    if not n:
        return []
    d = i2c.readfrom_mem(MAX, MAX_FIFO_DATA, 6 * n)
    return [(((d[o] << 16) | (d[o + 1] << 8) | d[o + 2]) & MAX_18BIT,
             ((d[o + 3] << 16) | (d[o + 4] << 8) | d[o + 5]) & MAX_18BIT)
            for o in range(0, 6 * n, 6)]


def max_temperatura():
    w(MAX, MAX_INT_ENABLE2, MAX_DIE_TEMP_RDY)
    r(MAX, MAX_INT_STATUS2)
    w(MAX, MAX_TEMP_CONFIG, MAX_TEMP_EN)
    esperar(lambda: r(MAX, MAX_INT_STATUS2) & MAX_DIE_TEMP_RDY, 200, "MAX30102 nao mede temperatura")
    t = r(MAX, MAX_TEMP_INT)
    return (t - 256 if t > 127 else t) + (r(MAX, MAX_TEMP_FRAC) & 0x0F) * 0.0625


def max_desligar():
    w(MAX, MAX_MODE, MAX_SHUTDOWN)
