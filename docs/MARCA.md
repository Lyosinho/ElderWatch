# Marca e imagens

Direção visual de 12/11/2026, a partir das referências que o Lucas mandou (Konvert, coss ui, Bencho,
o texto "You Don't Need Animations" de Emil Kowalski e artes de marca feitas no Midjourney) e de uma
revisão com as regras de impeccable, Hallmark e frontend-design. A pesquisa completa está fora do
repositório, em `ElderWatch-QA\design-research`.

## Linguagem

* **Fundo:** papel quente (`#F3EEE5`) com granulado leve (opacidade 0,07) na landing e no login. O
  painel segue no cinza claro (`--ew-bg`), que é o dos slides.
* **Tipos:** títulos de telas calmas em Instrument Serif (`--ew-font-serif`, OFL, em
  `apps/web/public/fonts`): a landing, o login e a saudação do celular. O título fica numa cor só,
  sem trecho em itálico colorido. Interface, números e a tela de socorro usam Inter.
* **Cor:** o acento da marca é o azul-cobalto (`#0441A7`), em links, horários, ícones e foco. O
  laranja é do alerta e do botão SOS; numa tela calma, ele só aparece no cartão de alerta de exemplo.
* **Botões e cartões:** pílula preta sobre o papel e pílula creme sobre a arte. Cartões com raio de
  20 a 28 px e borda fina.
* **Texto:** nada de rótulo em cima do título, de "A · B · C" no rodapé ou de seta colada no link.
  Número, depoimento e nome de parceiro, só se forem verdadeiros. Exemplos sempre com nomes fictícios.

## A casa

Todas as ilustrações são do mesmo lugar: uma casa mineira (paredes brancas, telha colonial, janelas
azuis), um ipê-amarelo, mar de morros e estrada de terra, sob céu cobalto. O estilo é de aerógrafo dos
anos 70 com granulado de risografia. A janela só aparece acesa (laranja) nas imagens da noite, com
o vidro inteiro aceso. De dia, o vidro fica escuro, com a grade vermelho-tijolo. Nos cartões-postais
e na noite, a casa aparece de lado, com uma janela na frente e outra na parede do lado. No topo da
landing, a fachada aparece de frente, com a porta entre duas janelas. O barrado da base contorna a
casa toda.

| Uso | Arquivos em `apps/web/src/assets/casa` | Formato |
|---|---|---|
| Topo da landing (computador) | `hero-largo-1600`, `hero-largo-2400` | 2:1, céu vazio em cima para o título |
| Topo da landing (celular) e login | `hero-alto-1152` | 3:4 |
| Faixa da noite | `noite-1600` | a mesma casa à noite, pontilhada |
| Início no celular | `postal-manha`, `postal-tarde`, `postal-noite` (1200) | escolhido pela hora (`dayPeriod`) |

* As imagens foram geradas no próprio PC (RTX 4060 Ti), com o ComfyUI em `D:\ai` e o modelo
  Z-Image-Turbo (Tongyi-MAI, Apache-2.0), cerca de 13 s por imagem. O script `D:\ai\ew\gen.cmd` e
  os prompts em `D:\ai\ew\prompts` refazem a série. Para a mesma casa aparecer em todas, cada
  prompt repete a mesma descrição e a posição vem de um esboço de cores refeito pelo modelo
  (img2img); a faixa da noite ganhou um pontilhado por cima.
* Na web vão em AVIF e WebP, pelo `<picture>`, no tamanho de cada tela:
  `tools/imagens/web_images.py` corta na proporção e grava os dois formatos.

## A pulseira

Renders do modelo 3D (Blender 5.2, projeto em `Documents\elderwatch-hero`), com fundo transparente e
sombra de contato: luz quente, preenchimento cobalto e o anel SOS aceso. Ficam em
`apps/web/src/pages/Landing/assets` (`pulseira-*`).

## Movimento

* Só com motivo, e curto: até 220 ms no app, com ease-out (`cubic-bezier(0.23, 1, 0.32, 1)`), e um
  leve afundar (`scale(0.97)`) ao tocar.
* Abas do celular: a pílula branca desliza até a aba tocada (View Transitions).
* Avisos (toast): sobem em 160 ms e saem descendo em 140 ms, acima das abas.
* Landing: o título e o cartão de alerta entram uma vez; o anel de 15 s esvazia enquanto o passo
  entra na tela, pela rolagem e sem JavaScript.
* Com "menos movimento" no sistema, nada disso anima.

## Mascote

O quadrado do logo com olhos (`open-bot-avatar`), laranja. Só em telas calmas (a faixa da noite da
landing); nunca na tela de socorro.

## Tela de socorro

Sem ilustração e sem mascote: laranja, o nome em negrito, o tempo desde o alerta e os botões
arredondados. No Android, a tela cheia do alarme segue o mesmo desenho, com dois anéis de sinal em
volta do logo.
