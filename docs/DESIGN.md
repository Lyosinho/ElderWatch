# Design do painel

As telas dos slides foram medidas pixel a pixel (imagens 2880×1800 = 1440×900 @2x; celular
660×1428 px = 390×844 @1,6923). Os valores abaixo são a base dos tokens de
`apps/web/src/styles/tokens.css`. Medidas em px CSS.

## Ferramentas de medição (`tools/pixel`)

| Script | Uso |
|--------|-----|
| `scripts/font-match.mjs <ref> <x0,y0,x1,y1 @2x> "<texto>"` | encontra tamanho, peso, espaçamento e `opsz` de um trecho |
| `scripts/font-match-batch.mjs <amostras.json>` | o mesmo, em lote |
| `scripts/ink-lines.py <ref> x0 y0 x1 y1` | lista linhas de texto/ícones de uma região (posição e cor da tinta) |
| `scripts/compare.mjs` | captura uma rota do painel (com fixtures) e compara com a tela de referência (diferença e sobreposição) |
| `scripts/live-compare.mjs` | o mesmo, mas com o painel ligado ao backend real (cenário dos slides e relógio fixo) |
| `scripts/web-shot.mjs <fixture> <LxA> <saida.png>` | captura uma tela em qualquer tamanho (usada nas imagens do README) |

As referências ficam em `tools/pixel/reference/` (`01-visao-geral.png` … `06-celular.png`, e
`06b-celular-socorro.png`, o recorte da tela do celular do slide 9).
Elas têm uma moldura de apresentação (borda de ~1,5 px `#cbd3d5` e cantos arredondados
transparentes) que **não** faz parte do painel; a comparação ignora 3 px nas bordas.

## Tipografia

* Família: **Inter 4.1** (arquivo variável oficial, `InterVariable.woff2`), servida localmente.
* `font-feature-settings: 'cv11'` em todo o documento (o "a" de um andar aparece em todos os
  textos das telas, inclusive títulos).
* Números de painel (relógio, horários, métricas, tabela, eixos, cronômetro) usam
  `font-variant-numeric: tabular-nums` (o "1" com base). Textos corridos não.
* `-webkit-font-smoothing: antialiased`.

Escala medida (tamanho / peso / espaçamento). Pesos: 400 regular, 500 médio, 600 seminegrito.

| Papel | Exemplo | Tamanho | Peso | Espaçamento |
|-------|---------|---------|------|-------------|
| Título da página | "Boa tarde, Ana", "Histórico de alertas", "Maria Aparecida" | 31 px | 600 | −0,015 em |
| Título do alerta (herói grande) | "Maria Aparecida pode ter caído" | 34,25 px | 600 | −0,01 em |
| Título do alerta (herói compacto) | idem, tela de detalhe | 28,25 px | 600 | −0,01 em |
| Título de card | "Agora", "Hoje", "Quem recebe os alertas" | 19,75 px | 600 | −0,02 em |
| Subtítulo da página | "Ninguém precisa de ajuda agora…" | 15,25 px | 400 | −0,01 em |
| Texto do herói | "A pulseira sentiu um impacto forte…" | 16,25 px | 400 | 0 |
| Nome (tabela, contato) | "Maria Aparecida", "Pedro Souza" | 15 px | 600 | 0 |
| Item de navegação | "Visão geral" | 15,25 px | 500 | −0,005 em |
| Nome na barra lateral | "Maria Aparecida" | 15,25 px | 500 | −0,01 em |
| Texto principal de lista | "A pulseira da Helena está com 18%…" | 14,5 px | 400 | 0 |
| Botão | "Adicionar", "Ligar para Maria" | 14,75 px | 600 | 0 |
| Secundário | "78 anos, mora sozinha", "Celular, após 1 min…" | 13–13,5 px | 400 | 0 |
| Metadado de card | "Pulseiras sincronizadas há poucos segundos" | 13,75 px | 400 | −0,01 em |
| Cabeçalho de tabela | "Batimentos, últimas 6 horas" | 12,75–13,25 px | 400 | 0 |
| Seção da barra lateral | "Pessoas" | 13,5 px | 400 | −0,02 em |
| Eixos de gráfico | "100", "18:00" | 12 px | 400 | 0 (tabular) |
| Relógio | "14:30" | 21,75 px | 600 | 0 (tabular) |
| Métrica grande | "118 bpm" | 36 px | 600 | −0,02 em (tabular) |
| Cronômetro do anel | "0:42" | 40 px | 600 | 0 (tabular) |
| Valor na tabela | "74 bpm", "97%" | 17,25 px | 600 | −0,02 em (tabular) |
| Iniciais do avatar 40 px | "MA" | 14 px | 600 | 0 |

Os valores são o ponto de partida: cada tela é ajustada até a sobreposição com a referência
coincidir. Em caso de dúvida, rode `font-match.mjs` no trecho.

## Cores

| Token | Valor | Uso |
|-------|-------|-----|
| `--ew-bg` | `#edf0f0` | fundo da área de conteúdo |
| `--ew-surface` | `#ffffff` | cards |
| `--ew-sidebar` | `#3a4346` | barra lateral |
| `--ew-sidebar-active` | `#444e52` | item ativo na barra lateral |
| `--ew-sidebar-divider` | `#536064` | divisórias da barra lateral |
| `--ew-sidebar-avatar` | `#5a676b` | avatar do usuário |
| `--ew-text` | `#1c2326` | texto principal |
| `--ew-text-2` | `#5e6a6e` | texto secundário |
| `--ew-text-3` | `#8a9598` | placeholder, eixos claros |
| `--ew-on-dark` | `#eef1f1` | texto principal na barra lateral |
| `--ew-on-dark-2` | `#a7b1b3` | texto secundário na barra lateral |
| `--ew-border` | `#dce1e2` | divisórias e bordas de botões/campos |
| `--ew-avatar` | `#dde3e4` | avatar de iniciais |
| `--ew-band` | `#eef2f1` | faixa normal nos gráficos |
| `--ew-track` | `#e6eaeb` | trilho das barras de tempo de resposta |
| `--ew-ink` | `#3a4346` | linhas de gráfico, barras de resposta |
| `--ew-green` / `--ew-green-tint` / `--ew-green-text` | `#2f8a62` / `#e3f1ea` / `#1f6647` | tudo bem, bateria, "Ativa" |
| `--ew-purple` / `--ew-purple-tint` / `--ew-purple-text` | `#7b61c9` / `#efecfa` / `#5a43a8` | atenção com a pulseira |
| `--ew-orange` / `--ew-orange-dark` / `--ew-orange-text` | `#e0602e` / `#c05227` / `#b84a1e` | alerta |
| `--ew-orange-tint` / `--ew-orange-hatch` | `#fcefe8` / `#f8d9c9` | janela de 15 s hachurada |
| `--ew-disabled` | `#afb1b2` | botão desabilitado |
| `--ew-focus` | `#2f8a62` | anel de foco do teclado (2 px) em todos os controles |

Semântica fixa: **verde** = tudo bem; **roxo** = algo com a pulseira (bateria, fora do pulso,
sem sinal); **laranja** = alguém pode precisar de ajuda. Nenhuma outra cor de estado.

## Grade (1440×900)

* Barra lateral: 280 px, fundo `--ew-sidebar`, altura total.
* Conteúdo: margens laterais de 44 px (cards de x = 324 a 1396, largura 1072).
* Cards: fundo branco, raio 20 px, sem borda nem sombra, preenchimento horizontal 28 px.
* Espaço entre cards: 26 px (visão geral, página da pessoa), 20 px (alerta e detalhe),
  22 px (histórico) — cada tela segue a sua referência.
* Divisórias: 1 px `--ew-border`.

### Barra lateral
* Logo: ícone 29×29 em (28,5; 28,5), texto "ElderWatch" a partir de x = 71.
* "Pessoas" em y ≈ 92 (topo da tinta), x = 29.
* Itens de pessoa: caixa x = 18, largura 244, altura 65,5, primeiro em y = 117; passo 67,5.
  Anel de estado 20 px (traço ~2,75 px) com borda esquerda em x = 28; nome a partir de x = 62,5.
  Item ativo: fundo `--ew-sidebar-active`; item em alerta: fundo `--ew-orange` com ícone de alvo
  branco.
* Divisória em y = 621,5 (x 18–262).
* Navegação: itens de 40 px de altura (x = 18, largura 244), primeiro em y = 640,5, passo 41,5;
  ícone 16 px em x ≈ 29,5, rótulo em x = 58–59. Ativo: fundo `--ew-sidebar-active`, texto
  `--ew-on-dark`; inativo: `--ew-on-dark-2`.
* Divisória em y = 817,5. Usuário: avatar 36 px em (28; 838,5), nome em x = 76.

### Componentes base
* Avatar de iniciais: círculo `--ew-avatar`, 40 px (tabela), 36 px (contatos), 84 px (página
  da pessoa), 26 px (histórico); iniciais em `--ew-text`, seminegrito.
* Barra de bateria: 194 × 8 px, extremidades arredondadas; verde sobre `--ew-green-tint`; roxa
  sobre `--ew-purple-tint` quando ≤ 20%.
* Selo ("Ativa", "Tudo bem agora", "No pulso"): fundo `--ew-green-tint`, texto
  `--ew-green-text`, ícone de anel verde.
* Botão secundário ("Adicionar", "Ligar para Maria", filtros): fundo branco, borda 1 px
  `--ew-border`, raio ~10 px, ícone à esquerda.
* Botões do herói de alerta: branco com texto laranja; contorno branco translúcido; laranja
  escuro (`--ew-orange-dark`) com texto branco.
* Gráficos: linha `--ew-ink` ~1,5 px, faixa normal `--ew-band` com rótulo, marcador de queda
  em laranja (linha vertical + ponto), ponto final com rótulo do último valor.

## Celular (390×844)

Tela de socorro (slide 9): fundo laranja em tela cheia, anel com cronômetro centralizado,
título em duas linhas (32,75 px, 600), texto (17,25 px), caixa de informações (laranja escuro
translúcido, raio ~16 px) com casa e chave, três botões de 59 px de altura e 338 px de largura
(margens 26 px, espaço 12 px) e o link "Abrir o painel completo" sublinhado.

## Telas sem referência nos slides

Login, Pulseiras, Detalhe da pulseira, Firmware, Ajustes, Usuários e Batimentos por período
seguem exatamente a mesma linguagem: barra lateral, título de página de 31 px, subtítulo de
15,25 px, cards brancos de raio 20 px com títulos de 19,75 px, tabelas com cabeçalho de
13 px, botões secundários brancos com borda, selos verde/roxo/laranja e nenhuma cor nova.
No celular, a barra lateral vira uma barra superior com menu, os cards ficam empilhados com
margem de 16 px e as tabelas viram listas.

## Acessibilidade
* Contraste AA em todos os textos (as cores medidas atendem).
* Estados nunca dependem só da cor: sempre há texto ("Bateria em 14%", "Pode ter caído").
* Alvos de toque ≥ 44 px no celular; foco visível; `prefers-reduced-motion` respeitado.
* Textos em linguagem do dia a dia, sem termos técnicos nem diagnóstico (RN09).
