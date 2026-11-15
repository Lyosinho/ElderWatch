import time
from machine import Pin
import sensores as s

SOS_SEGURANDO_MS = 3000  # segurar o botao 3 s pede socorro; um toque sem querer nao dispara
VIBRACAO_SOS = ((0, 1), (400, 0), (600, 1), (1000, 0), (1200, 1), (1600, 0))  # (ms, motor): tres pulsos de 0,4 s


def botao_ligado():
    """O TTP223 empurra a linha (0 solto, 1 tocando), entao ela le igual com pull-up e pull-down; sem ele, segue o pull.

    So vale no C3: na DevKit o GPIO0 e o botao BOOT, com pull-up externo, e pareceria um toque sem fim.
    """
    leituras = []
    for pull in (Pin.PULL_UP, Pin.PULL_DOWN):
        pino = Pin(s.PINO_TOQUE, Pin.IN, pull)
        time.sleep_ms(5)
        leituras.append(pino.value())
    return s.PLACA_C3 and leituras[0] == leituras[1]


def tentar_max(acao, *argumentos):
    """Com o MAX30102 solto o I2C dele da ENODEV; ignorar a falha mantem o botao e o motor do SOS funcionando sem ele."""
    try:
        acao(*argumentos)
    except OSError:
        pass


def publicar_pulso(enviar):
    for vermelho, infra in s.max_ler():
        enviar("p,%d,%d" % (vermelho, infra))


def publicar_temperatura(enviar):
    enviar("t,%.2f" % s.max_temperatura())


def publicar_botao(enviar, botao, estado):
    """Repete o estado do botao: pelo Wi-Fi o PC costuma conectar depois do primeiro aviso, que se perde."""
    if botao:
        enviar("b,%d" % estado)


def agendar(padrao):
    """Converte o padrao de vibracao em horarios; o laco liga e desliga o motor sem parar de ler os sensores."""
    agora = time.ticks_ms()
    return [(time.ticks_add(agora, ms), valor) for ms, valor in padrao]


class Sensores:
    """Pulso, movimento, botao e motor; cada passo() le tudo uma vez e deve se repetir a cada ~20 ms.

    Cada leitura sai como uma linha de texto pelo enviar(): print pelo cabo USB, ou a rede no main.py.
    """

    def __init__(self, enviar):
        self.enviar = enviar
        s.barramento()
        tentar_max(s.max_config)
        try:
            s.adxl_config()
            self.tem_acelerometro = True
        except OSError:  # a DevKit de teste so tem o MAX30102
            self.tem_acelerometro = False
        self.botao = Pin(s.PINO_TOQUE, Pin.IN) if botao_ligado() else None
        self.motor = Pin(s.PINO_MOTOR, Pin.OUT, value=0) if s.PINO_MOTOR is not None else None
        self.estado_botao, self.tocando_desde, self.vibracao = None, None, []
        self.proxima_temperatura = time.ticks_ms()

    def passo(self):
        enviar = self.enviar
        tentar_max(publicar_pulso, enviar)
        if self.tem_acelerometro:
            x, y, z = s.adxl_ler()
            enviar("a,%d,%d,%d,%d" % (time.ticks_ms(), x * 1000, y * 1000, z * 1000))
        if self.botao and self.botao.value() != self.estado_botao:
            self.estado_botao = self.botao.value()
            self.tocando_desde = time.ticks_ms() if self.estado_botao else None
            enviar("b,%d" % self.estado_botao)
        if self.tocando_desde is not None and time.ticks_diff(time.ticks_ms(), self.tocando_desde) >= SOS_SEGURANDO_MS:
            self.tocando_desde = None  # um SOS por toque
            enviar("s,1")
            self.vibracao = agendar(VIBRACAO_SOS) if self.motor else []
        while self.vibracao and time.ticks_diff(time.ticks_ms(), self.vibracao[0][0]) >= 0:
            self.motor.value(self.vibracao.pop(0)[1])
        if time.ticks_diff(time.ticks_ms(), self.proxima_temperatura) >= 0:
            tentar_max(publicar_temperatura, enviar)
            publicar_botao(enviar, self.botao, self.estado_botao)
            self.proxima_temperatura = time.ticks_add(time.ticks_ms(), 5000)


def rodar(enviar=print):
    sensores = Sensores(enviar)
    while True:
        sensores.passo()
        time.sleep_ms(20)


if __name__ == "__main__":  # rodando pelo cabo: mpremote run stream_sensores.py
    rodar()
