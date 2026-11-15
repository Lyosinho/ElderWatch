import time
import sensores as s

FS = 100
LIMIAR_DEDO = 30000
JANELA_MS = 45000
SEGUNDOS_GRAVACAO = 9


def bpm(ir):
    soma = sum(ir[:FS])
    ac = []
    for i in range(FS, len(ir)):
        soma += ir[i] - ir[i - FS]
        ac.append(ir[i - FS // 2] - soma / FS)
    suave = [sum(ac[i:i + 5]) / 5 for i in range(len(ac) - 4)]
    histerese = 0.3 * (sum(x * x for x in suave) / len(suave)) ** 0.5
    batidas, abaixo = [], False
    for i, x in enumerate(suave):
        if x < -histerese:
            abaixo = True
        elif x > histerese and abaixo:
            abaixo = False
            batidas.append(i)
    if len(batidas) < 4:
        return None
    intervalos = sorted(batidas[k + 1] - batidas[k] for k in range(len(batidas) - 1))
    valor = 60 * FS / intervalos[len(intervalos) // 2]
    return round(valor) if 40 <= valor <= 180 else None


s.barramento()
s.max_config()
print("Coloque o dedo no sensor e segure parado...")
t0 = time.ticks_ms()
gravacao, pulso, ir_min, ir_max = None, None, s.MAX_18BIT, 0
while time.ticks_diff(time.ticks_ms(), t0) < JANELA_MS and pulso is None:
    for _, ir in s.max_ler():
        ir_min, ir_max = min(ir_min, ir), max(ir_max, ir)
        if ir < LIMIAR_DEDO:
            if gravacao:
                print("dedo saiu, recomecando")
            gravacao = None
            continue
        if gravacao is None:
            gravacao = []
            print("dedo detectado (IR %d), medindo..." % ir)
        gravacao.append(ir)
        if len(gravacao) >= SEGUNDOS_GRAVACAO * FS:
            pulso = bpm(gravacao[FS:])
            if pulso is None:
                print("sinal instavel, segure parado; medindo de novo")
                gravacao = None
            break
    time.sleep_ms(20)
s.max_desligar()
print("IR sem dedo ~%d, com dedo ate %d" % (ir_min, ir_max))
print("batimento: %s" % ("%d bpm" % pulso if pulso else "sem leitura"))
