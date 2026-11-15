"""Passa uma gravacao crua (linhas p/a/t/b/s) pelo registrar_linha do monitor, igual ao vivo, e resume a pagina."""
import collections, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import monitor

t = monitor.Transmissao()
estados, mostrados, p = collections.Counter(), [], 0
for linha in open(sys.argv[1], encoding="utf-8"):
    monitor.registrar_linha(t, linha.strip())
    if linha.startswith("p,"):
        p += 1
        if p % 5 == 0:
            estados[t.estado] += 1
            if t.bpm:
                mostrados.append((round(p / monitor.FS), t.bpm, t.oxigenacao.spo2))
total = sum(estados.values())
print("estado:", {k: "%.0f%%" % (100 * v / total) for k, v in estados.items()})
print("(s, bpm, spo2) mostrados:", sorted(set(mostrados))[:30])
print("ritmo:", t.resumo_ritmo.get("classe"), "com", t.resumo_ritmo.get("batidas"), "intervalos")
