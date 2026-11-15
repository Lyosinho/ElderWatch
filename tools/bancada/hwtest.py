import time
from machine import I2C, Pin
import sensores as s

falhas = []


def check(ok, msg, dica=""):
    print(("[ OK ]  " if ok else "[FALHA] ") + msg)
    if not ok:
        falhas.append(msg)
        if dica:
            print("        -> " + dica)


def nivel(pino, pull):
    p = Pin(pino, Pin.IN, pull)
    time.sleep_ms(5)
    return p.value()


def estresse(addr, reg, n=300):
    erros = 0
    for k in range(n):
        v = (k * 37 + 0x5A) & 0xFF
        try:
            s.w(addr, reg, v)
            erros += s.r(addr, reg) != v
        except OSError:
            erros += 1
    s.w(addr, reg, 0)
    return erros


def media_adxl(n):
    soma = [0, 0, 0]
    for _ in range(n):
        for k, v in enumerate(s.adxl_ler()):
            soma[k] += v
    return [v / n for v in soma]


def teste_i2c():
    for nome, pino in (("SDA", s.SDA), ("SCL", s.SCL)):
        check(nivel(pino, Pin.PULL_DOWN) == 1, "%s (GPIO%d) em repouso no nivel alto" % (nome, pino),
              "sem pull-up ou linha em curto com GND")
    for freq in (100000, 400000):
        s.barramento(freq)
        vistos = {}
        for _ in range(20):
            for a in s.i2c.scan():
                vistos[a] = vistos.get(a, 0) + 1
        lista = ", ".join("0x%02X x%d" % kv for kv in sorted(vistos.items())) or "nada"
        check(vistos.get(s.ADXL) == 20 and vistos.get(s.MAX) == 20,
              "scan a %d kHz, 20 vezes: %s" % (freq // 1000, lista))
        if not vistos:
            trocado = I2C(0, scl=Pin(s.SDA), sda=Pin(s.SCL), freq=100000).scan()
            if trocado:
                print("        -> com SDA e SCL trocados aparece %s: fios invertidos" % [hex(a) for a in trocado])
            return
        erros = sum(estresse(a, reg) for a, reg in ((s.ADXL, s.ADXL_OFSX), (s.MAX, s.MAX_LED_RED)) if a in vistos)
        check(erros == 0, "escrita+leitura conferida 300x por chip a %d kHz: %d erros" % (freq // 1000, erros),
              "barramento instavel: pull-up do MAX30102 em 1,8 V?")


def teste_adxl345():
    s.barramento()
    devid = s.r(s.ADXL, s.ADXL_DEVID)
    check(devid == 0xE5, "DEVID 0x%02X (esperado 0xE5)" % devid)
    s.adxl_config()
    media_adxl(5)
    g = media_adxl(50)
    modulo = sum(v * v for v in g) ** 0.5
    check(0.8 < modulo < 1.2, "parado: X %+.2f  Y %+.2f  Z %+.2f g, modulo %.2f g" % (g[0], g[1], g[2], modulo),
          "esperado ~1 g, a gravidade")
    s.w(s.ADXL, s.ADXL_DATA_FORMAT, s.ADXL_FULL_RES_16G | s.ADXL_SELF_TEST)
    media_adxl(5)
    st = media_adxl(50)
    s.w(s.ADXL, s.ADXL_DATA_FORMAT, s.ADXL_FULL_RES_16G)
    d = [st[k] - g[k] for k in range(3)]
    check(0.2 < d[0] < 4 and -4 < d[1] < -0.2 and 0.3 < d[2] < 5.5,
          "autoteste: dX %+.2f  dY %+.2f  dZ %+.2f g" % (d[0], d[1], d[2]), "deixe a placa parada e rode de novo")
    s.w(s.ADXL, s.ADXL_INT_ENABLE, 0)
    baixo = nivel(s.PINO_INT1, Pin.PULL_UP) == 0
    s.w(s.ADXL, s.ADXL_INT_ENABLE, s.ADXL_DATA_READY)
    time.sleep_ms(30)
    alto = nivel(s.PINO_INT1, Pin.PULL_DOWN) == 1
    s.w(s.ADXL, s.ADXL_INT_ENABLE, 0)
    check(baixo and alto, "INT1 -> GPIO3 segue o ADXL (baixo %s, alto %s)" % (baixo, alto),
          "fio do INT1 solto ou em outro pino")


def teste_max30102():
    s.barramento()
    part = s.r(s.MAX, s.MAX_PART_ID)
    check(part == 0x15, "PART_ID 0x%02X (esperado 0x15), REV_ID 0x%02X" % (part, s.r(s.MAX, s.MAX_REV_ID)))
    s.max_config()
    temp = s.max_temperatura()
    check(10 < temp < 50, "temperatura do chip %.1f C" % temp)
    s.max_zerar_fifo()
    amostras = []
    t0 = time.ticks_ms()
    while time.ticks_diff(time.ticks_ms(), t0) < 1000:
        amostras += s.max_ler()
        time.sleep_ms(50)
    s.max_desligar()
    n = max(len(amostras), 1)
    check(80 <= len(amostras) <= 120, "%d amostras em 1 s (esperado ~100); sem dedo: IR %d, vermelho %d"
          % (len(amostras), sum(a[1] for a in amostras) // n, sum(a[0] for a in amostras) // n))


def teste_ttp223():
    alto, baixo = nivel(s.PINO_TOQUE, Pin.PULL_UP), nivel(s.PINO_TOQUE, Pin.PULL_DOWN)
    if alto != baixo:
        check(False, "GPIO0 flutuando", "fio do I/O solto ou TTP223 sem VCC/GND")
        return
    check(alto == 0, "I/O -> GPIO0 ligado, sem toque = %d" % alto,
          "1 sem toque: dedo encostado, ilha A fechada, ou calibrou com dedo (tire e ponha o USB)")


for teste in (teste_i2c, teste_adxl345, teste_max30102, teste_ttp223):
    print("== %s ==" % teste.__name__[6:])
    try:
        teste()
    except OSError as e:
        check(False, "interrompido: %s" % e)
print("== %s ==" % ("TUDO OK" if not falhas else "%d FALHA(S)" % len(falhas)))
