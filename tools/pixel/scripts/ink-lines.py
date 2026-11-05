# Lista "linhas de tinta" (texto/ícones) dentro de uma região de uma tela de referência.
# Uso: python scripts/ink-lines.py <ref.png> <x0> <y0> <x1> <y1>  (coordenadas em px CSS, imagem @2x)
# Saída: para cada faixa horizontal com tinta: topo/base/esq/dir (px CSS) e cor dominante da tinta.
import sys, numpy as np
from PIL import Image
from collections import Counter
ref, x0, y0, x1, y1 = sys.argv[1], *map(float, sys.argv[2:6])
gap = int(sys.argv[6]) if len(sys.argv) > 6 else 2
a = np.asarray(Image.open(ref).convert('RGB')).astype(int)
X0, Y0, X1, Y1 = int(x0*2), int(y0*2), int(x1*2), int(y1*2)
reg = a[Y0:Y1, X0:X1]
# fundo = cor mais comum na região
flat = [tuple(p) for p in reg.reshape(-1, 3)[::7]]
bg = np.array(Counter(flat).most_common(1)[0][0])
d = np.abs(reg - bg).sum(axis=2)
ink = d > 40
rows = ink.any(axis=1)
bands = []; inb = False; start = 0; last = -10
for y, r in enumerate(rows):
    if r and not inb: inb = True; start = y
    if not r and inb:
        inb = False; bands.append((start, y))
if inb: bands.append((start, len(rows)))
# junta faixas separadas por poucos px
merged = []
for b in bands:
    if merged and b[0] - merged[-1][1] <= gap: merged[-1] = (merged[-1][0], b[1])
    else: merged.append(b)
print(f'bg=#%02x%02x%02x' % tuple(bg))
for (s, e) in merged:
    cols = ink[s:e].any(axis=0); xs = np.where(cols)[0]
    # segmentos horizontais (separa colunas distantes > 24px @2x)
    segs = []; ss = xs[0]; prev = xs[0]
    for x in xs[1:]:
        if x - prev > 24: segs.append((ss, prev)); ss = x
        prev = x
    segs.append((ss, prev))
    for (sx, ex) in segs:
        sub = reg[s:e, sx:ex+1]; m = ink[s:e, sx:ex+1]
        px = sub[m]
        # cor de tinta mais forte: pixels com maior distância do fundo
        dd = np.abs(px - bg).sum(axis=1); strong = px[dd >= np.percentile(dd, 85)]
        c = Counter([tuple(p) for p in strong]).most_common(1)[0][0]
        print('y %.1f-%.1f (h %.1f)  x %.1f-%.1f (w %.1f)  ink #%02x%02x%02x' % ((Y0+s)/2, (Y0+e)/2, (e-s)/2, (X0+sx)/2, (X0+ex+1)/2, (ex+1-sx)/2, *c))
