# Compara a posição das "linhas de tinta" (texto, ícones, divisórias) entre a referência e a
# captura do painel, região por região. Mostra o deslocamento (dx/dy, em px CSS) de cada linha.
# Uso: python tools/pixel/scripts/web-align.py <ref.png> <shot.png> x0 y0 x1 y1 [x0 y0 x1 y1 ...]
import sys
import numpy as np
from PIL import Image
from collections import Counter


def lines(a, X0, Y0, X1, Y1, gap=2):
    reg = a[Y0:Y1, X0:X1]
    flat = [tuple(p) for p in reg.reshape(-1, 3)[::7]]
    bg = np.array(Counter(flat).most_common(1)[0][0])
    ink = np.abs(reg - bg).sum(axis=2) > 40
    rows = ink.any(axis=1)
    bands, inb, start = [], False, 0
    for y, r in enumerate(rows):
        if r and not inb:
            inb, start = True, y
        if not r and inb:
            inb = False
            bands.append([start, y])
    if inb:
        bands.append([start, len(rows)])
    merged = []
    for b in bands:
        if merged and b[0] - merged[-1][1] <= gap:
            merged[-1][1] = b[1]
        else:
            merged.append(b)
    out = []
    for s, e in merged:
        xs = np.where(ink[s:e].any(axis=0))[0]
        segs, ss, prev = [], xs[0], xs[0]
        for x in xs[1:]:
            if x - prev > 24:
                segs.append((ss, prev))
                ss = x
            prev = x
        segs.append((ss, prev))
        for sx, ex in segs:
            out.append(((Y0 + s) / 2, (Y0 + e) / 2, (X0 + sx) / 2, (X0 + ex + 1) / 2))
    return out


def best_shift(ref, shot, box, rng=6):
    """Deslocamento (dx, dy em px @2x) da captura que melhor casa com a referência na caixa."""
    y0, y1, x0, x1 = [int(round(v * 2)) for v in box]
    y0 -= 2; x0 -= 2; y1 += 2; x1 += 2
    r = ref[y0:y1, x0:x1].mean(axis=2)
    best, bs = None, (0, 0)
    for dy in range(-rng, rng + 1):
        for dx in range(-rng, rng + 1):
            s = shot[y0 + dy:y1 + dy, x0 + dx:x1 + dx].mean(axis=2)
            if s.shape != r.shape:
                continue
            e = np.abs(s - r).mean()
            if best is None or e < best:
                best, bs = e, (dx, dy)
    return bs, best


def main():
    ref = np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(int)
    shot = np.asarray(Image.open(sys.argv[2]).convert('RGB')).astype(int)
    nums = list(map(float, sys.argv[3:]))
    for k in range(0, len(nums), 4):
        x0, y0, x1, y1 = nums[k:k + 4]
        X0, Y0, X1, Y1 = int(x0 * 2), int(y0 * 2), int(x1 * 2), int(y1 * 2)
        lr = lines(ref, X0, Y0, X1, Y1)
        ls = lines(shot, X0, Y0, X1, Y1)
        print(f'== região {x0},{y0} -> {x1},{y1}: ref {len(lr)} linhas, captura {len(ls)}')
        used = set()
        for r in lr:
            # par mais próximo
            best, bd = None, 1e9
            for i, s in enumerate(ls):
                if i in used:
                    continue
                d = abs(s[0] - r[0]) + abs(s[2] - r[2]) * 0.5
                if d < bd:
                    best, bd = i, d
            if best is None or bd > 12:
                print(f'  ref y {r[0]:.1f}-{r[1]:.1f} x {r[2]:.1f}-{r[3]:.1f}  (sem par)')
                continue
            used.add(best)
            s = ls[best]
            (sdx, sdy), err = best_shift(ref, shot, r)
            # a captura precisa andar -sdx/-sdy para casar (valores em px CSS)
            flag = '' if sdx == 0 and sdy == 0 else '  <--'
            print(f'  ref y {r[0]:.1f}-{r[1]:.1f} x {r[2]:.1f}-{r[3]:.1f} | mover captura dx {-sdx/2:+.1f} dy {-sdy/2:+.1f} (erro {err:.1f}) | larg {(s[3]-s[2])-(r[3]-r[2]):+.1f} alt {(s[1]-s[0])-(r[1]-r[0]):+.1f}{flag}')
        for i, s in enumerate(ls):
            if i not in used:
                print(f'  captura y {s[0]:.1f}-{s[1]:.1f} x {s[2]:.1f}-{s[3]:.1f}  (extra)')


if __name__ == '__main__':
    main()
