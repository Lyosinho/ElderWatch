# Gera tools/pixel/reference/06b-celular-socorro.png, a referência da tela de socorro no celular
# (slide 9): recorte da tela do telefone da direita de 06-celular.png (x 942–1602, y 82–1510), que
# corresponde a 390 × 844 px CSS com densidade 1,6923 (660 × 1428 px).
#
# Máscaras (pixels transparentes ficam fora da comparação, ver compareWithReference em
# apps/web/e2e/helpers.ts) — são partes do aparelho/sistema, não da página:
#   - barra de status com a ilha (hora, sinal, bateria): linhas 0–95, ou 0–56,7 px CSS;
#   - indicador de início (a barrinha embaixo): linhas 1390–1427, ou 821,4–844 px CSS;
#   - cantos arredondados da tela nas linhas 1356–1389 (largura por linha em CORNER, simétrica).
# Uso: python tools/pixel/scripts/web-mobile-ref.py [saída.png]
import os
import sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
REF = os.path.join(HERE, '..', 'reference')
CROP = (942, 82, 1602, 1510)
STATUS_BAR = 96
HOME_INDICATOR = 1390
CORNER_FROM = 1356
CORNER = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9]

img = Image.open(os.path.join(REF, '06-celular.png')).convert('RGB').crop(CROP)
rgba = np.dstack([np.asarray(img), np.full((img.height, img.width), 255, np.uint8)])
rgba[:STATUS_BAR, :, 3] = 0
rgba[HOME_INDICATOR:, :, 3] = 0
for i, w in enumerate(CORNER):
    rgba[CORNER_FROM + i, :w, 3] = 0
    rgba[CORNER_FROM + i, img.width - w:, 3] = 0
out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(REF, '06b-celular-socorro.png')
Image.fromarray(rgba, 'RGBA').save(out)
print(out, img.size)
