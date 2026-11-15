"""Confere se processamento.js (pagina servida pelo relogio) chega nos mesmos resultados que o monitor.py.

Passa as mesmas linhas cruas pelos dois, em lotes de 10 amostras, e compara o que a pagina mostraria.
Uso: python comparar_js.py   (usa as gravacoes desta pasta e alguns pulsos sinteticos)
"""
import itertools
import json
import pathlib
import subprocess
import sys

AQUI = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI.parent))
import monitor  # noqa: E402

CAMPOS = ("estado", "bpm", "bpm_idade", "spo2", "classe", "batidas_ritmo", "batidas", "mexendo", "assentando")

RODAR_JS = r"""
const { Transmissao } = require(process.argv[1]);
const lotes = JSON.parse(require("fs").readFileSync(0, "utf8"));
const t = new Transmissao();
const saida = lotes.map((linhas) => {
  const l = t.lote(linhas);
  return [l.estado, l.bpm, l.bpm_idade, l.spo2, l.ritmo.classe, l.ritmo.batidas, l.batidas.length,
          l.movimento ? l.movimento.mexendo : null, l.movimento ? l.movimento.assentando : null];
});
process.stdout.write(JSON.stringify(saida));
"""


def lotes_de(linhas, amostras_por_lote=10):
    lotes, atual, amostras = [], [], 0
    for linha in linhas:
        atual.append(linha)
        amostras += linha.startswith("p,")
        if amostras == amostras_por_lote:
            lotes.append(atual)
            atual, amostras = [], 0
    return lotes


def rodar_python(lotes):
    t = monitor.Transmissao()
    fila = t.entrar()
    saida = []
    for linhas in lotes:
        for linha in linhas:
            monitor.registrar_linha(t, linha)
        batidas = 0
        while not fila.empty():
            item = fila.get()
            batidas += item[0] == "p" and bool(item[4])
        movimento = t.movimento.resumo()
        idade = t.frequencia.idade(t.pulso.n) if t.bpm else None
        saida.append([t.estado, t.bpm, idade, t.oxigenacao.spo2 if t.bpm else None, t.resumo_ritmo["classe"],
                      t.resumo_ritmo["batidas"], batidas, movimento["mexendo"] if movimento else None,
                      movimento["assentando"] if movimento else None])
    return saida


def rodar_js(lotes):
    processo = subprocess.run(["node", "-e", RODAR_JS, str(AQUI.parent / "processamento.js")],
                              input=json.dumps(lotes), capture_output=True, text=True, check=True)
    return json.loads(processo.stdout)


def linhas_da_gravacao_sse(caminho):
    """As gravacoes do /dados nao tem o vermelho: repete o IR (o SpO2 dessas nao vale)."""
    for evento in json.loads(caminho.read_text(encoding="utf-8")):
        for valor in evento["ir"]:
            yield "p,%d,%d" % (valor, valor)
        for ms, x, y, z in evento["acel"]:
            yield "a,%d,%d,%d,%d" % (ms, round(x * 1000), round(y * 1000), round(z * 1000))


def linhas_sinteticas(**caso):
    amostras = monitor.pulso_sintetico(**caso)
    return ["p,%d,%d" % par for par in itertools.islice(amostras, 70 * monitor.FS)]


casos = {
    "bruto_1.txt (pulso, mexendo)": (AQUI / "bruto_1.txt").read_text(encoding="utf-8").splitlines(),
    "pulso_wifi_1.json (pulso + mexida)": list(linhas_da_gravacao_sse(AQUI / "pulso_wifi_1.json")),
    "pulso_wifi_2.json (ruido parado)": list(linhas_da_gravacao_sse(AQUI / "pulso_wifi_2.json")),
    "sintetico 60 regular": linhas_sinteticas(bpm=60),
    "sintetico 80 fibrilacao": linhas_sinteticas(bpm=80, ritmo="fibrilacao"),
    "sintetico 70 extrassistole": linhas_sinteticas(bpm=70, ritmo="extrassistole"),
}
tudo_igual = True
for nome, linhas in casos.items():
    lotes = lotes_de(linhas)
    py, js = rodar_python(lotes), rodar_js(lotes)
    diferentes = [i for i, (a, b) in enumerate(zip(py, js)) if a != b]
    tudo_igual &= not diferentes
    print("%-36s %4d lotes, %d diferentes" % (nome, len(lotes), len(diferentes)))
    for i in diferentes[:3]:
        print("   lote %d  python %s\n            js     %s" % (i, dict(zip(CAMPOS, py[i])), dict(zip(CAMPOS, js[i]))))
print("IGUAIS" if tudo_igual else "HA DIFERENCAS")
