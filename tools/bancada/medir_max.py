from machine import ADC, Pin

PINO_VIN, PINO_SDA_ADC = 35, 34


def volts(pino, n=64):
    adc = ADC(Pin(pino), atten=ADC.ATTN_11DB)
    return sum(adc.read_uv() for _ in range(n)) / n / 1000000


# Sem pull nas linhas I2C: assim o SDA mostra so o trilho de 1,8 V do modulo, pelo pull-up de 4,7k dele.
# O INT nao serve para isso: depois de ligar, ele fica em 0 ate o registrador 0x00 ser lido.
Pin(21, Pin.IN)
Pin(22, Pin.IN)
print("VIN no pino do MAX:                    %.2f V (esperado ~3,3; o ADC satura perto de 3,1)" % volts(PINO_VIN))
print("linha SDA = trilho de 1,8 V do modulo: %.2f V (modulo bom ~1,8; trilho morto ~0)" % volts(PINO_SDA_ADC))
