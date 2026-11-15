import time
from machine import Pin
import sensores as s


def linha_presa(pino):
    p = Pin(pino, Pin.IN, Pin.PULL_UP)
    time.sleep_ms(5)
    return p.value() == 0


def medir(t0):
    presas = [nome for nome, pino in (("SDA", s.SDA), ("SCL", s.SCL)) if linha_presa(pino)]
    try:
        scan = ", ".join("0x%02X" % a for a in s.barramento(100000).scan()) or "no devices"
    except OSError:
        scan = "bus error"
    try:
        part = "PART_ID 0x%02X" % s.r(s.MAX, s.MAX_PART_ID)
    except OSError:
        part = "NO RESPONSE"
    linhas = "%s held LOW by the module" % "/".join(presas) if presas else "bus lines OK"
    print("[%4ds] I2C scan: %-10s | MAX30102 @0x57: %-12s | %s" % (time.time() - t0, scan, part, linhas))


if __name__ == "__main__":
    print("MAX30102 test on ESP32 - I2C SDA=GPIO%d, SCL=GPIO%d - wired VIN, GND, SDA, SCL" % (s.SDA, s.SCL))
    print("A working MAX30102 answers at I2C address 0x57 with PART_ID 0x15")
    print()
    t0 = time.time()
    while True:
        medir(t0)
        time.sleep(1)
