"""Replays a /dados recording and measures the template's asymmetry (mean after the peak - mean before it).

At each quality evaluation it logs the time, the shape score, whether the gate is open, and the asymmetry.
"""
import json, os, statistics, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import monitor

JANELA = int(0.15 * monitor.FS)


def assimetria(formatos):
    colunas = {}
    for f in formatos:
        for d, v in f.items():
            colunas.setdefault(d, []).append(v)
    molde = {d: statistics.fmean(v) for d, v in colunas.items() if len(v) >= 2}
    antes = [molde[d] for d in range(-JANELA, 0) if d in molde]
    depois = [molde[d] for d in range(1, JANELA + 1) if d in molde]
    if len(antes) < JANELA // 2 or len(depois) < JANELA // 2:
        return None
    return statistics.fmean(depois) - statistics.fmean(antes)


for caminho in sys.argv[1:]:
    eventos = json.load(open(caminho, encoding="utf-8"))
    t = monitor.Transmissao()
    registro = []
    original = t.qualidade._avaliar

    def avaliar(pico, proximo, q=t.qualidade, original=original):
        antes = len(q.notas)
        original(pico, proximo)
        if len(q.notas) > antes or q.notas.maxlen == len(q.notas):
            registro.append((round(pico / monitor.FS, 1), round(q.notas[-1], 2) if q.notas else None, q.boa,
                             assimetria(q.formatos)))

    t.qualidade._avaliar = avaliar
    for e in eventos:
        for valor in e["ir"]:
            t.amostra(valor, valor)
        for ms, x, y, z in e["acel"]:
            t.aceleracao(ms, x, y, z)
    print("==", caminho.split("/")[-1])
    for tempo, nota, boa, assim in registro:
        print("  %5.1fs nota %s %s assimetria %s" % (tempo, nota, "BOA " if boa else "ruim", None if assim is None else round(assim, 2)))
