# Digitaliza linhas de gráfico das telas de referência (tinta #3a4346).
# trace(ref, x0, x1, y0, y1, masks=[(x0,y0,x1,y1),...]) -> lista [(x_css, y_css)] a cada 0,5 px.
# Escolhe, em cada coluna, o trecho de tinta mais próximo do anterior (continuidade), ignorando
# rótulos (máscaras) e marcadores laranja.
import numpy as np
from PIL import Image
INK = np.array([0x3a, 0x43, 0x46])
_cache = {}
def img(ref):
    if ref not in _cache:
        _cache[ref] = np.asarray(Image.open('reference/' + ref).convert('RGB')).astype(int)
    return _cache[ref]
def trace(ref, x0, x1, y0, y1, masks=(), thr=0.55):
    a = img(ref)
    X0, X1, Y0, Y1 = int(round(x0*2)), int(round(x1*2)), int(round(y0*2)), int(round(y1*2))
    reg = a[Y0:Y1, X0:X1]
    bg = np.array([0xff, 0xff, 0xff])
    dist_bg_ink = 526.0
    d_ink = np.abs(reg - INK).sum(axis=-1)
    w = np.clip(1 - d_ink / dist_bg_ink, 0, 1)
    orange = (reg[..., 0] - reg[..., 2] > 50)
    w[orange] = 0
    for (mx0, my0, mx1, my1) in masks:
        w[max(0,int(my0*2)-Y0):max(0,int(my1*2)-Y0), max(0,int(mx0*2)-X0):max(0,int(mx1*2)-X0)] = 0
    w[w < thr] = 0
    pts = []
    prev = None
    for cx in range(w.shape[1]):
        col = w[:, cx]
        idx = np.where(col > 0)[0]
        if len(idx) == 0:
            continue
        # trechos contíguos
        runs = np.split(idx, np.where(np.diff(idx) > 2)[0] + 1)
        cands = [ (float((col[r] * r).sum() / col[r].sum()), r) for r in runs ]
        if prev is None:
            yc, r = max(cands, key=lambda c: len(c[1]))
        else:
            yc, r = min(cands, key=lambda c: abs(c[0] - prev))
        prev = yc
        pts.append(((X0 + cx) / 2, (Y0 + yc) / 2, (Y0 + r.min()) / 2, (Y0 + r.max()) / 2))
    return pts
