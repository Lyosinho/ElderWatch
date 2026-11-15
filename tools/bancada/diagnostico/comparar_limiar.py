import collections, json, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import monitor

eventos = json.load(open(sys.argv[1], encoding="utf-8"))
for limiar in (0.02, 0.015, 0.012, 0.010):
    monitor.LIMIAR_PPG = limiar
    t = monitor.Transmissao()
    fila = t.entrar()
    estados, intervalos = collections.Counter(), []
    for e in eventos:
        for valor in e["ir"]:
            t.amostra(valor, valor)
        for ms, x, y, z in e["acel"]:
            t.aceleracao(ms, x, y, z)
        while not fila.empty():
            fila.get()
        estados[t.estado] += 1
    ibis = t.ritmo.intervalos if hasattr(t.ritmo, "intervalos") else []
    total = sum(estados.values())
    print("limiar %.3f g: medindo %3.0f%%  intervalos no ritmo %d  menor %.2f  maior %.2f" % (
        limiar, 100 * estados["medindo"] / total, len(ibis), min(ibis or [0]), max(ibis or [0])))
