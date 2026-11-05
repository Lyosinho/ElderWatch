import numpy as np, sys
from PIL import Image
from scipy import ndimage
R='reference/'
def cards(name, color=(255,255,255), tol=2, min_area=20000):
    a=np.asarray(Image.open(R+name).convert('RGB')).astype(int)
    m=(np.abs(a-np.array(color)).sum(axis=2)<=tol)
    lab,n=ndimage.label(m)
    objs=ndimage.find_objects(lab)
    out=[]
    for i,sl in enumerate(objs):
        ys,xs=sl
        area=(lab[sl]==i+1).sum()
        if area<min_area: continue
        out.append((xs.start/2,ys.start/2,(xs.stop-xs.start)/2,(ys.stop-ys.start)/2,area))
    out.sort(key=lambda r:(r[1],r[0]))
    return out
for f in ['01-visao-geral.png','02-alerta-chegando.png','03-detalhe-alerta.png','04-pagina-pessoa.png','05-historico.png']:
    print('==',f,'(css px: x,y,w,h)')
    for c in cards(f): print('  white  x=%.1f y=%.1f w=%.1f h=%.1f'%c[:4])
    for c in cards(f,(0xe0,0x60,0x2e),3): print('  orange x=%.1f y=%.1f w=%.1f h=%.1f'%c[:4])
