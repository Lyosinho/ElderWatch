"""Batimento ao vivo: le o relogio e mostra pulso, oxigenacao, ritmo e movimento em ao-vivo.html.

Pelo cabo, roda stream_sensores.py na ESP; com --wifi, conecta no main.py da placa (relogio na bateria).

Uso: python monitor.py [PORTA | --wifi [ENDERECO]] [--simular] [--sem-navegador]
"""
import http.server
import json
import math
import pathlib
import queue
import random
import socket
import statistics
import subprocess
import sys
import threading
import time
import webbrowser
from collections import defaultdict, deque

from serial.tools import list_ports

AQUI = pathlib.Path(__file__).resolve().parent
PAINEL = AQUI.parent / "elderwatch-panel"
PORTA_HTTP = 8765
VIDS_ESP = {0x1A86, 0x303A, 0x10C4}  # CH340 da DevKit, USB nativo do C3, CP210x
ENDERECO_RELOGIO, PORTA_RELOGIO = "elderwatch.local", 8766  # nome e porta do main.py da placa

FS = 105  # o MAX30102 do relogio entrega 105,2 amostras/s no modo "100" (medido pelo relogio da ESP em 2026-10-22)
LIMIAR_DEDO = 30000
ACOMODAR = int(1.5 * FS)
SEM_BATIDA = int(2.5 * FS)
ESQUECER_INTERVALOS = 6 * FS
# Com o braco mexendo o sensor nao le (o movimento mexe a luz 25-80x mais que a batida): a ultima medida boa
# segue na tela, com a idade, ate 30 s sem nenhuma batida boa.
SEGURAR_BPM = 30 * FS
A_BASE = 1 - math.exp(-2 * math.pi * 0.6 / FS)
A_SUAVE = 1 - math.exp(-2 * math.pi * 4.0 / FS)
JANELA_SUBIDA = int(0.12 * FS)
REFRATARIO_MIN = int(0.2 * FS)
RECALIBRAR = 2 * FS
IBI_MIN, IBI_MAX = 0.33, 1.5
JANELA_RITMO = 64
MINIMO_RITMO = 32
# Trecho longo o bastante para pegar a assimetria do pulso (sobe rapido, desce devagar), que o ruido nao tem.
ANTES_DO_PICO, DEPOIS_DO_PICO = int(0.3 * FS), int(0.6 * FS)
MARGEM_VIZINHA = int(0.15 * FS)  # a subida da proxima batida comeca uns 0,1 s antes do pico dela
TRECHO_MINIMO = int(0.35 * FS)
ATRASO_DETECCAO = int(0.25 * FS)  # cada batida e confirmada ate ~0,2 s depois do pico
# Calibrado com gravacoes reais: batidas do dedo ~0,99, pulso no pulso 0,67-0,86, ruido ~0,55.
QUALIDADE_BOA, QUALIDADE_RUIM = 0.75, 0.6
# O pulso sobe rapido e desce devagar; ruido filtrado e alinhado no pico vira um morro simetrico que tambem se
# repete e enganava a nota. Media do molde 0,15 s depois do pico menos antes: pulso no pulso 0,4-1,4, ruido -0,4 a 0,2.
LADO_ASSIMETRIA, ASSIMETRIA_MINIMA = int(0.15 * FS), 0.3
LIMIAR_MOVIMENTO = 0.05  # g de variacao em algum eixo no ultimo segundo
# No pulso a batida e so ~0,03% da luz: parado o eixo varia 0,005-0,008 g e 0,018 g ja criou batidas falsas.
# Depois de mexer, o filtro e o detector levam uns segundos para assentar.
LIMIAR_PPG, SOSSEGO_MS = 0.015, 3000


class PassaFaixa:
    """Passa-faixa de 0,6 a 4 Hz com dois filtros de um polo: tira a linha de base e o ruido rapido.

    Devolve o sinal invertido, porque cada batida faz a luz refletida cair; invertido, a batida vira pico.
    """

    def __init__(self, inicial):
        self.base = self.suave = float(inicial)

    def __call__(self, valor):
        self.base += A_BASE * (valor - self.base)
        self.suave += A_SUAVE * (valor - self.suave)
        return self.base - self.suave


class Pulso:
    """Filtra o infravermelho e acha as batidas, uma amostra por vez.

    A batida e detectada pela subida rapida da onda (soma das inclinacoes positivas em 120 ms,
    o "slope sum function" de Zong et al.): a subida de cada batida e forte e o rebote dicrotico
    depois dela quase nao tem subida, entao ele nao vira batida falsa.
    """

    def __init__(self):
        self.n = 0
        self._zerar()

    def _zerar(self):
        self.dedo_desde = None
        self.filtro = None
        self.amp = self.onda_anterior = 0.0
        self.subidas = deque(maxlen=JANELA_SUBIDA)
        self.soma_subidas = 0.0
        self.somas_recentes = deque(maxlen=FS)
        self.somas_batidas = deque(maxlen=4)
        self.calibrado_n = 0
        self.subindo = False
        self.pico_soma = self.pico_valor = 0.0
        self.pico_n = 0
        self.ultima_n = None
        self.ibis = []
        self.rejeitadas = 0

    @property
    def estado(self):
        if self.dedo_desde is None:
            return "sem-dedo"
        if self.n - self.dedo_desde < ACOMODAR:
            return "acomodando"
        referencia = self.ultima_n if self.ultima_n is not None else self.dedo_desde + ACOMODAR
        return "instavel" if self.n - referencia > SEM_BATIDA else "medindo"

    def amostra(self, ir):
        """Devolve (onda, batida); batida e None ou (n do pico, intervalo em s ou None, aceita)."""
        self.n += 1
        if ir < LIMIAR_DEDO:
            if self.dedo_desde is not None:
                self._zerar()
            return 0.0, None
        if self.dedo_desde is None:
            self.dedo_desde = self.n
            self.filtro = PassaFaixa(ir)
        onda = self.filtro(ir)
        if len(self.subidas) == JANELA_SUBIDA:
            self.soma_subidas -= self.subidas[0]
        subida = max(onda - self.onda_anterior, 0.0)
        self.subidas.append(subida)
        self.soma_subidas += subida
        self.somas_recentes.append(self.soma_subidas)
        self.onda_anterior = onda
        desde = self.n - self.dedo_desde
        if desde < ACOMODAR:
            return onda, None
        if desde == ACOMODAR or self.n - max(self.ultima_n or 0, self.calibrado_n) > RECALIBRAR:
            # No comeco, ou sem batida ha 2 s (o sinal enfraqueceu): o limiar volta a sair do sinal atual.
            self.amp, self.calibrado_n = max(self.somas_recentes), self.n
            self.somas_batidas.clear()
        if self.ultima_n is not None and self.n - self.ultima_n > ESQUECER_INTERVALOS:
            self.esquecer_intervalos()
        return onda, self._detectar(onda)

    def esquecer_intervalos(self):
        self.ibis = []

    def _limiar(self):
        if self.somas_batidas:
            return 0.6 * statistics.median(self.somas_batidas)
        return 0.5 * self.amp

    def _refratario(self):
        if not self.ibis:
            return REFRATARIO_MIN
        # 40% do intervalo mediano barra o rebote sem travar em metade do pulso se uma batida escapar.
        return max(REFRATARIO_MIN, 0.4 * statistics.median(self.ibis) * FS)

    def _detectar(self, onda):
        if not self.subindo:
            livre = self.ultima_n is None or self.n - self.ultima_n > self._refratario()
            if livre and self.soma_subidas > self._limiar():
                self.subindo = True
                self.pico_soma, self.pico_valor, self.pico_n = self.soma_subidas, onda, self.n
            return None
        self.pico_soma = max(self.pico_soma, self.soma_subidas)
        if onda > self.pico_valor:
            self.pico_valor, self.pico_n = onda, self.n
        if self.soma_subidas > 0.3 * self.pico_soma:
            return None
        self.subindo = False
        return self._batida()

    def _batida(self):
        self.somas_batidas.append(self.pico_soma)
        anterior, self.ultima_n = self.ultima_n, self.pico_n
        if anterior is None:
            return self.pico_n, None, True
        ibi = (self.pico_n - anterior) / FS
        aceita = IBI_MIN <= ibi <= IBI_MAX and self._no_ritmo(ibi)
        if aceita:
            self.ibis = (self.ibis + [ibi])[-8:]
        return self.pico_n, round(ibi, 3), aceita

    def _no_ritmo(self, ibi):
        if len(self.ibis) < 4:
            return True
        mediana = statistics.median(self.ibis)
        if abs(ibi - mediana) <= 0.35 * mediana:
            self.rejeitadas = 0
            return True
        self.rejeitadas += 1
        if self.rejeitadas >= 3:  # o ritmo mudou de verdade; recomeca a partir daqui
            self.ibis, self.rejeitadas = [], 0
            return True
        return False


class Frequencia:
    """Bpm das batidas boas (formato de pulso e braco parado). Se a leitura para, o valor segue ate SEGURAR_BPM."""

    def __init__(self):
        self.zerar()

    def zerar(self):
        self.ibis = deque(maxlen=8)
        self.ultima_n = None

    def batida(self, n, intervalo):
        self.ibis.append(intervalo)
        self.ultima_n = n

    def bpm(self, n):
        if len(self.ibis) < 3 or n - self.ultima_n > SEGURAR_BPM:
            return None
        return round(60 / statistics.median(self.ibis))

    def idade(self, n):
        """Segundos desde a ultima batida boa: perto de 0 e leitura ao vivo; mais que isso, a ultima medida."""
        return int((n - self.ultima_n) / FS)


def padronizar(trecho):
    media = statistics.fmean(trecho)
    desvio = statistics.pstdev(trecho)
    return [(v - media) / desvio for v in trecho] if desvio else None


class Qualidade:
    """Diz se as batidas detectadas tem cara de pulso, comparando o formato de cada uma com a media das anteriores.

    Ruido vira "batida" de formato aleatorio; o pulso de verdade repete o formato (subida rapida, descida lenta)
    mesmo com o ritmo irregular. Medir a regularidade do ritmo esconderia justamente a fibrilacao. Pelo mesmo
    motivo, o trecho de cada batida e cortado antes das batidas vizinhas, que na arritmia mudam de lugar.
    """

    def __init__(self):
        self.ondas = deque(maxlen=3 * FS)
        self.zerar()

    def zerar(self):
        self.ondas.clear()
        self.formatos = deque(maxlen=8)
        self.notas = deque(maxlen=6)
        self.pendentes = deque()
        self.anterior = None
        self.boa = False

    def amostra(self, n, onda):
        self.ondas.append((n, onda))
        # cada batida e avaliada quando o trecho depois do pico ja chegou e a batida seguinte ja seria conhecida
        while self.pendentes and n >= self.pendentes[0] + DEPOIS_DO_PICO + ATRASO_DETECCAO:
            pico = self.pendentes.popleft()
            self._avaliar(pico, self.pendentes[0] if self.pendentes else None)

    def batida(self, pico_n):
        self.pendentes.append(pico_n)

    def _trecho(self, pico, proximo):
        """Formato da batida (deslocamento em relacao ao pico -> valor padronizado), sem as batidas vizinhas."""
        inicio, fim = -ANTES_DO_PICO, DEPOIS_DO_PICO
        if self.anterior is not None:
            inicio = max(inicio, self.anterior + MARGEM_VIZINHA - pico)
        if proximo is not None:
            fim = min(fim, proximo - MARGEM_VIZINHA - pico)
        trecho = {n - pico: o for n, o in self.ondas if inicio <= n - pico < fim}
        if fim - inicio < TRECHO_MINIMO or len(trecho) != fim - inicio:
            return None
        valores = padronizar(list(trecho.values()))
        return dict(zip(trecho, valores)) if valores else None

    def _colunas(self):
        """Valores dos formatos guardados, agrupados pelo deslocamento em relacao ao pico."""
        colunas = defaultdict(list)
        for antigo in self.formatos:
            for deslocamento, valor in antigo.items():
                colunas[deslocamento].append(valor)
        return colunas

    def _assimetria(self):
        """Media do molde logo depois do pico menos a media logo antes; o pulso de verdade da positivo."""
        colunas = self._colunas()
        lados = [[statistics.fmean(colunas[d]) for d in faixa if len(colunas[d]) >= 2]
                 for faixa in (range(-LADO_ASSIMETRIA, 0), range(1, LADO_ASSIMETRIA + 1))]
        if not all(lados):
            return 0.0
        antes, depois = lados
        return statistics.fmean(depois) - statistics.fmean(antes)

    def _nota(self, formato):
        """Correlacao do formato com a media dos anteriores, nos deslocamentos que os dois tem."""
        colunas = self._colunas()
        comuns = [d for d in formato if len(colunas.get(d, ())) >= 2]
        if len(comuns) < TRECHO_MINIMO:
            return None
        deste = padronizar([formato[d] for d in comuns])
        molde = padronizar([statistics.fmean(colunas[d]) for d in comuns])
        if not deste or not molde:
            return None
        return statistics.fmean(a * b for a, b in zip(deste, molde))

    def _avaliar(self, pico, proximo):
        formato = self._trecho(pico, proximo)
        self.anterior = pico
        if formato is None:
            return
        if len(self.formatos) < 3:
            self.formatos.append(formato)
            return
        nota = self._nota(formato)
        if nota is None:
            return
        self.notas.append(nota)
        if nota >= QUALIDADE_RUIM:
            self.formatos.append(formato)
        mediana = statistics.median(self.notas)
        formato_de_pulso = self._assimetria() >= ASSIMETRIA_MINIMA
        if mediana >= QUALIDADE_BOA and formato_de_pulso:
            self.boa = True
        elif mediana < QUALIDADE_RUIM or not formato_de_pulso:
            self.boa = False
        if len(self.notas) == self.notas.maxlen and max(self.notas) < QUALIDADE_RUIM:
            # o molde e de uma fase ruim (encostou mal no comeco): recomeca com as proximas batidas
            self.formatos.clear()
            self.notas.clear()


def spo2_maxim(razao):
    """Curva empirica da referencia da Maxim para o MAX30102 (MAXREFDES117), sem calibracao propria."""
    return -45.060 * razao * razao + 30.354 * razao + 94.845


def pulsatil(filtrado, bruto):
    """Quanto da luz pulsa no ciclo: RMS da parte filtrada (sem a reta do comeco ao fim) sobre a media bruta."""
    ultimo = len(filtrado) - 1
    resto = [v - (filtrado[0] + (filtrado[-1] - filtrado[0]) * k / ultimo) for k, v in enumerate(filtrado)]
    return math.sqrt(statistics.fmean(v * v for v in resto)) / statistics.fmean(bruto)


class Oxigenacao:
    """SpO2 pela razao das razoes: (AC/DC do vermelho) / (AC/DC do infravermelho), batida a batida.

    As duas luzes passam pelo mesmo filtro, entao a atenuacao dele se cancela na razao.
    """

    def __init__(self):
        self.amostras = deque(maxlen=3 * FS)
        self.zerar()

    def zerar(self):
        self.amostras.clear()
        self.filtros = None
        self.razoes = deque(maxlen=5)
        self.ultimo_pico = None
        self.spo2 = None

    def amostra(self, n, vermelho, infra):
        if self.filtros is None:
            self.filtros = PassaFaixa(vermelho), PassaFaixa(infra)
        self.amostras.append((n, self.filtros[0](vermelho), self.filtros[1](infra), vermelho, infra))

    def batida(self, pico_n):
        anterior, self.ultimo_pico = self.ultimo_pico, pico_n
        if anterior is None:
            return
        if not IBI_MIN * FS <= pico_n - anterior <= IBI_MAX * FS:
            return  # o ciclo nao e de uma batida so (uma batida ruim foi descartada no meio)
        ciclo = [a for a in self.amostras if anterior <= a[0] <= pico_n]
        infra = pulsatil([a[2] for a in ciclo], [a[4] for a in ciclo])
        if not infra:
            return
        razao = pulsatil([a[1] for a in ciclo], [a[3] for a in ciclo]) / infra
        if not 0.2 <= razao <= 1.6:
            return
        self.razoes.append(razao)
        if len(self.razoes) >= 3:  # no pulso um ciclo sozinho pode dar qualquer valor
            self.spo2 = round(min(100.0, spo2_maxim(statistics.median(self.razoes))))


def pontos_de_virada(valores):
    return sum(1 for a, b, c in zip(valores, valores[1:], valores[2:]) if (b - a) * (b - c) > 0)


def entropia(valores, cortar):
    """Entropia de Shannon do histograma em 16 faixas, sem os extremos: 0 = todos iguais, 1 = bem espalhados."""
    ordenados = sorted(valores)[cortar:len(valores) - cortar]
    menor, maior = ordenados[0], ordenados[-1]
    if maior == menor:
        return 0.0
    contagem = [0] * 16
    for valor in ordenados:
        contagem[min(15, int((valor - menor) / (maior - menor) * 16))] += 1
    total = len(ordenados)
    return -sum(c / total * math.log(c / total) for c in contagem if c) / math.log(16)


def entropia_amostral(valores, m=2, tolerancia=0.2):
    """Sample entropy: baixa quando os intervalos seguem um padrao (a respiracao), alta quando sao aleatorios."""
    r = tolerancia * statistics.pstdev(valores)

    def parecidos(tamanho):
        moldes = [valores[i:i + tamanho] for i in range(len(valores) - m)]
        return sum(1 for i, a in enumerate(moldes) for b in moldes[i + 1:]
                   if max(abs(x - y) for x, y in zip(a, b)) <= r)

    maiores, menores = parecidos(m + 1), parecidos(m)
    if not maiores or not menores:
        return math.inf  # nenhuma repeticao: tao aleatorio quanto da para medir com essa janela
    return -math.log(maiores / menores)


def fora_do_ritmo(intervalos):
    """Indices de batida antecipada (intervalo curto seguido de pausa) ou de pausa longa (batida que nao veio)."""
    marcados = []
    for i, intervalo in enumerate(intervalos):
        vizinhos = intervalos[max(0, i - 5):i] + intervalos[i + 2:i + 7]
        if len(vizinhos) < 4:
            continue
        local = statistics.median(vizinhos)
        antecipada = i + 1 < len(intervalos) and intervalo < 0.8 * local and intervalos[i + 1] > 1.1 * local
        if antecipada or intervalo > 1.6 * local:
            marcados.append(i)
    return marcados


def faixa_de_frequencia(bpm):
    if bpm is None:
        return None
    if bpm < 50:
        return "baixa"
    if bpm > 100:
        return "alta"
    return None


class Ritmo:
    """Triagem de arritmia pelos intervalos entre batidas; nao e diagnostico (isso so com eletrocardiograma).

    O ritmo irregular segue o criterio de fibrilacao atrial de Dash et al. (2009): variacao batida a batida
    alta (RMSSD/media >= 0,1), intervalos oscilando ao acaso (pontos de virada entre 54% e 77%) e espalhados
    (entropia >= 0,7). Com o pulso lento, a respiracao tambem passa nesses tres, porque cada respiracao dura
    so umas 3 batidas; por isso o ritmo tambem precisa ser imprevisivel (sample entropy >= 1,0), o que a
    respiracao, que se repete, nao e.
    """

    def __init__(self):
        self.intervalos = deque(maxlen=JANELA_RITMO)

    def zerar(self):
        self.intervalos.clear()

    def batida(self, intervalo):
        if intervalo is not None and 0.3 <= intervalo <= 3.0:
            self.intervalos.append(intervalo)

    def resumo(self, bpm):
        intervalos = list(self.intervalos)
        resumo = {"batidas": len(intervalos), "minimo": MINIMO_RITMO, "frequencia": faixa_de_frequencia(bpm),
                  "intervalos": [round(v, 3) for v in intervalos], "marcados": []}
        if len(intervalos) < MINIMO_RITMO:
            return {**resumo, "classe": "coletando"}
        media = statistics.fmean(intervalos)
        variacao = math.sqrt(statistics.fmean((b - a) ** 2 for a, b in zip(intervalos, intervalos[1:]))) / media
        virada = pontos_de_virada(intervalos) / len(intervalos)
        marcados = fora_do_ritmo(intervalos)
        imprevisivel = entropia_amostral(intervalos) >= 1.0
        resumo.update(rmssd_ms=round(variacao * media * 1000), marcados=marcados,
                      respiracao=variacao >= 0.05 and not imprevisivel)
        espalhados = entropia(intervalos, len(intervalos) // 16) >= 0.7
        if variacao >= 0.1 and 0.54 <= virada <= 0.77 and espalhados and imprevisivel:
            return {**resumo, "classe": "irregular"}
        return {**resumo, "classe": "fora" if marcados else "regular"}


def variacao(amostras):
    """Maior desvio padrao (g) entre os eixos de amostras (ms, x, y, z)."""
    return max(statistics.pstdev(eixo) for eixo in zip(*(a[1:] for a in amostras)))


class Movimento:
    """Aceleracao do pulso (ADXL345): orientacao, se o braco esta parado e o maior pico dos ultimos 10 s."""

    def __init__(self):
        self.ultimo_segundo = deque()
        self.ultimos_dez = deque()
        self.agora_ms = self.mexeu_ms = None

    def amostra(self, ms, x, y, z):
        self.ultimo_segundo.append((ms, x, y, z))
        self.ultimos_dez.append((ms, math.sqrt(x * x + y * y + z * z)))
        while ms - self.ultimo_segundo[0][0] > 1000:
            self.ultimo_segundo.popleft()
        while ms - self.ultimos_dez[0][0] > 10000:
            self.ultimos_dez.popleft()
        self.agora_ms = ms
        if variacao(self.ultimo_segundo) >= LIMIAR_PPG:
            self.mexeu_ms = ms

    @property
    def assentando(self):
        """Mexeu ha menos de SOSSEGO_MS: as batidas desse trecho nao sao confiaveis."""
        return self.mexeu_ms is not None and self.agora_ms - self.mexeu_ms < SOSSEGO_MS

    def resumo(self):
        # A pagina le daqui enquanto a thread do relogio mexe nas filas; tuple() copia sem soltar o GIL no meio.
        ultimo_segundo, ultimos_dez = tuple(self.ultimo_segundo), tuple(self.ultimos_dez)
        if not ultimo_segundo:
            return None
        _, x, y, z = ultimo_segundo[-1]
        return {"x": round(x, 2), "y": round(y, 2), "z": round(z, 2),
                "mexendo": variacao(ultimo_segundo) >= LIMIAR_MOVIMENTO, "assentando": self.assentando,
                "pico": round(max(modulo for _, modulo in ultimos_dez), 2)}


class Botao:
    """Botao de toque (TTP223): se esta tocando, quantos toques teve e a hora do ultimo SOS.

    Quem decide o SOS (segurar 3 s) e vibra o motor e a placa, como no relogio de verdade; aqui so se registra.
    """

    def __init__(self):
        self.ligado = self.tocando = False
        self.toques = 0
        self.desde = 0.0
        self.sos = None

    def mudou(self, tocando):
        self.ligado = True
        if tocando and not self.tocando:
            self.toques += 1
            self.desde = time.monotonic()
        self.tocando = tocando

    def sos_acionado(self):
        self.sos = time.strftime("%H:%M:%S")

    def resumo(self):
        return {"ligado": self.ligado, "tocando": self.tocando, "toques": self.toques, "sos": self.sos,
                "segurando": round(time.monotonic() - self.desde, 1) if self.tocando else None}


class Transmissao:
    """Processa cada amostra e repassa para as abas abertas."""

    def __init__(self):
        self.pulso = Pulso()
        self.qualidade = Qualidade()
        self.oxigenacao = Oxigenacao()
        self.ritmo = Ritmo()
        self.movimento = Movimento()
        self.botao = Botao()
        self.frequencia = Frequencia()
        self.resumo_ritmo = self.ritmo.resumo(None)
        self.anterior_boa = False
        self.temperatura = None
        self._filas = []
        self._trava = threading.Lock()

    @property
    def sinal_bom(self):
        return self.qualidade.boa and not self.movimento.assentando

    @property
    def estado(self):
        estado = self.pulso.estado
        if estado in ("medindo", "instavel") and not self.sinal_bom:
            return "sinal-fraco"
        return estado

    @property
    def bpm(self):
        return self.frequencia.bpm(self.pulso.n)

    def entrar(self):
        fila = queue.SimpleQueue()
        with self._trava:
            self._filas.append(fila)
        return fila

    def sair(self, fila):
        with self._trava:
            self._filas.remove(fila)

    def amostra(self, vermelho, ir):
        onda, batida = self.pulso.amostra(ir)
        if self.pulso.dedo_desde is None:
            self.oxigenacao.zerar()
            self.qualidade.zerar()
            self.frequencia.zerar()
            self.anterior_boa = False
            if self.ritmo.intervalos:
                self.ritmo.zerar()
                self.resumo_ritmo = self.ritmo.resumo(None)
        else:
            self.oxigenacao.amostra(self.pulso.n, vermelho, ir)
            self.qualidade.amostra(self.pulso.n, onda)
        if batida:
            batida = self._registrar_batida(batida)
        self._publicar(("p", self.pulso.n, ir, round(onda, 1), batida))

    def aceleracao(self, ms, x, y, z):
        self.movimento.amostra(ms, x, y, z)
        if self.movimento.assentando:  # o refratario e o filtro de ritmo do detector partem do zero depois de mexer
            self.pulso.esquecer_intervalos()
        self._publicar(("a", ms, round(x, 3), round(y, 3), round(z, 3)))

    def _publicar(self, item):
        with self._trava:
            for fila in self._filas:
                fila.put(item)

    def _registrar_batida(self, batida):
        """Devolve a batida para a pagina, ou None quando o sinal esta fraco e a batida e ruido."""
        self.qualidade.batida(batida[0])
        anterior_boa, self.anterior_boa = self.anterior_boa, self.sinal_bom
        if not self.anterior_boa:
            return None
        self.oxigenacao.batida(batida[0])
        if not anterior_boa:  # o intervalo so vale se a batida de antes tambem era boa
            return batida
        if batida[1] is not None and batida[2]:
            self.frequencia.batida(batida[0], batida[1])
        self.ritmo.batida(batida[1])
        self.resumo_ritmo = self.ritmo.resumo(self.bpm)
        return batida


class Pagina(http.server.SimpleHTTPRequestHandler):
    transmissao = None

    def translate_path(self, path):
        self.directory = str(AQUI)
        if path.startswith("/painel/"):
            self.directory, path = str(PAINEL), path[len("/painel"):]
        return super().translate_path(path)

    def do_GET(self):
        if self.path == "/":
            self.send_response(302)
            self.send_header("Location", "/ao-vivo.html")
            self.end_headers()
            return
        if self.path != "/dados":
            super().do_GET()
            return
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        fila = self.transmissao.entrar()
        ultimo_envio = time.monotonic()
        try:
            while True:
                time.sleep(0.05)
                itens = []
                while not fila.empty():
                    itens.append(fila.get())
                if itens:
                    self.wfile.write(b"data: " + json.dumps(self._lote(itens)).encode() + b"\n\n")
                elif time.monotonic() - ultimo_envio < 1:
                    continue
                else:
                    self.wfile.write(b": aguardando\n\n")
                self.wfile.flush()
                ultimo_envio = time.monotonic()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass
        finally:
            self.transmissao.sair(fila)

    def _lote(self, itens):
        transmissao = self.transmissao
        pulso = [item[1:] for item in itens if item[0] == "p"]
        return {
            "n": pulso[0][0] if pulso else None,
            "ir": [item[1] for item in pulso],
            "onda": [item[2] for item in pulso],
            "batidas": [item[3] for item in pulso if item[3]],
            "acel": [item[1:] for item in itens if item[0] == "a"],
            "bpm": transmissao.bpm,
            "bpm_idade": transmissao.frequencia.idade(transmissao.pulso.n) if transmissao.bpm else None,
            "spo2": transmissao.oxigenacao.spo2 if transmissao.bpm else None,
            "ritmo": transmissao.resumo_ritmo,
            "estado": transmissao.estado,
            "movimento": transmissao.movimento.resumo(),
            "temperatura": transmissao.temperatura,
            "botao": transmissao.botao.resumo(),
        }

    def log_message(self, *args):
        pass


def batidas_sinteticas(bpm, ritmo, respiracao):
    """Sequencia de (intervalo ate a proxima batida em s, forca desta batida) no ritmo pedido."""
    base = 60 / bpm
    tempo, k = 0.0, 0
    while True:
        k += 1
        if ritmo == "fibrilacao":
            intervalo, forca = base * random.uniform(0.6, 1.4), random.uniform(0.6, 1.0)
        elif ritmo == "extrassistole" and k % 8 == 0:
            tempo += base * 0.65
            yield base * 0.65, 1.0
            intervalo, forca = base * 1.35, 0.7  # a batida antecipada e mais fraca e vem seguida de pausa
        else:
            intervalo = base * (1 + respiracao * math.sin(2 * math.pi * tempo / 4)) * random.uniform(0.98, 1.02)
            forca = 1.0
        tempo += intervalo
        yield intervalo, forca


def forma_do_pulso(t, dicrotica):
    """Pulso de uma batida, t segundos depois de ela comecar: subida rapida, descida lenta e a onda dicrotica."""
    largura = 0.05 if t < 0.12 else 0.15
    return math.exp(-((t - 0.12) / largura) ** 2) + dicrotica * math.exp(-((t - 0.35) / 0.07) ** 2)


def pulso_sintetico(bpm=72, dicrotica=0.35, razao=0.6, ritmo="regular", respiracao=0.05):
    """(vermelho, infravermelho) parecidos com os do dedo: 2 s sem dedo e depois batidas no ritmo pedido."""
    for _ in range(2 * FS):
        yield 300 + random.randint(-20, 20), 500 + random.randint(-20, 20)
    batidas = batidas_sinteticas(bpm, ritmo, respiracao)
    recentes, proxima, t = deque(), 0.0, 0
    while True:
        agora = t / FS
        while proxima <= agora:
            intervalo, forca = next(batidas)
            recentes.append((proxima, forca))
            proxima += intervalo
        while recentes and agora - recentes[0][0] > 1.0:
            recentes.popleft()
        pulso = sum(forca * forma_do_pulso(agora - inicio, dicrotica) for inicio, forca in recentes)
        onda_respiracao = math.sin(2 * math.pi * 0.25 * agora)
        infra = 95000 - 900 * pulso + 400 * onda_respiracao + random.gauss(0, 30)
        vermelho = 60000 - 900 * razao * 60000 / 95000 * pulso + 250 * onda_respiracao + random.gauss(0, 30)
        yield int(vermelho), int(infra)
        t += 1


def simular(transmissao):
    amostras = pulso_sintetico()
    while True:
        for _ in range(2):
            transmissao.amostra(*next(amostras))
        time.sleep(0.02)


def achar_porta():
    return next((porta.device for porta in list_ports.comports() if porta.vid in VIDS_ESP), None)


def iniciar_placa(porta):
    comando = [sys.executable, "-m", "mpremote", "connect", porta, "sleep", "2",
               "+", "cp", str(AQUI / "sensores.py"), ":",
               "+", "run", str(AQUI / "stream_sensores.py")]
    return subprocess.Popen(comando, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)


def registrar_linha(transmissao, linha):
    """Encaminha uma linha do stream_sensores.py; devolve False se nao for dado (mensagem da placa)."""
    tipo, _, resto = linha.partition(",")
    try:
        numeros = [float(campo) for campo in resto.split(",")]
    except ValueError:
        return False
    if tipo == "p" and len(numeros) == 2:
        transmissao.amostra(int(numeros[0]), int(numeros[1]))
    elif tipo == "a" and len(numeros) == 4:
        transmissao.aceleracao(int(numeros[0]), numeros[1] / 1000, numeros[2] / 1000, numeros[3] / 1000)
    elif tipo == "t" and len(numeros) == 1:
        transmissao.temperatura = round(numeros[0], 1)
    elif tipo == "b" and len(numeros) == 1:
        transmissao.botao.mudou(bool(numeros[0]))
    elif tipo == "s" and len(numeros) == 1:
        transmissao.botao.sos_acionado()
    else:
        return False
    return True


def repassar(transmissao, linhas):
    for linha in linhas:
        linha = linha.strip()
        if linha and not registrar_linha(transmissao, linha):
            print("placa:", linha)


def ler_placa(porta_fixa, transmissao):
    """Le a placa sem parar; se ela cair (cabo, reset, troca de porta), tenta de novo a cada 3 s.

    O mpremote nao e encerrado a forca quando o monitor fecha: ele sai sozinho ao perceber que ninguem
    le mais a saida dele. Mata-lo no meio da leitura travava o driver do CH340 da DevKit ate religar o USB.
    """
    while True:
        porta = porta_fixa or achar_porta()
        if porta:
            repassar(transmissao, iniciar_placa(porta).stdout)
            print("A placa em %s parou de mandar dados; tentando de novo." % porta)
        time.sleep(3)


def ler_wifi(endereco, transmissao):
    """Le o relogio na bateria pelo Wi-Fi; se a conexao cair, tenta de novo a cada 3 s.

    Sem dados por 10 s (relogio desligado ou fora do alcance), a leitura desiste e reconecta.
    """
    while True:
        try:
            with socket.create_connection((endereco, PORTA_RELOGIO), timeout=10) as conexao:
                print("Conectado ao relogio em %s." % endereco)
                repassar(transmissao, conexao.makefile(encoding="utf-8", errors="replace"))
            print("O relogio fechou a conexao; tentando de novo.")
        except OSError as erro:
            print("Sem conexao com o relogio em %s (%s); tentando de novo." % (endereco, erro))
        time.sleep(3)


def main():
    argumentos = [a for a in sys.argv[1:] if not a.startswith("--")]
    transmissao = Transmissao()
    Pagina.transmissao = transmissao
    if "--simular" in sys.argv:
        threading.Thread(target=simular, args=(transmissao,), daemon=True).start()
        origem = "um pulso simulado"
    elif "--wifi" in sys.argv:
        endereco = argumentos[0] if argumentos else ENDERECO_RELOGIO
        threading.Thread(target=ler_wifi, args=(endereco, transmissao), daemon=True).start()
        origem = "o relogio pelo Wi-Fi (%s)" % endereco
    else:
        porta_fixa = argumentos[0] if argumentos else None
        porta = porta_fixa or achar_porta()
        if not porta:
            sys.exit("Nenhuma ESP no USB. Ligue a placa ou passe a porta: python monitor.py COM15")
        threading.Thread(target=ler_placa, args=(porta_fixa, transmissao), daemon=True).start()
        origem = "a placa em %s" % porta
    servidor = http.server.ThreadingHTTPServer(("127.0.0.1", PORTA_HTTP), Pagina)
    url = "http://localhost:%d/ao-vivo.html" % PORTA_HTTP
    print("Lendo %s. Pagina: %s (Ctrl+C para sair)" % (origem, url))
    if "--sem-navegador" not in sys.argv:
        webbrowser.open(url)
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
