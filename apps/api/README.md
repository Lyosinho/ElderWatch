# ElderWatch — backend (`@elderwatch/api`)

API do painel, API da pulseira, motor de alertas (janela, idempotência, notificações e
escalonamento), tempo real (SSE), Web Push, SMS, atualização remota de firmware (OTA),
retenção de dados e relatórios. Arquitetura em [`docs/ARQUITETURA.md`](../../docs/ARQUITETURA.md),
rotas em [`docs/API.md`](../../docs/API.md), protocolo da pulseira em
[`docs/PROTOCOLO.md`](../../docs/PROTOCOLO.md).

## Rodar

```bash
pnpm install                                   # na raiz do monorepo
pnpm --filter @elderwatch/api dev              # http://localhost:3000 (PGlite em ./data/pglite)
```

Em desenvolvimento, um banco vazio já nasce com a demonstração (roteiro dos slides deslocado
para hoje). As contas e os tokens das pulseiras aparecem no log:

| Conta | Senha | Papel |
|-------|-------|-------|
| `ana@elderwatch.app` | `elderwatch` | cuidadora (Maria, José e Helena) |
| `pedro@elderwatch.app` | `elderwatch` | cuidador |
| `equipe@elderwatch.app` | `elderwatch` | administrador |

Pulseiras de demonstração (tokens fixos, **só para demonstração** — pulseiras reais recebem
um token aleatório no cadastro pelo painel):

| Pulseira | Pessoa | Token |
|----------|--------|-------|
| EW-0001 | Maria Aparecida | `ewd.EW-0001.vmkF7M06R33rXj6u0Ozw5OFWhmHpxT5iVTU8BtZ9Ckk` |
| EW-0002 | José Carlos | `ewd.EW-0002.voEWe9djUOIBt8mHCZehf-bVyG6-AJVQgexFZ9cHF9U` |
| EW-0003 | Helena Ferreira | `ewd.EW-0003.FBu18elBN6q0K7MxrbYhtBjJNLOwTfnfLALdMjqh7QM` |

Sem o simulador (ou a pulseira real) mandando telemetria, as pulseiras aparecem como
"sem sinal" depois de 5 minutos — é o comportamento esperado.

### Reproduzir uma tela dos slides

```bash
# estado exato do slide 5 (alerta chegando), relógio parado às 14:33:02
DATABASE_URL=pglite:memory SEED=slides DEMO_CLOCK=2026-09-27T14:33:02-03:00 DEMO_CLOCK_MODE=frozen pnpm --filter @elderwatch/api dev
```

| Slide | `DEMO_CLOCK` |
|-------|--------------|
| 4 — visão geral | `2026-09-27T14:30:00-03:00` |
| 5 e 9 — alerta chegando | `2026-09-27T14:33:02-03:00` (celular: `14:32:40`) |
| 6 — detalhe do alerta | `2026-09-27T14:34:10-03:00` |
| 7 — página da pessoa | `2026-09-27T16:05:00-03:00` |
| 8 — histórico | `2026-09-27T18:00:00-03:00` |

Com `DEMO_CLOCK_MODE=flowing` o relógio anda a partir daquele instante: começando em 14:33:02,
o Pedro é avisado sozinho às 14:33:20 se ninguém clicar em "Estou a caminho".

## Scripts

| Comando | O que faz |
|---------|-----------|
| `dev` | servidor com recarga automática (`tsx watch`), lê `.env` se existir |
| `build` / `start` | bundle em `dist/` (tsup) e execução em produção |
| `test` | testes (Vitest + PGlite em memória + `fastify.inject`) |
| `typecheck` | TypeScript estrito |
| `db:generate` | gera migração SQL a partir de `src/db/schema.ts` (drizzle-kit) |
| `db:migrate` | aplica migrações (o servidor também migra ao subir) |
| `seed -- --demo` / `seed -- --scenario slides --at 14:33:02` | dados de demonstração em banco vazio |
| `vapid` | gera as chaves do Web Push |

Variáveis de ambiente: veja [`.env.example`](./.env.example). Estado em 05/10/2026: 97 testes
passando (`pnpm --filter @elderwatch/api test`).

## Organização

```
src/
├── server.ts, app.ts, config.ts, clock.ts, context.ts, create-context.ts
├── db/            esquema Drizzle, conexão (PostgreSQL ou PGlite), migrações em ../drizzle
├── auth/          senhas (scrypt), sessões, acesso por idoso (RN08), login
├── http/          plugin de autenticação/CSRF/token da pulseira, tratamento de erros
├── modules/
│   ├── people/        visão geral, pessoas, leituras por período, cadastro, LGPD
│   ├── contacts/      contatos de emergência e agrupamento "Quem recebe os alertas"
│   ├── alerts/        motor de alertas, consultas, relatório PDF e CSV
│   ├── devices/       pulseiras, telemetria, avisos, configuração
│   ├── firmware/      versões, validação do binário, jobs de OTA
│   ├── device-api/    rotas da pulseira e processamento de eventos
│   ├── users/, push/, privacy/, webhooks/
│   └── routes-panel.ts  todas as rotas do painel
├── notifications/ despacho e escalonamento, Web Push, SMS (console/Twilio), chaves VAPID
├── realtime/      barramento de eventos e SSE
├── jobs/          tarefas periódicas
└── seed/          roteiro dos slides e demonstração
```

O PDF usa a fonte Inter (OFL), em `assets/fonts`.
