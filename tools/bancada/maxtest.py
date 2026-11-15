import time
from machine import I2C, Pin
import sensores as s

MAX_INT_STATUS1 = 0x00
PWR_RDY = 0x01
MARCADOR = 0x5A


def tenta(f):
    try:
        return f()
    except OSError:
        return None


def ler(reg):
    return tenta(lambda: s.r(s.MAX, reg))


def nivel_repouso(pino):
    p = Pin(pino, Pin.IN, Pin.PULL_DOWN)
    time.sleep_ms(5)
    return p.value()


def aguenta_carga(freq):
    s.barramento(400000)
    ler(MAX_INT_STATUS1)
    tenta(lambda: s.w(s.MAX, s.MAX_LED_RED, MARCADOR))
    s.barramento(freq)
    n = 0
    while n < 300 and ler(s.MAX_PART_ID) == 0x15:
        n += 1
    s.barramento(400000)
    time.sleep_ms(500)
    status = ler(MAX_INT_STATUS1)
    reiniciou = status is None or status & PWR_RDY or ler(s.MAX_LED_RED) != MARCADOR
    print("%3d kHz: %3d/300 leituras seguidas, %s" % (freq // 1000, n, "REINICIOU" if reiniciou else "nao reiniciou"))
    return n == 300 and not reiniciou


def mede_spo2():
    s.barramento(400000)
    time.sleep_ms(500)
    if tenta(lambda: s.max_config() or True) is None:
        print("SpO2: configuracao falhou")
        return False
    amostras = 0
    t0 = time.ticks_ms()
    while time.ticks_diff(time.ticks_ms(), t0) < 2000:
        amostras += len(tenta(s.max_ler) or [])
        time.sleep_ms(50)
    modo = ler(s.MAX_MODE)
    tenta(s.max_desligar)
    print("SpO2: %d amostras em 2 s (esperado ~200), modo no fim %s (0x03 = continuou medindo)"
          % (amostras, "?" if modo is None else "0x%02X" % modo))
    return 160 <= amostras <= 240 and modo == s.MAX_MODO_SPO2


print("SDA/SCL em repouso: %d/%d (1 = tem pull-up)" % (nivel_repouso(s.SDA), nivel_repouso(s.SCL)))
resultados = [aguenta_carga(f) for f in (400000, 100000, 10000)]
if not any(resultados) and ler(s.MAX_PART_ID) is None:
    trocado = tenta(lambda: I2C(0, scl=Pin(s.SDA), sda=Pin(s.SCL), freq=100000).scan())
    if trocado:
        print("com SDA e SCL trocados aparece %s: fios invertidos" % [hex(a) for a in trocado])
resultados.append(mede_spo2())
print("== %s ==" % ("MAX30102 OK" if all(resultados) else "MAX30102 FALHOU"))
