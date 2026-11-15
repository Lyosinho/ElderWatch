"""Confere se cada componente cabe no lugar dele na caixa do pulseira.scad.

Testa, com a folga do arquivo: componente contra componente, contra as paredes (com os cantos arredondados),
contra as torres dos parafusos, contra os decks, contra os ressaltos onde os decks apoiam e contra a aba da tampa.
As medidas vêm do próprio .scad (mostrar = "checar"), então o que passa aqui é o que vai para a impressão.

Uso: python checar_encaixe.py [-D nome=valor ...]   (os -D vão para o OpenSCAD, para testar outras medidas)
"""
import itertools
import math
import pathlib
import subprocess
import sys
import tempfile

AQUI = pathlib.Path(__file__).resolve().parent
OPENSCAD = pathlib.Path.home() / "AppData/Local/Programs/OpenSCAD/OpenSCAD-2026.10.29-x86-64/openscad.com"


def ler_ecos(extras):
    with tempfile.TemporaryDirectory() as pasta:
        saida = pathlib.Path(pasta) / "checar.echo"
        subprocess.run([str(OPENSCAD), "-o", str(saida), "-D", 'mostrar="checar"', *extras, str(AQUI / "pulseira.scad")],
                       check=True, capture_output=True)
        linhas = saida.read_text(encoding="utf-8").splitlines()
    return [l[len('ECHO: "'):-1].split("|") for l in linhas if l.startswith('ECHO: "')]


class Peca:
    def __init__(self, campos):
        self.tipo, self.grupo, self.nome, self.cor = campos[0], campos[1], campos[2], campos[3]
        self.parede = campos[-1]  # "livre", "encosta" ou "entra"
        numeros = [float(c) for c in campos[4:-1]]
        if self.tipo == "CIL":
            self.cx, self.cy, self.r, self.z0, self.z1 = numeros[:5]
            self.x0, self.y0, self.x1, self.y1 = self.cx - self.r, self.cy - self.r, self.cx + self.r, self.cy + self.r
        else:
            self.x0, self.y0, self.z0, self.x1, self.y1, self.z1 = numeros[:6]

    def cantos(self):
        return [(self.x0, self.y0), (self.x0, self.y1), (self.x1, self.y0), (self.x1, self.y1)]


def distancia_ret_ponto(p, x, y):
    dx = max(p.x0 - x, 0, x - p.x1)
    dy = max(p.y0 - y, 0, y - p.y1)
    return math.hypot(dx, dy)


def vao_xy(a, b):
    """Distância em planta entre duas peças; negativa quando uma entra na outra."""
    if a.tipo == "CIL" and b.tipo == "CIL":
        return math.hypot(a.cx - b.cx, a.cy - b.cy) - a.r - b.r
    if a.tipo == "CIL" or b.tipo == "CIL":
        cil, ret = (a, b) if a.tipo == "CIL" else (b, a)
        dentro = ret.x0 <= cil.cx <= ret.x1 and ret.y0 <= cil.cy <= ret.y1
        return -cil.r if dentro else distancia_ret_ponto(ret, cil.cx, cil.cy) - cil.r
    dx = max(a.x0 - b.x1, b.x0 - a.x1)
    dy = max(a.y0 - b.y1, b.y0 - a.y1)
    if dx < 0 and dy < 0:
        return max(dx, dy)
    return math.hypot(max(dx, 0), max(dy, 0))


def dentro_do_contorno(x, y, meio_x, meio_y, raio):
    """Quanto o ponto está para dentro do retângulo de cantos arredondados (negativo = fora)."""
    dx, dy = abs(x) - (meio_x - raio), abs(y) - (meio_y - raio)
    if dx > 0 and dy > 0:
        return raio - math.hypot(dx, dy)
    return min(meio_x - abs(x), meio_y - abs(y))


def margem_parede(p, cav):
    if p.tipo == "CIL":
        return dentro_do_contorno(p.cx, p.cy, cav["ix"], cav["iy"], cav["raio"]) - p.r
    return min(dentro_do_contorno(x, y, cav["ix"], cav["iy"], cav["raio"]) for x, y in p.cantos())


def margem_reta(p, cav):
    """Distância até as paredes retas (os ressaltos e a aba correm junto delas)."""
    return min(cav["ix"] - max(abs(p.x0), abs(p.x1)), cav["iy"] - max(abs(p.y0), abs(p.y1)))


def sobe_junto(a, z0, z1):
    return min(a.z1, z1) - max(a.z0, z0)


def main():
    ecos = ler_ecos(sys.argv[1:])
    cav = next(e for e in ecos if e[0] == "CAVIDADE")
    cav = dict(zip(["ix", "iy", "raio", "teto", "folga", "fundo"], map(float, cav[1:])))
    folga = cav["folga"] - 1e-6  # tolera o arredondamento das contas
    pecas = [Peca(e) for e in ecos if e[0] in ("BOX", "CIL")]
    abas = [Peca(["BOX", "estrutura", e[1], "#000000", *e[2:], "entra"]) for e in ecos if e[0] == "ABA"]
    lajes = [(e[1], float(e[2]), float(e[3])) for e in ecos if e[0] == "LAJE"]
    faixas = [(e[1], float(e[2]), float(e[3]), float(e[4])) for e in ecos if e[0] == "FAIXA"]
    bolso_tampa = float(next(e for e in ecos if e[0] == "TETO")[2])
    altura_total = float(next(e for e in ecos if e[0] == "ALTURA_TOTAL")[1])

    problemas = []
    for a, b in itertools.combinations(pecas, 2):
        if a.grupo == b.grupo or sobe_junto(a, b.z0, b.z1) <= 0:
            continue
        vao = vao_xy(a, b)
        if vao < folga:
            problemas.append("%s × %s: %s %.2f mm" % (a.nome, b.nome, "entra" if vao < 0 else "folga de só", abs(vao)))
    for p in pecas:
        if p.parede != "entra":
            exigida = folga if p.parede == "livre" else -1e-6  # "encosta" pode tocar a parede, mas não entrar nela
            margem = margem_parede(p, cav)
            if margem < exigida:
                problemas.append("%s × parede: %s %.2f mm" % (p.nome, "entra" if margem < 0 else "folga de só", abs(margem)))
            if p.z0 < 0:
                problemas.append("%s × fundo: entra %.2f mm" % (p.nome, -p.z0))
        teto = cav["teto"] + (bolso_tampa if p.grupo == "toque" else 0)  # o TTP223 entra no rebaixo da tampa
        if p.z1 > teto + 1e-6:
            problemas.append("%s × tampa: passa %.2f mm" % (p.nome, p.z1 - teto))
        for aba in abas:
            if sobe_junto(p, aba.z0, aba.z1) > 0 and vao_xy(p, aba) < folga:
                problemas.append("%s × %s: %s %.2f mm" % (p.nome, aba.nome, "entra" if vao_xy(p, aba) < 0 else "folga de só", abs(vao_xy(p, aba))))
        for nome, z0, z1 in lajes:
            if sobe_junto(p, z0, z1) > 0:
                problemas.append("%s × %s: atravessa a prateleira (peça vai de %.2f a %.2f, deck de %.2f a %.2f)" % (p.nome, nome, p.z0, p.z1, z0, z1))
        for nome, z0, z1, largura in faixas:
            if sobe_junto(p, z0, z1) > 0 and margem_reta(p, cav) < largura + folga:
                problemas.append("%s × %s: fica a %.2f mm da parede, precisa de %.2f" % (p.nome, nome, margem_reta(p, cav), largura + folga))

    print("Altura total da caixa: %.1f mm (+ %.1f do chip saindo embaixo)" % (altura_total, 0.3))
    print("\nAndar por andar (de baixo para cima):")
    for p in sorted(pecas, key=lambda p: (p.z0, p.nome)):
        print("  %-42s z %6.2f a %6.2f" % (p.nome, p.z0, p.z1))
    if problemas:
        print("\nNÃO CABE (%d):" % len(problemas))
        for linha in problemas:
            print("  - " + linha)
        sys.exit(1)
    print("\nTUDO CABE: nenhuma peça bate em outra nem na caixa, com %.1f mm de folga." % folga)


if __name__ == "__main__":
    main()
