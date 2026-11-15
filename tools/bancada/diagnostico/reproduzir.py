"""Passa uma gravacao do /dados pelo monitor.py atual (sem placa) e resume o que a pagina mostraria."""
import collections, json, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import monitor

eventos = json.load(open(sys.argv[1], encoding="utf-8"))
t = monitor.Transmissao()
fila = t.entrar()
estados, bpms, aceitas, ms_inicio = collections.Counter(), [], [], None
for e in eventos:
    for valor in e["ir"]:
        t.amostra(valor, valor)
    for ms, x, y, z in e["acel"]:
        ms_inicio = ms_inicio or ms
        t.aceleracao(ms, x, y, z)
    while not fila.empty():
        item = fila.get()
        if item[0] == "p" and item[4]:
            aceitas.append((round(item[1] / monitor.FS, 1), item[4][1]))
    estados[t.estado] += 1
    if t.bpm:
        bpms.append((round(e["_t"]), t.bpm))
print("estado:", dict(estados))
print("bpm (t, bpm) a cada ~3 s:", bpms[::max(1, len(bpms) // 20)])
print("batidas aceitas: %d -> (s, IBI):" % len(aceitas), [(s, round(i, 2)) for s, i in aceitas if s <= 20 or 30 <= s <= 60])
resumo = t.resumo_ritmo
print("ritmo:", {k: v for k, v in resumo.items() if k != "intervalos"})
print("menor/maior IBI no ritmo:", min(resumo.get("intervalos") or [0]), max(resumo.get("intervalos") or [0]))
