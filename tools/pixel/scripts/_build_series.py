# Gera tools/pixel/data/slides-series.json a partir dos traços digitalizados dos slides.
import json, numpy as np
from datetime import datetime, timedelta, timezone
BRT = timezone(timedelta(hours=-3))
def iso(dt): return dt.astimezone(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.000Z')
def parse(s): return datetime.strptime(s, '%Y-%m-%dT%H:%M:%S.000Z').replace(tzinfo=timezone.utc)
T = json.load(open('out/slides_traces.json'))
def series_fn(tr):
    ts = np.array([parse(t).timestamp() for t,_ in tr]); vs = np.array([v for _,v in tr])
    order = np.argsort(ts); ts, vs = ts[order], vs[order]
    return lambda dt: float(np.interp(dt.timestamp(), ts, vs))
hr24 = series_fn(T['person_hr24_trace'])
spo2 = series_fn(T['person_spo2_trace'])
a6 = series_fn(T['alert6_trace'])
a5 = series_fn(T['alert5_trace'])
now7 = datetime(2026,9,27,16,5,tzinfo=BRT)
fall = datetime(2026,9,27,14,32,5,tzinfo=BRT)
sent = datetime(2026,9,27,14,32,20,tzinfo=BRT)
closed = datetime(2026,9,27,14,51,0,tzinfo=BRT)
grid = [now7 - timedelta(minutes=10*k) for k in range(144, -1, -1)]
maria_hr, maria_spo2 = [], []
for t in grid:
    if fall <= t < closed: continue
    v = hr24(t); s = spo2(t)
    if t == datetime(2026,9,27,14,25,tzinfo=BRT): v = 75.0   # "Antes da queda, 75"
    maria_hr.append([iso(t), int(round(v))]); maria_spo2.append([iso(t), int(round(min(100, s)))])
hr_alert, spo2_alert = [], []
t = sent
while t <= closed:
    if t <= datetime(2026,9,27,14,34,10,tzinfo=BRT): v = a6(t)
    else: v = hr24(t)
    s = 95 if t <= datetime(2026,9,27,14,36,tzinfo=BRT) else 96
    hr_alert.append([iso(t), int(round(v))]); spo2_alert.append([iso(t), s])
    t += timedelta(seconds=20)
# valores exatos dos slides
def setv(arr, hhmmss, val):
    key = iso(datetime(2026,9,27,*map(int, hhmmss.split(':')), tzinfo=BRT))
    for p in arr:
        if p[0] == key: p[1] = val; return
    raise SystemExit('ponto não encontrado ' + hhmmss)
setv(hr_alert, '14:33:00', 118)   # slide 5: "118 bpm"
setv(hr_alert, '14:34:00', 116)   # slide 6: "116 bpm"
# sparklines (formato dos slides, 37 pontos de 08:30 a 14:30)
now4 = datetime(2026,9,27,14,30,tzinfo=BRT)
spark = {}
for key, last in (('maria', 74), ('jose', 69), ('helena', 71)):
    tr = T['overview_sparklines_trace'][key]
    xs = np.array([p[0] for p in tr['points']]); ys = np.array([p[1] for p in tr['points']])
    # grade de vértices ajustada aos cantos da linha (ver web: Sparkline padLeft/padRight)
    grid = json.load(open('out/spark_grid.json'))[key]
    sx = np.linspace(grid[0], grid[1], 37)
    sy = np.interp(sx, xs, ys)
    vals = last + (sy[-1] - sy) * 0.5
    spark[key] = [[iso(now4 - timedelta(minutes=10*(36-i))), round(float(v), 1)] for i, v in enumerate(vals)]
    spark[key][-1][1] = float(last)
dense = lambda tr: [[t, round(v, 1)] for t, v in tr]
out = {
  'description': 'Séries digitalizadas das telas dos slides (dados fictícios). Horários em UTC; fuso de exibição America/Sao_Paulo.',
  'maria': {
    'hrRoutine': maria_hr, 'spo2Routine': maria_spo2, 'hrAlert': hr_alert, 'spo2Alert': spo2_alert,
    'fallAt': iso(fall), 'sentAt': iso(sent), 'closedAt': iso(closed),
  },
  'jose': {'hr6h': spark['jose']},
  'helena': {'hr6h': spark['helena']},
  'fixtures': {
    'overviewSparklines': spark,
    'alert5Readings': dense(T['alert5_trace']),
    'alert6Readings': dense(T['alert6_trace']),
  },
}
json.dump(out, open('data/slides-series.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('maria hrRoutine', len(maria_hr), maria_hr[0], maria_hr[-1])
print('maria hrAlert', len(hr_alert), hr_alert[:4], hr_alert[-1])
print('spark maria', spark['maria'][:3], spark['maria'][-2:])
