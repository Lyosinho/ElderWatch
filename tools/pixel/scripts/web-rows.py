# Linhas de "tinta" (texto/ícones) numa faixa vertical: lista os intervalos y (px CSS) com conteúdo
# diferente do fundo, na referência e na captura. Uso:
#   python tools/pixel/scripts/web-rows.py <ref.png> <shot.png> <dpr> x0,x1 [y0,y1] [limiar]
import sys, numpy as np
from PIL import Image
ref = np.asarray(Image.open(sys.argv[1]).convert('RGBA')).astype(int)
shot = np.asarray(Image.open(sys.argv[2]).convert('RGB')).astype(int)
dpr = float(sys.argv[3])
x0, x1 = [int(float(v) * dpr) for v in sys.argv[4].split(',')]
y0, y1 = (0, ref.shape[0]) if len(sys.argv) < 6 else [int(float(v) * dpr) for v in sys.argv[5].split(',')]
thr = int(sys.argv[6]) if len(sys.argv) > 6 else 90
def runs(img, alpha=None):
    band = img[y0:y1, x0:x1, :3]
    bg = np.median(band.reshape(-1, 3), axis=0)
    ink = (np.abs(band - bg).sum(axis=2) > thr)
    if alpha is not None:
        ink &= alpha[y0:y1, x0:x1] == 255
    rows = ink.any(axis=1)
    out, start = [], None
    for i, r in enumerate(list(rows) + [False]):
        if r and start is None: start = i
        if not r and start is not None:
            cols = np.nonzero(ink[start:i].any(axis=0))[0]
            out.append(((y0 + start) / dpr, (y0 + i) / dpr, (x0 + cols.min()) / dpr, (x0 + cols.max() + 1) / dpr))
            start = None
    return out
a = runs(ref, ref[..., 3]); b = runs(shot)
n = max(len(a), len(b))
for i in range(n):
    ra = a[i] if i < len(a) else None; rb = b[i] if i < len(b) else None
    fa = f'{ra[0]:7.2f}-{ra[1]:7.2f} x {ra[2]:6.1f}-{ra[3]:6.1f}' if ra else ' ' * 36
    fb = f'{rb[0]:7.2f}-{rb[1]:7.2f} x {rb[2]:6.1f}-{rb[3]:6.1f}' if rb else ''
    d = f'  dy_top {rb[0]-ra[0]:+.2f} dh {(rb[1]-rb[0])-(ra[1]-ra[0]):+.2f} dx {rb[2]-ra[2]:+.1f} dw {(rb[3]-rb[2])-(ra[3]-ra[2]):+.1f}' if ra and rb else ''
    print(f'{fa} | {fb}{d}')
