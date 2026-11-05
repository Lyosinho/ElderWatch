# Mostra onde estão as diferenças entre a captura e a referência (blocos de 40×40 px CSS com mais pixels diferentes).
# Uso: python tools/pixel/scripts/web-diffmap.py <ref.png> <shot.png> [dpr=2] [top=25]
import sys, numpy as np
from PIL import Image
ref = np.asarray(Image.open(sys.argv[1]).convert('RGBA')).astype(int)
shot = np.asarray(Image.open(sys.argv[2]).convert('RGB')).astype(int)
dpr = float(sys.argv[3]) if len(sys.argv) > 3 else 2.0
top = int(sys.argv[4]) if len(sys.argv) > 4 else 25
mask = ref[..., 3] == 255
d = (np.abs(ref[..., :3] - shot).sum(axis=2) > 60) & mask
d[:3, :] = d[-3:, :] = False
d[:, :3] = d[:, -3:] = False
B = int(40 * dpr)
H, W = d.shape
cells = []
for y in range(0, H, B):
    for x in range(0, W, B):
        c = d[y:y + B, x:x + B].sum()
        if c: cells.append((c, x / dpr, y / dpr))
cells.sort(reverse=True)
print('total', d.sum())
for c, x, y in cells[:top]:
    print(f'{c:6d}  x {x:.0f}-{x+40:.0f}  y {y:.0f}-{y+40:.0f}')
