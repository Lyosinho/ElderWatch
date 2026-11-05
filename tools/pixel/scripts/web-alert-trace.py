# Digitaliza os gráficos de batimentos das telas de alerta (slides 5 e 6) e grava os vértices
# da linha (simplificação Ramer–Douglas–Peucker) em tools/pixel/data/alert-series.json, já
# convertidos para (horário, bpm) com as escalas medidas. Usado por web-build-fixtures-alert.mjs.
import sys, json, math
from datetime import datetime, timedelta, timezone
sys.path.insert(0, 'scripts')
from digitize import trace

BRT = timezone(timedelta(hours=-3))
T0 = datetime(2026, 9, 27, 14, 25, 0, tzinfo=BRT)

def rdp(pts, eps):
    if len(pts) < 3:
        return pts
    (x1, y1), (x2, y2) = pts[0], pts[-1]
    dx, dy = x2 - x1, y2 - y1
    norm = math.hypot(dx, dy) or 1e-9
    dmax, idx = -1, 0
    for i in range(1, len(pts) - 1):
        x, y = pts[i]
        d = abs(dy * x - dx * y + x2 * y1 - y2 * x1) / norm
        if d > dmax:
            dmax, idx = d, i
    if dmax > eps:
        return rdp(pts[: idx + 1], eps)[:-1] + rdp(pts[idx:], eps)
    return [pts[0], pts[-1]]

def iso(dt):
    return dt.astimezone(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.%f')[:-3] + 'Z'

def build(ref, x0, x1, y0, y1, masks, x_origin, px_per_min, y_of_60, px_per_bpm, end_dot):
    pts = trace(ref, x0, x1, y0, y1, masks=masks)
    xy = [(p[0], p[1]) for p in pts if p[0] <= end_dot[0]]
    xy.append(end_dot)
    simp = rdp(xy, 0.35)
    out = []
    for x, y in simp:
        t = T0 + timedelta(minutes=(x - x_origin) / px_per_min)
        v = 60 + (y_of_60 - y) / px_per_bpm
        out.append([iso(t), round(v, 2)])
    return out, len(xy)

TRIGGER = datetime(2026, 9, 27, 14, 32, 5, tzinfo=BRT)

def flat_until_trigger(series):
    # O ponto laranja da queda esconde a linha (as máscaras o removem do traçado), e o RDP
    # liga as bordas da máscara com uma diagonal que começa ~8 s antes do gatilho. Na tela, a
    # curva fica plana até o gatilho e sobe a partir do ponto: trocamos os vértices dessa janela
    # por um vértice no próprio gatilho, com o valor plano anterior.
    lo, hi = TRIGGER - timedelta(seconds=10), TRIGGER + timedelta(seconds=4)
    when = lambda v: datetime.strptime(v[0], '%Y-%m-%dT%H:%M:%S.%fZ').replace(tzinfo=timezone.utc)
    inside = [v for v in series if lo <= when(v) <= hi]
    if not inside:
        return series
    keep = [v for v in series if not (lo <= when(v) <= hi)]
    keep.append([iso(TRIGGER), inside[0][1]])
    return sorted(keep, key=when)

s5, n5 = build('02-alerta-chegando.png', 390, 812, 724, 808,
               [(395, 756, 500, 770), (718, 754, 764, 770), (766, 776, 778, 788)],
               390.0, 433.25 / (8 + 2 / 60), 797.5, 1.05, (808.0, 736.5))
s6, n6 = build('03-detalhe-alerta.png', 390, 852, 380, 490,
               [(395, 408, 500, 421), (608, 410, 742, 425), (741, 450, 753, 462)],
               390.0, 462.25 / (9 + 10 / 60), 476.25, 1.375, (847.5, 399.25))
s5, s6 = flat_until_trigger(s5), flat_until_trigger(s6)
json.dump({'slide5': s5, 'slide6': s6}, open('data/alert-series.json', 'w'), indent=1)
print('slide5', n5, '->', len(s5), s5[:3], s5[-3:])
print('slide6', n6, '->', len(s6), s6[:3], s6[-3:])
