import sys, json, numpy as np
from datetime import datetime, timedelta, timezone
from PIL import Image, ImageDraw
sys.path.insert(0, 'scripts')
from digitize import trace
BRT = timezone(timedelta(hours=-3))
def iso(dt): return dt.astimezone(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.000Z')
def overlay(ref, pts, box, name):
    im = Image.open('reference/'+ref).convert('RGB')
    d = ImageDraw.Draw(im)
    for (x, y, *_ ) in pts:
        d.point((x*2, y*2), fill=(255, 0, 255))
    x0,y0,x1,y1 = box
    im.crop((int(x0*2),int(y0*2),int(x1*2),int(y1*2))).save('out/ov_'+name+'.png')
def interp(xs, ys, x):
    return float(np.interp(x, xs, ys))
out = {}
# ---- A) Batimentos 24 h (página da pessoa; agora = 27/09 16:05) ----
now7 = datetime(2026,9,27,16,5,0,tzinfo=BRT)
pA = trace('04-pagina-pessoa.png', 389, 1300, 215, 395, masks=[(395,283,505,298),(1143,322,1236,340)])
overlay('04-pagina-pessoa.png', pA, (380,200,1310,400), 'hr24')
X_END, PXH = 1297.4, 38.0
tA = [ now7 - timedelta(hours=(X_END-x)/PXH) for (x,_,_,_) in pA ]
vA = [ 60 + (384.0 - y)/2.625 for (_,y,_,_) in pA ]
out['person_hr24_trace'] = [[iso(t), round(v,2)] for t,v in zip(tA, vA)]
# ---- B) Oxigenação 24 h ----
pB = trace('04-pagina-pessoa.png', 389.5, 565, 560, 700, masks=[(383,574,420,588)])
overlay('04-pagina-pessoa.png', pB, (350,550,620,710), 'spo2')
X_END_B, PXH_B = 564.5, 7.28125
out['person_spo2_trace'] = [[iso(now7 - timedelta(hours=(X_END_B-x)/PXH_B)), round(100 - (y-570.75)/15.5625, 2)] for (x,y,_,_) in pB]
# ---- C) Sparklines da visão geral (agora = 27/09 14:30) ----
now4 = datetime(2026,9,27,14,30,0,tzinfo=BRT)
spark = {}
for key, (y0, y1, last) in {'maria': (234, 278, 74), 'jose': (310.5, 354.5, 69), 'helena': (387, 431, 71)}.items():
    p = trace('01-visao-geral.png', 704, 850, y0, y1)
    overlay('01-visao-geral.png', p, (700, y0-4, 856, y1+4), 'spark_'+key)
    xs = [q[0] for q in p]; ys = [q[1] for q in p]
    spark[key] = {'xStart': xs[0], 'xEnd': xs[-1], 'yTop': min(ys), 'yBottom': max(ys), 'points': [[round(x,1), round(y,2)] for x,y in zip(xs,ys)]}
out['overview_sparklines_trace'] = spark
# ---- D) Gráfico do alerta, slide 5 (agora = 14:33:02) ----
pD = trace('02-alerta-chegando.png', 390, 830, 735, 805, masks=[(395,756,500,770),(718,754,764,768)])
overlay('02-alerta-chegando.png', pD, (350,700,900,840), 'alert5')
t0 = datetime(2026,9,27,14,25,0,tzinfo=BRT)
out['alert5_trace'] = [[iso(t0 + timedelta(minutes=(x-390.25)/54.0)), round(60 + (797.25-y)/1.05, 2)] for (x,y,_,_) in pD]
# ---- E) Gráfico do detalhe, slide 6 (agora = 14:34:10) ----
pE = trace('03-detalhe-alerta.png', 390, 856, 375, 490, masks=[(395,408,500,421),(608,410,740,425)])
overlay('03-detalhe-alerta.png', pE, (350,370,940,520), 'alert6')
out['alert6_trace'] = [[iso(t0 + timedelta(minutes=(x-390.25)/50.25)), round(60 + (476.0-y)/1.375, 2)] for (x,y,_,_) in pE]
json.dump(out, open('out/slides_traces.json','w'), indent=0)
for k,v in out.items():
    if isinstance(v, list): print(k, len(v), v[0], v[-1])
    else: print(k, {kk: (len(vv['points']), vv['points'][0], vv['points'][-1]) for kk,vv in v.items()})
