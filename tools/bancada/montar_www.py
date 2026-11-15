"""Monta a pasta www/ que vai para o relogio: a pagina ao vivo e tudo o que ela carrega, gzipado.

Uso: python montar_www.py
     python -m mpremote connect COM8 cp -r www : + reset

Placa zerada: alem da www/, ela precisa de main.py, stream_sensores.py, sensores.py e da pasta microdot/ com
o vendor/microdot compilado (pip install mpy-cross==1.29.0.post2; python -m mpy_cross em microdot.py, sse.py e
helpers.py; o __init__.py vai como esta).
"""
import gzip
import pathlib
import re
import shutil
import tempfile

from fontTools import subset

AQUI = pathlib.Path(__file__).resolve().parent
PAINEL = AQUI.parent / "elderwatch-panel"
SAIDA = AQUI / "www"
ARQUIVOS = [  # caminho pedido pela pagina; no PC fica igual, relativo a esta pasta
    "ao-vivo.html",
    "processamento.js",
    "icone.png",
    "relogio.glb",
    "vendor/three/three.module.js",
    "vendor/three/three.core.js",
    "vendor/three/addons/loaders/GLTFLoader.js",
    "vendor/three/addons/utils/BufferGeometryUtils.js",
    "vendor/three/addons/utils/SkeletonUtils.js",
]
FONTES = ["Inter-Regular", "Inter-Medium", "Inter-SemiBold", "InterDisplay-Medium", "InterDisplay-SemiBold"]
# Letras do portugues, numeros e os simbolos da pagina (— · ° − …): as fontes inteiras (2 MB) nao caberiam.
CARACTERES = "U+0020-007E,U+00A0-00FF,U+2010-2027,U+2030-203A,U+2212"


def gravar(destino, dados):
    caminho = SAIDA / (destino + ".gz")
    caminho.parent.mkdir(parents=True, exist_ok=True)
    caminho.write_bytes(gzip.compress(dados, compresslevel=9, mtime=0))
    return caminho.stat().st_size


def fonte_reduzida(nome):
    with tempfile.TemporaryDirectory() as pasta:
        saida = pathlib.Path(pasta) / (nome + ".woff2")
        subset.main([str(PAINEL / "assets" / "fonts" / (nome + ".ttf")), "--unicodes=" + CARACTERES,
                     "--layout-features=*", "--flavor=woff2", "--output-file=" + str(saida)])
        return saida.read_bytes()


shutil.rmtree(SAIDA, ignore_errors=True)
total = sum(gravar(caminho, (AQUI / caminho).read_bytes()) for caminho in ARQUIVOS)
css = (PAINEL / "style.css").read_text(encoding="utf-8")
css = re.sub(r'url\("assets/fonts/([^"]+)\.ttf"\)', r'url("assets/fonts/\1.woff2") format("woff2")', css)
css = css.replace("@font-face {", "@font-face { font-display: swap;")  # o texto aparece antes da fonte chegar
total += gravar("painel/style.css", css.encode())
total += sum(gravar("painel/assets/fonts/%s.woff2" % nome, fonte_reduzida(nome)) for nome in FONTES)
print("www/ montada: %d arquivos, %d KB" % (len(list(SAIDA.rglob("*.gz"))), total // 1024))
