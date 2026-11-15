"""Grava N segundos do /dados do monitor (sem atrapalhar a pagina) num JSON."""
import json, sys, time, urllib.request

duracao = float(sys.argv[1])
saida = sys.argv[2]
eventos = []
inicio = time.time()
with urllib.request.urlopen("http://localhost:8765/dados", timeout=10) as resposta:
    for bruto in resposta:
        linha = bruto.decode("utf-8", "replace").strip()
        if linha.startswith("data:"):
            dado = json.loads(linha[5:])
            dado["_t"] = time.time() - inicio
            eventos.append(dado)
        if time.time() - inicio > duracao:
            break
with open(saida, "w", encoding="utf-8") as f:
    json.dump(eventos, f)
print("gravados %d eventos em %.1f s -> %s" % (len(eventos), time.time() - inicio, saida))
