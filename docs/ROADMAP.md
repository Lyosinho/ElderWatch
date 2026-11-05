# Roadmap de implementação do ElderWatch (software)

Este arquivo é o plano mestre da entrega de software do ElderWatch. Ele foi escrito antes da
implementação e serve de guia para todas as etapas; as caixas de seleção mostram o estado em
05/10/2026. As fontes de verdade são, nesta ordem:

1. As telas da apresentação (`docs/referencias/Apresentacao_ElderWatch.pptx`, recortes em
   `tools/pixel/reference/`): definem o visual, que deve ser reproduzido *pixel perfect*.
2. A Especificação de Requisitos (`docs/referencias/Especificacao_de_Requisitos.pdf`): RF01–RF20,
   RNF01–RNF13, RN01–RN09, UC01–UC04.
3. O Projeto de Intervenção e o TAP: arquitetura (ESP32-C3 + Node.js/TypeScript + PostgreSQL +
   React), critérios de aceite e cronograma.
4. O estudo de caso (`Estudo_de_Caso_App_Saude.pdf`): diretrizes auxiliares de acessibilidade,
   LGPD e segurança.

Quando duas fontes divergem, a decisão fica registrada em [`DECISOES.md`](./DECISOES.md).

## Entregas

| # | Entrega | Pasta | Tecnologia |
|---|---------|-------|------------|
| 1 | Firmware da pulseira | `firmware/` | C++ / Arduino (ESP32-C3 SuperMini), PlatformIO |
| 2 | Backend (API + motor de alertas) | `apps/api/` | Node.js 22, TypeScript, Fastify 5, Drizzle ORM, PostgreSQL (PGlite no modo embutido) |
| 3 | Painel web responsivo (PWA) | `apps/web/` | React 19, Vite, React Router 7, TanStack Query, CSS Modules |
| 4 | Contrato compartilhado | `packages/shared/` | Zod 4 (esquemas do protocolo e da API) + formatação pt-BR |
| 5 | Simulador de pulseira | `apps/simulator/` | Node.js/TypeScript (CLI) |
| 6 | Ferramentas de fidelidade visual | `tools/pixel/` | Playwright + pixelmatch |
| 7 | Documentação | `docs/` | Markdown (pt-BR) |

## Fases

### Fase 0 — Fundação
- [x] Leitura completa dos documentos e dos slides; extração das telas em alta resolução.
- [x] Identificação da tipografia (Inter 4.1 com `cv11`; algarismos tabulares em números).
- [x] Medição de cores, raios, espaçamentos e grade das telas.
- [x] `docs/DECISOES.md`, `docs/ARQUITETURA.md`, `docs/PROTOCOLO.md`, `docs/DESIGN.md`.
- [x] Estrutura do monorepo (pnpm workspaces), TypeScript estrito, formatação (Prettier).
- [x] Lint: ESLint 9 (`eslint.config.js`) com typescript-eslint e as regras dos hooks do React;
      `pnpm lint` sem avisos.
- [x] `packages/shared`: enums do domínio, esquemas Zod do protocolo da pulseira e da API do
      painel, formatação pt-BR (datas, durações, pronomes, descrições) com testes.

### Fase 1 — Implementação paralela
- [x] **Backend**: esquema do banco + migrações, autenticação por sessão, API do painel, API da
  pulseira, motor de alertas (janela, idempotência, notificações, escalonamento), tempo real
  (SSE), Web Push, SMS (console/Twilio), OTA (upload, validação, publicação, acompanhamento),
  retenção de 90 dias, auditoria, relatório PDF/CSV, seed de demonstração e roteiro dos slides.
- [x] **Firmware**: drivers ADXL345/MAX30102, detector de quedas (máquina de estados testável),
  botão de toque, motor de vibração, bateria, Wi-Fi/HTTPS, fila persistente, sincronização de
  hora, OTA com verificação e rollback, gestão de energia (inclusive a variante de baixo
  consumo `esp32c3-lowpower`), testes nativos do algoritmo.
- [x] **Painel (fundação)**: tokens de design, casca (sidebar), componentes base, gráficos SVG,
  tela Visão geral *pixel perfect*.
- [x] **Simulador**: pulseira virtual completa (telemetria, queda, SOS, cancelamento, offline,
  OTA com falhas simuladas).

### Fase 2 — Telas
- [x] Alerta chegando (visão geral em modo alerta), detalhe do alerta, tela de socorro no celular.
- [x] Página da pessoa, histórico de alertas, histórico de batimentos.
- [x] Pulseiras (dispositivos e firmware), ajustes, contatos, usuários, login.

### Fase 3 — Integração e qualidade
- [x] Comparação visual com os slides em 1440×900 @2x e 390×844 no celular: as seis telas ficam
  entre 0,29% e 0,49% de pixels diferentes (só antisserrilhamento).
- [x] Revisão independente do backend (segurança, concorrência, regras) e do firmware, com os
  defeitos corrigidos e cobertos por testes de regressão.
- [x] Revisão independente do painel web, com os defeitos corrigidos e cobertos por testes.
- [x] Testes de sistema automatizados com backend real + painel + simulador (`pnpm e2e:system`,
  nove cenários: queda com a janela real de 15 s, latência, escalonamento, fila sem Wi-Fi,
  bateria, OTA confirmada e corrompida, RN08).
- [x] Fidelidade com o backend real: as seis telas dos slides comparadas com dados gerados pelo
  motor de regras ([`TESTES.md`](./TESTES.md), seção 1.2).
- [x] Fumaça do build de produção servido pela API (`pnpm smoke:prod`): nenhuma mensagem de erro
  no console nem violação de CSP em todas as rotas, service worker registrado, deep links.
- [x] Acessibilidade básica revisada na revisão do painel (landmarks, rótulos, teclado, foco
  preso nos modais, regiões vivas, contraste das cores medidas). Uma auditoria automatizada
  (axe-core) fica como melhoria.
- [x] Documentação final ([`RASTREABILIDADE.md`](./RASTREABILIDADE.md), README, roteiro da
  apresentação).

## Critérios de pronto
- [x] Todas as telas dos slides reproduzidas com diferença visual mínima (só antisserrilhamento).
- [x] RF01–RF20 implementados e rastreados em [`RASTREABILIDADE.md`](./RASTREABILIDADE.md).
- [x] `pnpm test` verde (shared, api, web, simulador) e firmware compilando para ESP32-C3 nos três
  ambientes, com os testes nativos passando.
- [x] `pnpm dev` sobe tudo sem Docker (modo embutido).
- [ ] Subida com Docker (PostgreSQL real): o `Dockerfile` e o `docker-compose.yml` existem e o CI
  compila a imagem, mas não foram executados nesta máquina (Docker desligado).
