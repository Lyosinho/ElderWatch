# Compara, segmento a segmento, a tinta (texto/ícones) da referência e da captura dentro de
# regiões dadas: posição (x0, topo) e largura. Útil para calibrar tamanho e espaçamento de letras.
# Uso: python tools/pixel/scripts/web-person-widths.py <ref.png> <shot.png> x0 y0 x1 y1 [...]
import sys
import numpy as np
from PIL import Image
from collections import Counter


def segs(a, box):
    X0, Y0, X1, Y1 = [int(round(v * 2)) for v in box]
    reg = a[Y0:Y1, X0:X1]
    flat = [tuple(p) for p in reg.reshape(-1, 3)[::5]]
    bg = np.array(Counter(flat).most_common(1)[0][0])
    ink = np.abs(reg - bg).sum(axis=2) > 60
    cols = np.where(ink.any(axis=0))[0]
    rows = np.where(ink.any(axis=1))[0]
    if len(cols) == 0:
        return None
    out = []
    start = prev = cols[0]
    for c in cols[1:]:
        if c - prev > 14:
            out.append((start, prev))
            start = c
        prev = c
    out.append((start, prev))
    res = []
    for s, e in out:
        r = np.where(ink[:, s:e + 1].any(axis=1))[0]
        res.append(((X0 + s) / 2, (X0 + e + 1) / 2, (Y0 + r.min()) / 2, (Y0 + r.max() + 1) / 2))
    return res


ref = np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(int)
shot = np.asarray(Image.open(sys.argv[2]).convert('RGB')).astype(int)
nums = list(map(float, sys.argv[3:]))
for k in range(0, len(nums), 4):
    box = nums[k:k + 4]
    a = segs(ref, box) or []
    b = segs(shot, box) or []
    print(f'== {box}')
    for i in range(max(len(a), len(b))):
        ra = a[i] if i < len(a) else None
        rb = b[i] if i < len(b) else None
        if ra and rb:
            print(f'  ref x {ra[0]:7.1f}-{ra[1]:7.1f} w {ra[1]-ra[0]:6.1f} y {ra[2]:6.1f}-{ra[3]:6.1f} | nossa x {rb[0]:7.1f} w {rb[1]-rb[0]:6.1f} y {rb[2]:6.1f}  '
                  f'| dx {rb[0]-ra[0]:+.1f} dw {(rb[1]-rb[0])-(ra[1]-ra[0]):+.1f} dy {rb[2]-ra[2]:+.1f}')
        else:
            print('  ref', ra, '| nossa', rb)
