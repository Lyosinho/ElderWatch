"""Gera os STL de impressão (stl/) e as imagens para conferir o desenho (renders/) a partir do pulseira.scad.

Uso: python renderizar.py [stl|imagens|visualizador]   (sem argumento, faz tudo)
As imagens saem recortadas e juntas numa prancha só, renders/prancha.png.
"""
import json
import pathlib
import subprocess
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFont

from checar_encaixe import Peca, ler_ecos

AQUI = pathlib.Path(__file__).resolve().parent
OPENSCAD = pathlib.Path.home() / "AppData/Local/Programs/OpenSCAD/OpenSCAD-2026.10.29-x86-64/openscad.com"
FONTE = AQUI / "pulseira.scad"
LETRA = AQUI.parent / "elderwatch-panel/assets/fonts/Inter-SemiBold.ttf"

# peça do .scad: nome do arquivo de impressão em stl/ (já deitado na posição de imprimir)
PECAS = {"teste_sensor": "0-teste-sensor", "base": "1-base", "deck_a": "2-deck-a", "deck_b": "3-deck-b", "tampa": "4-tampa"}
TODA_CENA = ("4-explodida", "10-impressao")  # enquadra tudo, senão corta as pontas
# nome: (título na prancha, valores do .scad, câmera olho x,y,z,alvo x,y,z, projeção)
IMAGENS = {
    "1-fechada": ("Fechada (USB-C do carregador na frente)", {"mostrar": "montagem", "cortar": False}, "70,-95,70,0,0,6", "p"),
    "2-corte-cotovelo": ("Cortada ao meio: metade do lado do cotovelo", {"mostrar": "montagem", "cortar": True, "lado_corte": 1}, "55,-110,45,0,0,8", "p"),
    "3-corte-mao": ("Cortada ao meio: metade do lado da mão", {"mostrar": "montagem", "cortar": True, "lado_corte": -1}, "-55,110,45,0,0,8", "p"),
    "4-explodida": ("Explodida: base, deck A, deck B e tampa", {"mostrar": "explodida", "cortar": False}, "120,-170,150,0,0,38", "p"),
    "5-andar1-fundo": ("Andar 1, no fundo: sensor, motor e transistor", {"mostrar": "mapa_1"}, "0,0,120,0,0,0", "o"),
    "6-andar2-deck-a": ("Andar 2, deck A: carregador, bateria e chave", {"mostrar": "mapa_2"}, "0,0,120,0,0,0", "o"),
    "7-andar3-deck-b": ("Andar 3, deck B: ESP32, acelerômetro e capacitor", {"mostrar": "mapa_3"}, "0,0,120,0,0,0", "o"),
    "8-andar4-tampa-por-baixo": ("Andar 4: tampa vista por baixo, com o botão", {"mostrar": "mapa_4"}, "0,0,120,0,0,0", "o"),
    "9-pele": ("Lado da pele: janela do sensor e alças", {"mostrar": "base", "mostrar_pecas": False}, "0,-25,-110,0,0,0", "p"),
    "10-impressao": ("Como vai para a impressora", {"mostrar": "impressao"}, "28,-110,110,28,-24,0", "p"),
}


def valor(v):
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, str):
        return '"%s"' % v
    return str(v)


def rodar(saida, valores, *extras):
    definicoes = [arg for nome, v in valores.items() for arg in ("-D", "%s=%s" % (nome, valor(v)))]
    resultado = subprocess.run([str(OPENSCAD), "-o", str(saida), *definicoes, *extras, str(FONTE)],
                               capture_output=True, text=True, encoding="utf-8", errors="replace")
    avisos = [l for l in resultado.stderr.splitlines() if "WARNING" in l or "ERROR" in l]
    if resultado.returncode != 0 or not saida.exists():
        sys.exit("falhou %s:\n%s" % (saida.name, resultado.stderr[-2000:]))
    print("ok %-34s %s" % (saida.name, "; ".join(avisos)[:200]))


def recortar(caminho, margem=30):
    imagem = Image.open(caminho).convert("RGB")
    fundo = Image.new("RGB", imagem.size, imagem.getpixel((0, 0)))
    x0, y0, x1, y1 = ImageChops.difference(imagem, fundo).getbbox()
    imagem.crop((max(x0 - margem, 0), max(y0 - margem, 0), min(x1 + margem, imagem.width), min(y1 + margem, imagem.height))).save(caminho)


def prancha(nomes, largura=880, colunas=2):
    letra = ImageFont.truetype(str(LETRA), 30)
    celulas = []
    for nome in nomes:
        imagem = Image.open(AQUI / "renders" / ("%s.png" % nome)).convert("RGB")
        imagem.thumbnail((largura, 640))
        celula = Image.new("RGB", (largura, 700), "white")
        celula.paste(imagem, ((largura - imagem.width) // 2, 50 + (650 - imagem.height) // 2))
        ImageDraw.Draw(celula).text((16, 8), IMAGENS[nome][0], fill="#1C2326", font=letra)
        celulas.append(celula)
    linhas = (len(celulas) + colunas - 1) // colunas
    folha = Image.new("RGB", (largura * colunas, 700 * linhas), "white")
    for i, celula in enumerate(celulas):
        folha.paste(celula, ((i % colunas) * largura, (i // colunas) * 700))
    folha.save(AQUI / "renders" / "prancha.png")
    print("ok prancha.png")


def stl():
    """stl/: o que vai para a impressora. visualizador/pecas/: as mesmas peças na posição de montagem."""
    (AQUI / "visualizador" / "pecas").mkdir(exist_ok=True)
    for peca, arquivo in PECAS.items():
        rodar(AQUI / "stl" / ("%s.stl" % arquivo), {"mostrar": peca, "para_imprimir": True}, "--export-format", "binstl")
        rodar(AQUI / "visualizador" / "pecas" / ("%s.stl" % peca), {"mostrar": peca}, "--export-format", "binstl")
    # as quatro peças da pulseira numa mesa só (o teste do sensor fica de fora: ele é impresso antes, sozinho)
    rodar(AQUI / "stl" / "todas-as-pecas.stl", {"mostrar": "impressao"}, "--export-format", "binstl")


def imagens():
    for nome, (_, valores, camera, projecao) in IMAGENS.items():
        caminho = AQUI / "renders" / ("%s.png" % nome)
        rodar(caminho, valores, "--camera=" + camera, "--imgsize=1800,1350", "--projection=" + projecao,
              "--colorscheme=Tomorrow", "--render", "--viewall" if projecao == "o" or nome in TODA_CENA else "--autocenter")
        recortar(caminho)
    prancha(IMAGENS)


def visualizador():
    """visualizador/pecas.json: os componentes e as peças impressas para a página 3D (visualizador/index.html)."""
    ecos = ler_ecos([])
    decks = sorted(float(e[2]) for e in ecos if e[0] == "LAJE")
    teto = float(next(e for e in ecos if e[0] == "TETO")[1])
    cor_base, cor_deck, cor_tampa = next(e for e in ecos if e[0] == "CORES")[1:]

    def andar(p):
        # o que entra no rebaixo da tampa vai com ela; o resto fica no andar do deck logo abaixo
        return 3 if p.z1 > teto + 1e-6 else sum(p.z0 >= z for z in decks)

    pecas = [Peca(e) for e in ecos if e[0] in ("BOX", "CIL")]
    dados = {
        "pecas": [{"nome": p.nome, "cor": p.cor, "andar": andar(p), "tipo": p.tipo,
                   "min": [p.x0, p.y0, p.z0], "max": [p.x1, p.y1, p.z1]} for p in pecas],
        "partes": [{"nome": nome, "arquivo": "pecas/%s.stl" % arquivo, "cor": cor, "andar": i}
                   for i, (nome, arquivo, cor) in enumerate([("base", "base", cor_base), ("deck A", "deck_a", cor_deck),
                                                             ("deck B", "deck_b", cor_deck), ("tampa", "tampa", cor_tampa)])],
    }
    (AQUI / "visualizador" / "pecas.json").write_text(json.dumps(dados, ensure_ascii=False, indent=1), encoding="utf-8")
    print("ok visualizador/pecas.json (%d componentes)" % len(pecas))


if __name__ == "__main__":
    pedido = sys.argv[1] if len(sys.argv) > 1 else "tudo"
    if pedido in ("stl", "tudo"):
        stl()
    if pedido in ("imagens", "tudo"):
        imagens()
    if pedido in ("visualizador", "tudo"):
        visualizador()
