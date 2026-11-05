# Conta os pixels marcados (vermelhos) no diff.png do compare.mjs por blocos de 40 px CSS.
# Uso: python tools/pixel/scripts/web-diffblocks.py <diff.png> [dpr=2] [top=15]
import sys, numpy as np
from PIL import Image
d = np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(int)
dpr = float(sys.argv[2]) if len(sys.argv) > 2 else 2.0
top = int(sys.argv[3]) if len(sys.argv) > 3 else 15
red = (d[..., 0] > 200) & (d[..., 1] < 80) & (d[..., 2] < 80)
B = int(40 * dpr)
cells = []
for y in range(0, red.shape[0], B):
    for x in range(0, red.shape[1], B):
        c = int(red[y:y + B, x:x + B].sum())
        if c: cells.append((c, x / dpr, y / dpr))
cells.sort(reverse=True)
print('total', int(red.sum()))
for c, x, y in cells[:top]:
    print(f'{c:6d}  x {x:.0f}-{x+40:.0f}  y {y:.0f}-{y+40:.0f}')
