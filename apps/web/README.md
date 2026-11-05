# Painel web do ElderWatch (`apps/web`)

Painel responsivo (PWA) de quem cuida: alertas em tempo real, pessoas acompanhadas, histórico,
pulseiras e ajustes. React 19 + Vite + React Router 7 + TanStack Query 5 + CSS Modules.
O visual reproduz as telas da apresentação (`tools/pixel/reference/`) em 1440×900 @2x.

## Rodando

```bash
pnpm --filter @elderwatch/web dev          # http://localhost:5173 (proxy de /api para :3000)
pnpm --filter @elderwatch/web test         # testes unitários (Vitest + jsdom)
pnpm --filter @elderwatch/web typecheck
pnpm --filter @elderwatch/web build        # dist/ (servido pelo backend em produção)
pnpm --filter @elderwatch/web e2e                     # tudo: fluxos + fidelidade visual (42 testes)
pnpm --filter @elderwatch/web e2e --project=pixel   # só as telas 1440×900 dos slides
pnpm --filter @elderwatch/web e2e --project=pixel-mobile   # só a tela do celular (slide 9)
```

Os testes do Playwright sobem um Vite próprio na porta `PW_PORT` (padrão 5180).

`API_URL` muda o destino do proxy (padrão `http://localhost:3000`).

## Estrutura

```
src/
├── main.tsx, App.tsx        # entrada e rotas (telas carregadas sob demanda)
├── styles/                  # tokens.css (cores, raios, grade, tipografia), global.css, typography.css
├── api/
│   ├── client.ts            # fetch com cookie, X-Requested-With nas escritas, ApiError em pt-BR, 401 → /entrar
│   ├── clock.ts             # relógio do servidor (serverNow, useNow)
│   ├── keys.ts              # chaves do React Query
│   ├── hooks.ts             # um hook por rota de docs/API.md (consultas e mutações)
│   └── sse.ts               # /api/stream: reconexão, invalidação por evento, estado da conexão
├── lib/                     # textos de estado e do resumo do dia, alarme, aba piscando, push, media queries
├── layout/                  # AppShell (barra lateral / barra superior + gaveta), Sidebar, PageHeader, sessão
├── components/              # componentes base (catálogo abaixo)
└── pages/<Tela>/            # uma pasta por tela
public/                      # fontes Inter, sw.js (push), manifest, ícones, favicons
e2e/                         # fixtures da API por slide, teste visual (pixel.spec.ts) e utilitários
```

## Como adicionar ou substituir uma tela

1. Crie (ou substitua) `src/pages/<Nome>/<Nome>Page.tsx` com `export default`.
2. A rota já existe em `App.tsx` para todas as telas do painel; para uma nova, adicione-a lá.
3. Use `PageHeader` para o título (31 px, topo das maiúsculas em y = 40) e `Card`/`CardHeader`
   para os blocos. Dados vêm dos hooks de `src/api/hooks.ts`; textos com os formatadores de
   `@elderwatch/shared` (`formatTime`, `formatAgo`, `describeContact`…) — não reimplemente.
4. Se a tela existe nos slides, crie o fixture e rode a comparação (abaixo).

A visão geral em modo alerta fica em `src/pages/AlertTakeover/` (a página `Overview` a usa
quando `overview.activeAlerts` não está vazio).

## Fidelidade visual (pixel perfect)

As referências são capturas 2× do Chrome. Para comparar do mesmo jeito, o Chromium é aberto
com densidade **nativa** (`--force-device-scale-factor=2`, sem emulação do Playwright): a
emulação arredonda caixas para pixels CSS inteiros e desloca bordas em meio pixel.

```bash
# 1. gere/atualize os fixtures a partir de docs/CENARIO_SLIDES.md e tools/pixel/data
node tools/pixel/scripts/web-build-fixtures.mjs
# 2. sirva o painel numa porta própria
pnpm --filter @elderwatch/web exec vite --port 5180 --strictPort
# 3. compare (gera screenshot, diff, overlay 50% e lado a lado em tools/pixel/out/<nome>)
node tools/pixel/scripts/compare.mjs --fixtures apps/web/e2e/fixtures/slide-04-overview.json
# ajustes finos: deslocamento de cada linha de texto entre referência e captura
python tools/pixel/scripts/web-align.py tools/pixel/reference/01-visao-geral.png tools/pixel/out/slide-04-overview/screenshot.png 320 30 1400 110
# caixas reais dos elementos
node tools/pixel/scripts/web-boxes.mjs apps/web/e2e/fixtures/slide-04-overview.json "main h1" "section h2"
# outras larguras (sem comparação)
node tools/pixel/scripts/web-shot.mjs apps/web/e2e/fixtures/slide-04-overview.json 390x844 out.png --full
```

Fixture = `{ name, reference, time, path, viewport, routes: { "GET /api/...": corpo } }`. As
rotas sem fixture respondem 404 e aparecem no resumo. `e2e/fixtures/fixtures.test.ts` valida
cada corpo contra os esquemas Zod do contrato. Os fixtures são gerados por
`tools/pixel/scripts/web-build-fixtures.mjs` (slide 4 e auxiliares), `web-build-fixtures-alert.mjs`
(slides 5, 6 e 9 e estados de alerta), `web-build-fixtures-person.mjs` (slides 7 e 8, batimentos)
e `web-build-fixtures-admin.mjs` (login, pulseiras, firmware e ajustes).

Resultado atual (pixels diferentes em relação aos slides; só antisserrilhamento e posição
subpixel de glifos — a sobreposição 50% não mostra fantasmas):

| Tela | Diferença | Projeto |
|------|-----------|---------|
| Visão geral (slide 4) | 0,29% | `pixel` |
| Alerta chegando (slide 5) | 0,41% | `pixel` |
| Detalhe do alerta (slide 6) | 0,49% | `pixel` |
| Página da pessoa (slide 7) | 0,37% | `pixel` |
| Histórico (slide 8) | 0,38% | `pixel` |
| Socorro no celular (slide 9) | 0,46% | `pixel-mobile` |

O teste falha acima de 0,6% (ajustável por fixture com `maxMismatchPct`). A tela do celular é
comparada com `tools/pixel/reference/06b-celular-socorro.png` (recorte do slide 9, refeito por
`web-mobile-ref.py`) com máscaras na barra de status e no indicador de início, que são do
sistema do telefone.

Dicas de medição: valores de layout em múltiplos de 0,25 px (o Chrome trabalha em 1/64 px e
alinha bordas ao pixel do dispositivo); o topo da tinta de uma linha pode ser um acento (Ú),
então compare sempre o mesmo texto com `web-align.py` em vez de calcular a partir da métrica.

## Catálogo de componentes (`src/components`)

| Componente | Props principais | Uso |
|------------|------------------|-----|
| `Card`, `CardHeader` | `as`, `flush` / `title`, `meta`, `action`, `titleId` | blocos brancos (raio 20, padding 24,5/28); meta alinhada pela linha de base do título |
| `Avatar` | `name` ou `initials`, `size` 26/36/40/84, `tone` light/dark | iniciais em círculo |
| `StatusRing`, `MiniRing` | `tone` ok/attention/alert/inactive | anel de 20 px da barra lateral; anel dos selos |
| `Badge` | `tone` green/purple/orange/neutral, `ring` | "Ativa", "No pulso", "Tudo bem agora" |
| `Button` | `variant` secondary/primary/danger/ghost/heroWhite/heroOutline/heroDark, `size` sm/md/lg/xl, `icon`, `href`, `block`, `loading` | `md` = 36 px e 14 px (como "Adicionar"); `lg` 46 px e `xl` 59 px para o herói e o celular |
| `ProgressBar` | `value`, `tone` green/purple/ink/orange, `width`, `height` | bateria (194×8) e tempo de resposta |
| `Sparkline` | `data` (`[t, v][]`), `width`, `height`, `fluid`, `padLeft/Right/Y`, `dotRadius` | batimentos de 6 h (extensão dos dados ocupa toda a caixa) |
| `LineChart` | `data`, `xDomain`, `yDomain`, `height`, `plot`, `yTicks`, `xTicks`, `band`, `marker`, `endLabel`, `width` (ou largura do contêiner) | gráficos de batimentos/oxigenação com faixa normal e marcador de queda |
| `Modal` | `open`, `onClose`, `title`, `description`, `footer`, `width`, `dismissible` | diálogos acessíveis (foco preso, Esc, folha no celular) |
| `TextField`, `TextArea`, `SelectField`, `RadioCards`, `Checkbox`, `Switch`, `FieldError` | `label`, `hint`, `error` (+ props nativas); `RadioCards`: `options`, `value`, `onChange`, `columns` | formulários; `RadioCards` = "Está bem / Recebeu ajuda / Alarme falso" |
| `ToastProvider`, `useToast` | `show(texto, tom)` | avisos rápidos |
| `EmptyState`, `Skeleton` | `title`, `icon`, `action` / `width`, `height` | estados vazios e carregamento |
| `Logo`, `LogoMark` | `size`, `color` | marca do ElderWatch |

Layout: `PageHeader` (`title`, `subtitle`, `aside`, `leading`), `useSession()` (usuário,
conexão, alarme), `PagePlaceholder`.

Utilitários: `personStatus()` (texto e cor de cada pessoa), `feedItemText()` (frases do dia),
`useAlarm()` / `useAudioUnlock()`, `useTabAttention()`, `subscribeToPush()`,
`useMediaQuery(COMPACT_QUERY)`.

### Administração (`src/components/admin`)

Usados por Pulseiras, Detalhe da pulseira, Versões de firmware e Ajustes (telas sem referência nos
slides, desenhadas na mesma linguagem — ver `docs/TELAS.md`).

| Componente | Props principais | Uso |
|------------|------------------|-----|
| `DataTable` | `columns` (`header`, `width`, `cell`, `primary`, `mobileLabel`, `mobileStack`, `interactive`), `rows`, `rowKey`, `rowHref` ou `onRowClick`, `muted`, `density` | tabela no padrão do card "Agora"; linha inteira clicável; vira lista de cartões abaixo de 1024 px |
| `KeyValueList` | `items` (`label`, `value`, `attention`), `labelWidth` | linhas "Wi-Fi — Souza_Casa, sinal bom" do card "Pulseira" (slide 7) |
| `ActionMenu` | `items` (`label`, `onSelect`, `icon`, `danger`, `disabled`, `hint`), `ariaLabel` | menu "⋯" acessível por teclado |
| `ConfirmModal` | `title`, `description`, `confirmLabel`, `tone`, `requireText`, `busy`, `error` | confirmações; `requireText` exige digitar (ex.: o nome da pessoa) |
| `TokenReveal`, `CopyButton` | `token`, `serial`, `apiBaseUrl` / `text`, `iconOnly` | código de acesso da pulseira mostrado uma vez, com os comandos do console serial |

Testes dessas telas: `pnpm --filter @elderwatch/web e2e --project=chromium login admin settings`
(API simulada em `e2e/admin-mocks.ts`, que aceita escritas e registra o que o painel enviou).
Fixtures: `node tools/pixel/scripts/web-build-fixtures-admin.mjs`.

### Pessoa e histórico (`src/components/person`, `src/components/history`)

Usados pela Página da pessoa (slide 7), Histórico de alertas (slide 8) e Batimentos e oxigenação.

| Componente / função | Props principais | Uso |
|---------------------|------------------|-----|
| `TimeSeriesChart` | as do `LineChart` + `band.label`, `markers` (`t`, `label`, `href`), `endLabel` | gráfico de 24 h/período: desenha sobre o `LineChart` o rótulo da faixa, o marcador de queda (linha laranja, ponto e "Queda, 14:32") e o rótulo do último valor nas posições do slide 7; afina as marcas do eixo em telas estreitas |
| `hourTicks`, `dayTicks`, `periodAxis`, `steppedDomain`, `gridValues` | — | marcas do eixo (a cada 4 h alinhadas às 02:00, como no slide) e domínio Y em degraus que sempre inclui a faixa normal |
| `FilterMenu` | `icon`, `name`, `value`, `options`, `onChange` | pílula de filtro com lista acessível (setas, Enter, Esc) — "Setembro de 2026", "Todas as pessoas", "Todos os tipos" |
| `DayGrid`, `DayGridLegend` | `period`, `people`, `rows`, `now`, `onSelect`, `selectedId` | "Setembro, dia a dia": bolinha cheia = chegou a alguém, anel = cancelado na pulseira; hoje destacado; clicar leva à linha da tabela |
| `HistoryTable` | `rows`, `highlightId` | tabela do histórico (barra de tempo de resposta cheia em 2 min); vira cartões abaixo de 1200 px |
| `outcomeLine`, `endedText`, `responderText`, `responseBarPct` | `AlertSummary` | textos "Recebeu ajuda (Ana, 20 s)", "Cancelado na pulseira em 4 s", "Ninguém foi avisado" |
| `historySummary`, `dayGridTitle` | `HistoryResponse` | frase do resumo do mês ("Setembro teve 7 alertas…") e variações |

Filtros do histórico na URL: `/historico?periodo=2026-09|last7&pessoa=<id>&tipo=fall|sos` (a API recebe
`period`, `elderId`, `trigger` nessa ordem). Batimentos: `/pessoas/:id/batimentos?dias=1|7|30|90`.
Testes: `pnpm --filter @elderwatch/web e2e --project=chromium person history`.
Fixtures: `python tools/pixel/scripts/web-person-series.py` (leituras digitalizadas do slide 7) e
`node tools/pixel/scripts/web-build-fixtures-person.mjs`.

## Tempo real, alarme e notificações

* `/api/stream` (SSE) invalida as consultas de cada evento e recarrega tudo ao reconectar; após
  10 s sem conexão aparece "Sem conexão com o servidor".
* Alerta aberto que ninguém abriu nem assumiu: alarme sonoro em ciclo (liberado no primeiro
  clique), título da aba piscando e favicon laranja.
* Push: `subscribeToPush(me.pushPublicKey)` → `POST /api/push/subscriptions`. O `sw.js` mostra a
  notificação (`requireInteraction`, vibração, `renotify`) e abre a URL no toque. No iPhone, só
  com o painel instalado na tela de início.
