# Gera tools/pixel/data/person-series.json: leituras da Maria (batimentos e oxigenação) que
# reproduzem os gráficos de 24 h do slide 7 (04-pagina-pessoa.png), usadas nos fixtures dos
# testes visuais da página da pessoa.
#
# Modelo medido no slide (agora = 27/09 16:05:00, Brasília):
# - o eixo do tempo vai da primeira leitura da janela (26/09 16:09:44) até "agora", na área de
#   desenho x = 390…1298 (batimentos) e x = 390…566 (oxigenação);
# - leituras de rotina a cada 10 min a partir de 16:09:44; durante o alerta (14:32:20–14:51:00),
#   uma a cada 20 s; depois, rotina de novo (14:59:44 … 15:59:44);
# - batimentos: 60 bpm em y = 384,0 e 120 bpm em y = 226,5 (2,625 px por bpm);
# - oxigenação: 100% em y = 570,75 e 92% em y = 695,5.
#
# Uso: python tools/pixel/scripts/web-person-series.py   (a partir da raiz do repositório)
import json
import os
import sys
from datetime import datetime, timedelta, timezone

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
os.chdir(os.path.dirname(HERE))  # tools/pixel
from digitize import trace  # noqa: E402

BRT = timezone(timedelta(hours=-3))
NOW = datetime(2026, 9, 27, 16, 5, 0, tzinfo=BRT)
FIRST = datetime(2026, 9, 26, 16, 9, 44, tzinfo=BRT)
SENT = datetime(2026, 9, 27, 14, 32, 20, tzinfo=BRT)
CLOSED = datetime(2026, 9, 27, 14, 51, 0, tzinfo=BRT)


def iso(dt):
    return dt.astimezone(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.000Z')


def scale(x0, x1):
    span = (NOW - FIRST).total_seconds()
    return lambda t: x0 + (t - FIRST).total_seconds() / span * (x1 - x0)


def sample(pts, x):
    xs = np.array([p[0] for p in pts])
    ys = np.array([p[1] for p in pts])
    return float(np.interp(x, xs, ys))


# ---- batimentos ----
hr_pts = trace('04-pagina-pessoa.png', 389, 1300, 215, 395, masks=[(395, 283, 505, 298), (1143, 322, 1236, 340)])
sx_hr = scale(390.0, 1298.0)
to_bpm = lambda y: 60 + (384.0 - y) / 2.625
times = []
t = FIRST
while t < SENT - timedelta(minutes=2):  # rotina até 14:29:44
    times.append(t)
    t += timedelta(minutes=10)
FALL = datetime(2026, 9, 27, 14, 32, 5, tzinfo=BRT)
times.append(FALL)  # leitura enviada junto com o alerta (batimentos no instante da queda)
t = SENT
while t <= CLOSED:  # alerta: a cada 20 s
    times.append(t)
    t += timedelta(seconds=20)
t = datetime(2026, 9, 27, 14, 59, 44, tzinfo=BRT)
while t <= NOW:  # rotina depois do alerta
    times.append(t)
    t += timedelta(minutes=10)
# No instante da queda o traço some sob a linha laranja: o vértice é o centro do ponto laranja
# (y = 348,55 → 73,5 bpm); dali a linha sobe na vertical.
FALL_BPM = to_bpm(348.55)
hr = [[iso(t), round(FALL_BPM if t == FALL else to_bpm(sample(hr_pts, sx_hr(t))), 2)] for t in times]

# ---- oxigenação (mesmas leituras + uma leitura às 16:05:00, como no slide) ----
sp_pts = trace('04-pagina-pessoa.png', 389.5, 567, 560, 700, masks=[(383, 574, 445, 590)])
sx_sp = scale(390.0, 566.0)
to_pct = lambda y: 100 - (y - 570.75) / 15.59375
sp_times = times + [NOW]
spo2 = [[iso(t), round(min(100.0, to_pct(sample(sp_pts, sx_sp(t)))), 2)] for t in sp_times]

out = {
    'description': 'Leituras da Maria digitalizadas do slide 7 (fixture visual). Horários em UTC.',
    'now': iso(NOW),
    'first': iso(FIRST),
    'hr24h': hr,
    'spo2_24h': spo2,
}
os.makedirs('data', exist_ok=True)
with open('data/person-series.json', 'w', encoding='utf-8') as f:
    json.dump(out, f, ensure_ascii=False, indent=0)
print('hr points', len(hr), hr[0], hr[-1])
print('spo2 points', len(spo2), spo2[0], spo2[-1])
