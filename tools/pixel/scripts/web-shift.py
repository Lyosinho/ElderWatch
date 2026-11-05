# Para cada região (px CSS), procura o deslocamento inteiro em px de dispositivo (−3..3) da captura
# que minimiza os pixels diferentes — mostra se um bloco inteiro está fora do lugar.
# Uso: python tools/pixel/scripts/web-shift.py <ref.png> <shot.png> x0,y0,x1,y1[:nome] ...
import os, sys, numpy as np
from PIL import Image
DPR = float(os.environ.get('DPR', '2'))
ref = np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(int)
alpha = np.asarray(Image.open(sys.argv[1]).convert('RGBA'))[..., 3]
shot = np.asarray(Image.open(sys.argv[2]).convert('RGB')).astype(int)
for arg in sys.argv[3:]:
    box, _, name = arg.partition(':')
    x0, y0, x1, y1 = [int(round(float(v) * DPR)) for v in box.split(',')]
    r = ref[y0:y1, x0:x1]
    best = []
    for dy in range(-3, 4):
        for dx in range(-3, 4):
            s = shot[y0 + dy:y1 + dy, x0 + dx:x1 + dx]
            best.append((((np.abs(r - s).sum(axis=2) > 60) & (alpha[y0:y1, x0:x1] == 255)).sum(), dx, dy))
    best.sort()
    base = [b for b in best if b[1] == 0 and b[2] == 0][0][0]
    c, dx, dy = best[0]
    print(f'{name or box:28s} atual {base:6d}  melhor {c:6d} com captura deslocada dx={dx/DPR:+.2f} dy={dy/DPR:+.2f}')
