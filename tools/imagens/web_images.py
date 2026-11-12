"""Exporta uma imagem em AVIF e WebP, recortada na proporção e nas larguras pedidas.

Uso (Python 3 com Pillow 11 ou mais novo, que já grava AVIF):

    python tools/imagens/web_images.py <origem> <pasta> <nome> <W:H|keep> <foco-x> <foco-y> <larguras> [--alpha]

Exemplo, o topo da landing em 2:1, centrado na casa:

    python tools/imagens/web_images.py casa.png apps/web/src/pages/Landing/assets hero-largo 2:1 0.4 0.7 1600,2400

Gera hero-largo-1600.avif, hero-largo-1600.webp, hero-largo-2400.avif e hero-largo-2400.webp.
O foco (0 a 1) diz qual parte fica quando o recorte corta a imagem. --alpha mantém a transparência
(renders da pulseira).
"""

import os
import sys

from PIL import Image


def main() -> None:
    src, outdir, name, aspect, fx, fy, widths = sys.argv[1:8]
    alpha = '--alpha' in sys.argv
    im = Image.open(src).convert('RGBA' if alpha else 'RGB')
    if aspect != 'keep':
        aw, ah = (int(v) for v in aspect.split(':'))
        w, h = im.size
        target = aw / ah
        if w / h > target:
            nw = round(h * target)
            left = min(max(round(float(fx) * w - nw / 2), 0), w - nw)
            im = im.crop((left, 0, left + nw, h))
        else:
            nh = round(w / target)
            top = min(max(round(float(fy) * h - nh / 2), 0), h - nh)
            im = im.crop((0, top, w, top + nh))
    os.makedirs(outdir, exist_ok=True)
    for width in (int(v) for v in widths.split(',')):
        height = round(im.size[1] * width / im.size[0])
        resized = im.resize((width, height), Image.LANCZOS)
        base = os.path.join(outdir, f'{name}-{width}')
        resized.save(base + '.webp', 'WEBP', quality=82, method=6)
        resized.save(base + '.avif', 'AVIF', quality=60, speed=4)
        kb = lambda ext: os.path.getsize(base + ext) // 1024
        print(f'{name}-{width}: {width}x{height}, webp {kb(".webp")} KB, avif {kb(".avif")} KB')


if __name__ == '__main__':
    main()
