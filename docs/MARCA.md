# Marca e imagens

Direção visual definida em 12/11/2026, a partir das referências que o Lucas mandou (estúdios como a
Konvert, bibliotecas como coss ui e Bencho, o texto "You Don't Need Animations" de Emil Kowalski e
artes de marca feitas no Midjourney).

## Linguagem

* **Fundo:** papel quente (`#F3EEE5`) com granulado leve, na landing. O painel segue com o cinza
  claro (`--ew-bg`).
* **Tipos:** títulos em Instrument Serif (OFL, em `apps/web/public/fonts`), com o trecho principal
  em itálico laranja (`#C4472A`); a interface continua em Inter.
* **Botões:** pílulas pretas; cartões com borda fina (1 px, 10% da cor do texto) e raio de 22 px.
* **Imagens:** ilustração saturada, com granulado de impressão: céu azul-cobalto, morros verdes, sol
  laranja, casas pequenas. Uma imagem grande por tela, nunca enfeite espalhado.
* **Movimento:** só com motivo, curto (até 220 ms, saindo devagar) e um leve afundar ao tocar. Nada
  anima em quem pediu menos movimento no sistema.
* **Mascote:** o quadrado do logo com olhos (`open-bot-avatar`), laranja. Só em telas calmas, como a
  landing; nunca na tela de socorro.

## Imagens no Midjourney (V8.2)

A ilustração do topo da landing (`apps/web/src/pages/Landing/HeroArt.tsx`) é um SVG feito à mão
para não depender de imagem gerada. Para trocar por arte do Midjourney:

1. Monte um moodboard com as imagens de referência (ou passe-as como `--sref <url>`).
2. Use os prompts abaixo, em inglês (o Midjourney entende melhor):
   * **Topo da landing:** `a small white farmhouse with a red roof on a green hill, one warm lit
     window, deep cobalt blue sky, a line of cumulus clouds on the horizon, a winding cream dirt road,
     1970s Japanese airbrush illustration, risograph grain, saturated, calm --ar 16:9 --style raw`
   * **A pulseira:** `close-up of an elderly hand wearing a simple smart bracelet, soft thermal glow
     around the wrist, orange and cyan halo, black background, film grain --ar 4:5`
   * **Faixa escura:** `silhouette of an elderly woman by a window at night, warm orange light, black
     and white dithered engraving texture, a single warm glow --ar 16:9`
3. Exporte em WebP (até ~300 KB) e troque o `HeroArt` por um `<img>` com o mesmo texto alternativo.
