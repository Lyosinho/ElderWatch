# API do painel

Todas as rotas ficam sob `/api`. Os esquemas citados estão em `packages/shared/src/api.ts`.
Autenticação por cookie de sessão `ew_session`. Toda requisição que altera dados exige o
cabeçalho `X-Requested-With: elderwatch`. Erros seguem `apiErrorSchema`
(`{ "error": "codigo", "message": "texto em português" }`) com status HTTP adequado
(400 validação, 401 sem sessão, 403 sem permissão, 404, 409 conflito de regra de negócio,
413 corpo grande demais, 429 limite de tentativas). Rotas que criam algo (`POST /api/elders`,
`/api/elders/:id/contacts`, `/api/recipients`, `/api/devices`, `/api/devices/:id/ota`,
`/api/firmware`, `/api/users`) respondem `201`.

Papéis: **C** = cuidador (só idosos vinculados, RN08); **A** = administrador (tudo).

## Sessão e perfil

| Método | Rota | Corpo | Resposta | Papel |
|--------|------|-------|----------|-------|
| POST | `/api/auth/login` | `loginRequestSchema` | `meSchema` + cookie | público (limite de tentativas) |
| POST | `/api/auth/logout` | — | 204 | C, A |
| GET | `/api/me` | — | `meSchema` | C, A |
| PATCH | `/api/me` | `profileUpdateSchema` | `meSchema` | C, A |
| POST | `/api/me/password` | `passwordChangeSchema` | 204 | C, A |

## Visão geral e pessoas

| Método | Rota | Corpo / consulta | Resposta | Papel |
|--------|------|------------------|----------|-------|
| GET | `/api/people` | — | `peopleResponseSchema` (barra lateral) | C, A |
| GET | `/api/overview` | — | `overviewResponseSchema` | C, A |
| GET | `/api/elders/:id` | — | `elderDetailSchema` (página da pessoa) | C, A |
| GET | `/api/elders/:id/readings` | `?days=1\|7\|30\|90` | `readingsResponseSchema` (RF14) | C, A |
| PATCH | `/api/elders/:id` | `elderCareUpdateSchema` (C) ou `elderAdminInputSchema` parcial (A) | `elderDetailSchema` | C, A |
| POST | `/api/elders` | `elderAdminInputSchema` | `elderDetailSchema` | A |
| DELETE | `/api/elders/:id` | — | 204 (exclusão LGPD; exige pulseira desvinculada) | A |
| POST | `/api/elders/:id/consent` | `consentInputSchema` | `elderDetailSchema` | C, A |
| DELETE | `/api/elders/:id/consent` | — | `elderDetailSchema` (revoga e pausa a pulseira, D24) | C, A |
| GET | `/api/elders/:id/export` | — | JSON com todos os dados do idoso (portabilidade) | A |

## Contatos de emergência (RF16)

| Método | Rota | Corpo | Resposta | Papel |
|--------|------|-------|----------|-------|
| GET | `/api/elders/:id/contacts` | — | `Contact[]` | C, A |
| POST | `/api/elders/:id/contacts` | `contactInputSchema` | `Contact` | C, A |
| PATCH | `/api/contacts/:id` | `contactInputSchema` | `Contact` | C, A |
| DELETE | `/api/contacts/:id` | — | 204 (409 se for o último contato ativo de pulseira ativa, RN05) | C, A |
| POST | `/api/recipients` | `recipientInputSchema` (mesmo contato para várias pessoas) | `Recipient` | C, A |
| PATCH | `/api/recipients/:key` | `contactInputSchema` (aplica a todos os contatos do grupo) | `Recipient` | C, A |
| DELETE | `/api/recipients/:key` | — | 204 (mesma regra RN05) | C, A |

O cuidador vê os contatos ligados à conta de um administrador, com `readOnly: true`. Se tentar
alterar, remover ou criar um contato ligado a essa conta, a API responde 403 (D26).

## Alertas

| Método | Rota | Corpo / consulta | Resposta | Papel |
|--------|------|------------------|----------|-------|
| GET | `/api/alerts/active` | — | `AlertSummary[]` | C, A |
| GET | `/api/alerts` | `historyQuerySchema` (`?period=2026-09&elderId=&trigger=`) | `historyResponseSchema` | C, A |
| GET | `/api/alerts/report.pdf` | mesma consulta | `application/pdf` | C, A |
| GET | `/api/alerts/export.csv` | mesma consulta | `text/csv` (planilha de testes) | C, A |
| GET | `/api/alerts/:id` | — | `alertDetailSchema` | C, A |
| POST | `/api/alerts/:id/seen` | — | 204 (primeira abertura por usuário; idempotente) | C, A |
| POST | `/api/alerts/:id/displayed` | — | 204 (exibido no painel — entrega, RN03; idempotente) | C, A |
| POST | `/api/alerts/:id/on-the-way` | — | `alertDetailSchema` | C, A |
| POST | `/api/alerts/:id/call` | `alertCallSchema` | 204 | C, A |
| POST | `/api/alerts/:id/close` | `alertCloseSchema` | `alertDetailSchema` (RF15) | C, A |

## Pulseiras, firmware e OTA

| Método | Rota | Corpo | Resposta | Papel |
|--------|------|-------|----------|-------|
| GET | `/api/devices` | — | `DeviceSummary[]` | C (vinculadas), A |
| GET | `/api/devices/:id` | — | `deviceDetailSchema` | C (vinculadas), A |
| POST | `/api/devices` | `deviceCreateSchema` | `deviceTokenResponseSchema` | A |
| PATCH | `/api/devices/:id` | `deviceUpdateSchema` | `DeviceSummary` (409 ao ativar sem contato/consentimento — RN04/RN05) | A |
| POST | `/api/devices/:id/token` | — | `deviceTokenResponseSchema` (novo token) | A |
| DELETE | `/api/devices/:id` | — | 204 (só inativa ou sem vínculo) | A |
| POST | `/api/devices/:id/ota` | `otaRequestSchema` | `OtaJob` (409 se houver alerta aberto — RN06) | A |
| DELETE | `/api/devices/:id/ota` | — | 204 (cancela job pendente) | A |
| GET | `/api/firmware` | — | `FirmwareRelease[]` | A |
| POST | `/api/firmware` | multipart: `version`, `notes`, `file` (.bin ≤ 2 MB) | `FirmwareRelease` | A |
| POST | `/api/firmware/:id/publish` | — | `FirmwareRelease` (oferece às pulseiras com versão menor) | A |
| POST | `/api/firmware/:id/retire` | — | `FirmwareRelease` | A |
| DELETE | `/api/firmware/:id` | — | 204 (só rascunho) | A |

## Usuários

| Método | Rota | Corpo | Resposta | Papel |
|--------|------|-------|----------|-------|
| GET | `/api/users` | — | `UserSummary[]` | A |
| POST | `/api/users` | `userCreateSchema` | `UserSummary` | A |
| PATCH | `/api/users/:id` | `userUpdateSchema` | `UserSummary` | A |
| DELETE | `/api/users/:id` | — | 204 (desativa; não remove o histórico) | A |
| GET | `/api/users/options` | — | `UserRef[]` (para vincular contatos a contas) | C, A |

## Notificações push

| Método | Rota | Corpo | Resposta | Papel |
|--------|------|-------|----------|-------|
| POST | `/api/push/subscriptions` | `pushSubscriptionInputSchema` | 204 (400 fora dos serviços de push dos navegadores; até 5 aparelhos por conta) | C, A |
| DELETE | `/api/push/subscriptions` | `{ endpoint }` | 204 | C, A |
| POST | `/api/push/test` | — | 204 | C, A |

## Tempo real

`GET /api/stream` — `text/event-stream`. Cada mensagem é `data: <JSON de streamEventSchema>`
seguida de linha em branco, sem campo `event:`. A primeira mensagem é `hello` com `serverTime`.
Comentário `: ping` a cada 20 s. O cliente reconecta sozinho e, ao reconectar, recarrega tudo.

## Saúde

`GET /api/health` → `{ "ok": true, "db": "ok", "version": "1.0.0" }` (público).

`GET /api/admin/system` → `systemHealthSchema` (administrador): instância (nome, versão, commit,
memória, líder, conexões de tempo real), banco (ping, versão, tamanho), fila de avisos (vencidos,
escalonamentos agendados, totais por status em 24 h), tempos em p50/p95/p99 (`latency`, por
`LatencyMetric`), pulseiras ativas e online, reenvios descartados pela idempotência, backup
(último, tamanho, cópia fora da VM e teste de restauração, lidos de `BACKUP_STATUS_DIR`) e as
tarefas periódicas (execuções, última, duração, último erro).

## Webhook do SMS

`POST /api/webhooks/twilio/status` — confirmação de entrega do Twilio (formulário
`application/x-www-form-urlencoded`, assinatura `X-Twilio-Signature` validada com
`TWILIO_AUTH_TOKEN` sobre `API_PUBLIC_URL`). Só existe com `SMS_PROVIDER=twilio`. Não usa sessão
nem o cabeçalho anti-CSRF.

## Comportamentos importantes

* **Abrir e exibir só contam para quem recebeu o alerta.** `seen` e `displayed` de um usuário
  sem notificação no alerta (por exemplo, um administrador olhando o painel) são aceitos (204),
  mas não alteram `firstSeen`, o tempo de resposta nem a entrega. `seen` em alerta encerrado ou
  cancelado também não altera nada.
* **`on-the-way`, `call` e `close` registram a abertura antes da ação** (a linha do tempo mostra
  "abriu" antes de "a caminho"). Depois que alguém assumiu, um segundo `on-the-way` responde 200
  com o detalhe mostrando quem assumiu primeiro. `close` em alerta já encerrado responde 409
  (`alert_closed`); ações em alerta cancelado na pulseira respondem 409 (`alert_cancelled`).
* **`overview.activeAlerts`** traz todos os alertas abertos das pessoas acessíveis, do mais
  antigo para o mais novo; `people[].activeAlert` traz só o mais recente de cada pessoa.
* **Cancelamento na pulseira (D02)** gera apenas o evento SSE `feed` (atualiza o resumo do dia
  e o histórico). Somente alertas enviados geram `alert` com `change: "created"`.
* **Push não configurado**: sem `VAPID_*`, `me.pushPublicKey` é `null` e as notificações de
  celular ficam com `status: "skipped"` e `error: "push_not_configured"`; `POST /api/push/test`
  responde 409.
* **Relógio de demonstração**: com `DEMO_CLOCK`, `serverTime` e todos os cálculos ("há 12 s",
  cronômetros) usam o relógio do servidor. O painel deve calcular tempos relativos a partir do
  `serverTime` das respostas, não do relógio do aparelho.
* **Tempo de resposta** (`responseMs`, D04): primeira abertura − `receivedAt` (registro no
  servidor). Um alerta que ficou na fila da pulseira sem rede não conta o tempo offline como
  demora de quem cuida; esse atraso aparece em `latency.deviceToServerMs`.
* **RN04 depois da ativação**: desvincular ou desativar a última conta que acompanha uma pessoa
  com pulseira ativa responde 409 `last_caregiver` (`PATCH /api/users/:id`,
  `DELETE /api/users/:id`, `PATCH /api/elders/:id` com `caregiverIds`).
* **Cancelar a atualização** de uma pulseira (`DELETE /api/devices/:id/ota`) vale também para
  versões publicadas: a oferta automática daquela versão não volta; o administrador ainda pode
  mandá-la de propósito com `POST /api/devices/:id/ota`.
* **Push**: `POST /api/push/subscriptions` só aceita endpoints `https://` (400
  `invalid_endpoint`).
* **Modo de teste (D18)**: alertas de pulseiras em modo de teste existem só para
  administradores. Para cuidadores eles não entram em `/api/alerts/active`,
  `people[].activeAlert`/`state`, `overview.activeAlerts`, `today`, histórico, PDF, CSV,
  `recentAlerts`/`falls` da pessoa nem nas contagens e detecções do detalhe da pulseira;
  `GET /api/alerts/:id` (e as ações) respondem 404 e o SSE não entrega os eventos `alert`
  desses alertas. Administradores veem tudo, com `testMode: true`. `lastFall` ("A última queda
  foi há…") considera só quedas reais, para todos.
* **Pedidos simultâneos**: abrir, exibir, assumir, ligar e encerrar travam a linha do alerta
  (`SELECT … FOR UPDATE`); remover/pausar contatos, ativar pulseira e desvincular/desativar
  cuidadores travam a linha da pessoa antes de conferir RN04/RN05.

## API da pulseira

Ver [`PROTOCOLO.md`](./PROTOCOLO.md) (`/api/device/v1/...`).
