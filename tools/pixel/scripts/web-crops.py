# Junta recortes (referência em cima, captura embaixo) para inspeção visual.
# Uso: python tools/pixel/scripts/web-crops.py <ref.png> <shot.png> <out.png> x0,y0,x1,y1 [...]  (px CSS, dpr 2)
import sys
from PIL import Image, ImageDraw
ref = Image.open(sys.argv[1]).convert('RGB')
shot = Image.open(sys.argv[2]).convert('RGB')
dpr = 2
boxes = [tuple(float(v) * dpr for v in a.split(',')) for a in sys.argv[4:]]
tiles = []
for b in boxes:
    b = tuple(int(round(v)) for v in b)
    a, c = ref.crop(b), shot.crop(b)
    w, h = a.size
    t = Image.new('RGB', (w, h * 2 + 4), (255, 0, 255))
    t.paste(a, (0, 0)); t.paste(c, (0, h + 4))
    tiles.append(t)
W = max(t.size[0] for t in tiles)
H = sum(t.size[1] for t in tiles) + 8 * (len(tiles) - 1)
out = Image.new('RGB', (W, H), (40, 40, 40))
y = 0
for t in tiles:
    out.paste(t, (0, y)); y += t.size[1] + 8
out.save(sys.argv[3])
print(out.size)
