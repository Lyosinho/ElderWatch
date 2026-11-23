# Arquitetura do ElderWatch

## Visão geral

```mermaid
flowchart LR
  subgraph Pulseira [Pulseira ESP32-C3]
    ACC[ADXL345\nacelerômetro] --> FW[Firmware C++/Arduino]
    PPG[MAX30102\nbatimentos e SpO2] --> FW
    TOUCH[TTP223\nbotão SOS] --> FW
    FW --> MOTOR[Motor de vibração]
    FW --> QUEUE[(Fila persistente\nLittleFS)]
  end
  FW -- HTTPS + token da pulseira --> API
  subgraph Servidor
    API[Backend Fastify\nNode.js + TypeScript] --> DB[(PostgreSQL)]
    API --> ENG[Motor de alertas\njanela, escalonamento]
    ENG --> PUSH[Web Push]
    ENG --> SMS[SMS console/Twilio]
  end
  API -- SSE tempo real --> WEB[Painel React PWA]
  PUSH --> CEL[Celular de quem cuida]
  WEB -- cookie de sessão --> API
```

* A pulseira é o elemento de borda. Ela detecta a queda ou o pedido de SOS, abre a janela de
  cancelamento de 15 s e só então envia o alerta. Também envia telemetria (bateria, rede, se está
  no pulso) e leituras periódicas de batimentos e oxigenação.
* O backend valida, registra e encaminha. Ele é a fonte da verdade sobre o estado de cada alerta
  e decide quem recebe o quê, por qual canal e quando (escalonamento).
* O painel recebe tudo em tempo real por Server-Sent Events e manda de volta as ações de quem
  cuida (abri, estou a caminho, liguei, encerrei).

## Monorepo

```
elderwatch/
├── apps/
│   ├── api/          # backend (Fastify)
│   ├── web/          # painel (React + Vite, PWA)
│   └── simulator/    # pulseira virtual (CLI)
├── packages/
│   └── shared/       # contrato: enums, esquemas Zod, formatação pt-BR
├── firmware/         # PlatformIO (ESP32-C3, Arduino)
├── tools/pixel/      # comparação visual com os slides
└── docs/
```

Gerenciador: pnpm workspaces. Node.js 22. TypeScript 5.9 em modo estrito em todo o código TS.

## Backend (`apps/api`)

### Stack
Fastify 5, `fastify-type-provider-zod` (validação e tipagem por Zod 4), Drizzle ORM com
`pg` (PostgreSQL) ou `@electric-sql/pglite` (modo embutido), `web-push`, `pdfkit`, Vitest.

### Organização
```
apps/api/src/
├── server.ts            # ponto de entrada (lê env, migra, semeia se vazio, sobe HTTP e tarefas)
├── app.ts               # buildApp(ctx): registra plugins e rotas (usado nos testes)
├── config.ts            # leitura e validação das variáveis de ambiente
├── clock.ts             # relógio injetável (real, fixo ou deslocado para demonstração)
├── context.ts, create-context.ts   # dependências compartilhadas (banco, relógio, barramento, log)
├── db/                  # schema Drizzle, conexão (pg | pglite), travas de linha (locks.ts)
├── auth/                # senhas (scrypt), sessões, acesso por idoso (RN08)
├── http/                # plugin de autenticação, CSRF e token da pulseira; tratamento de erros
├── modules/
│   ├── routes-panel.ts  # todas as rotas do painel (/api/...)
│   ├── serializers.ts   # conversão linha do banco → contrato
│   ├── people/          # pessoas, visão geral, página da pessoa, leituras por período (RF13, RF14)
│   ├── contacts/        # contatos de emergência e grupos "Quem recebe os alertas" (RF16, RN05)
│   ├── alerts/          # motor de alertas, consultas do histórico, relatório PDF/CSV (RF11–RF15)
│   ├── devices/         # cadastro, vínculo, configuração, telemetria, avisos (RF17, RF20)
│   ├── firmware/        # versões, binários, jobs de OTA (RF09, RF10, RF18)
│   ├── device-api/      # rotas e eventos da pulseira (/api/device/v1/...)
│   ├── users/           # usuários (administração)
│   ├── push/            # assinaturas de Web Push
│   ├── privacy/         # auditoria e retenção (RN07, LGPD)
│   └── webhooks/        # confirmação de entrega do Twilio
├── notifications/       # despacho painel/push/SMS e escalonamento
├── realtime/            # barramento de eventos + SSE
├── jobs/                # tarefas periódicas (escalonamento, sem sinal, retenção)
└── seed/                # dados de demonstração e roteiro dos slides
```
As migrações SQL ficam em `apps/api/drizzle/`; as fontes do relatório PDF, em
`apps/api/assets/fonts/`.

### Banco de dados

Todas as datas são `timestamptz` (UTC). Identificadores `uuid` (exceto tabelas de log, `bigserial`).

| Tabela | Conteúdo | Observações |
|--------|----------|-------------|
| `users` | nome, e-mail (único, minúsculo), telefone, `password_hash` (scrypt), `role` (`admin`/`caregiver`), `active`, `last_login_at` | |
| `sessions` | `id` = SHA-256 do token do cookie, `user_id`, `expires_at`, `last_seen_at`, `user_agent`, `ip` | expiração absoluta 30 dias, ociosidade 7 dias |
| `elders` | nome, `short_name` (primeiro nome usado nos textos), `pronoun` (`ela`/`ele`), `birth_date`, `living_situation`, `phone`, `address_line`, `district`, `city`, `access_notes`, `access_notes_short`, `home_wifi_ssid`, `hr_normal_min/max` (60/100), `spo2_normal_min` (95), `consent_at`, `consent_by`, `consent_notes` | |
| `elder_caregivers` | (`elder_id`, `user_id`) | RN04, RN08 |
| `contacts` | `elder_id`, `user_id` (opcional), `name`, `phone`, `relationship`, `channels` (`panel`/`push`/`sms`), `delay_seconds`, `trigger_filter` (`all`/`falls_only`/`sos_only`), `schedule_start/end` (opcional, texto `HH:MM`), `active`, `position` | RF16, RN05 |
| `devices` | `serial` (único, ex. `EW-0001`), `label`, `elder_id` (único), `status` (`unassigned`/`active`/`inactive`), `token_hash`, `token_hint`, `test_mode`, `config` (jsonb), `config_version`, `fw_version`, `fw_updated_at`, estado atual (bateria, carregando, no pulso, Wi-Fi, RSSI, `last_seen_at`, boot) e marcadores de aviso | RF17, RF20 |
| `device_heartbeats` | histórico de telemetria | retenção 30 dias |
| `device_events` | todo evento recebido da pulseira (`event_id`, `type`, `at`, `received_at`, `data`, incluindo o resultado `ignored` original) | único (`device_id`, `event_id`): idempotência de todos os tipos de evento e histórico de boots/OTA; retenção 90 dias |
| `readings` | `elder_id`, `device_id`, `measured_at`, `hr`, `spo2`, `quality`, `mode` (`routine`/`alert`) | único (`device_id`, `measured_at`); retenção 90 dias (RN07) |
| `alerts` | `elder_id`, `device_id`, `device_event_id` (único por pulseira), `trigger` (`fall`/`sos`), `status` (`cancelled`/`open`/`closed`), `test_mode`, `triggered_at`, `window_ended_at`, `cancelled_at`, `cancel_after_ms`, `received_at`, `displayed_at`, medidas (`impact_g`, `free_fall_ms`, `still_s`, `orientation_change_deg`, `impact_threshold_g`, `hr_at_trigger`, `spo2_at_trigger`, `battery_pct`, `fw_version`), `first_seen_at/by`, `ack_at/by`, `closed_at/by`, `outcome` (`ok`/`helped`/`false_alarm`), `outcome_note`, `still_since`, `moved_at` | RF11, RF15 |
| `alert_events` | linha do tempo: `type`, `at`, `user_id`, `contact_id`, `data` | |
| `alert_notifications` | uma linha por contato × canal: `status` (`scheduled`/`sent`/`delivered`/`opened`/`failed`/`skipped`/`cancelled`), `scheduled_at`, `sent_at`, `delivered_at`, `opened_at`, `error`, `provider_ref`, `escalation` | RF12 |
| `notices` | avisos do dia: `battery_low`, `off_wrist`, `device_offline`, `device_online`, `firmware_updated`, `firmware_rollback`; `at`, `ended_at`, `data` | |
| `push_subscriptions` | `user_id`, `endpoint` (único), `p256dh`, `auth`, `user_agent`, `failure_count` | |
| `firmware_releases` | `version` (semver, único), `notes`, `sha256`, `size_bytes`, `status` (`draft`/`published`/`retired`), `uploaded_by`, `published_at` | RF18 |
| `firmware_binaries` | `release_id`, `data` (bytea) | separado para não carregar o binário nas listagens |
| `ota_jobs` | `device_id`, `release_id`, `from_version`, `status` (`pending`/`offered`/`downloading`/`installing`/`rebooting`/`succeeded`/`failed`/`rolled_back`/`cancelled`/`postponed`), `fault_injection`, `error`, timestamps | um job ativo por pulseira |
| `audit_logs` | `user_id`, `action`, `entity`, `entity_id`, `ip`, `data` | LGPD |

### Motor de alertas

```mermaid
stateDiagram-v2
  [*] --> Janela: queda detectada ou SOS segurado (na pulseira)
  Janela --> Cancelado: toque dentro de 15 s
  Janela --> Aberto: 15 s sem toque → POST evento alert
  Cancelado --> [*]: registro alert_cancelled (sem notificação)
  Aberto --> Aberto: abrir, ligar, escalonar, leituras a cada 20 s
  Aberto --> Atendido: "Estou a caminho" (interrompe escalonamento)
  Atendido --> Encerrado: Está bem / Recebeu ajuda / Alarme falso
  Aberto --> Encerrado: encerrar direto
  Encerrado --> [*]
```

Ao receber um `alert` da pulseira:
1. Autentica a pulseira; ela precisa estar `active` e vinculada (RN04). Se não estiver, o evento
   recebe `ignored` com o motivo (`device_inactive`, `device_unassigned`).
2. Idempotência pelo par (pulseira, `id` do evento) na tabela `device_events`: a repetição
   devolve o resultado original — `duplicate` com o alerta já criado (UC01 6a) ou o mesmo
   `ignored`.
3. Grava o alerta (`open`) e os eventos `detected` e `sent` na linha do tempo. Os batimentos e a
   oxigenação que a pulseira informa no gatilho viram uma leitura no horário da queda/SOS, para
   que os gráficos não liguem a última leitura de rotina direto à primeira leitura pós-evento.
4. Calcula os destinatários: contatos ativos do idoso cujo filtro casa com o gatilho e cujo
   horário inclui o momento do alerta. Se nenhum casar, avisa todos os contatos ativos. Em modo
   de teste, apenas administradores — e o alerta fica invisível para os cuidadores (D18).
5. Cria uma notificação por contato × canal com `scheduled_at = registro no servidor +
   delay_seconds`. As de atraso zero saem na hora; as demais ficam agendadas.
6. Publica `alert` no barramento (SSE) para todos os usuários com acesso ao idoso.
7. A cada segundo, a tarefa de escalonamento envia as notificações vencidas se o alerta ainda
   estiver aberto e sem "Estou a caminho"; caso contrário, cancela-as.
8. Enquanto o alerta estiver aberto, a resposta da telemetria pede leituras a cada 20 s; o
   servidor atualiza batimentos, oxigenação e imobilidade ("Sem se mexer").

Ações do painel: `seen` (abriu — marca a primeira resposta, D04), `displayed` (o alerta foi
renderizado — entrega, RN03), `on-the-way` (assume o atendimento, cancela escalonamentos),
`call` (registra ligação para o idoso ou o SAMU), `close` (encerra com desfecho e observação,
RF15, UC03 4a). Essas ações travam a linha do alerta (`SELECT … FOR UPDATE`, `db/locks.ts`),
então pedidos simultâneos não duplicam a abertura nem o atendimento; as regras RN04 e RN05
travam a linha da pessoa antes de conferir contatos e cuidadores.

### Avisos (resumo do dia)
* Bateria ≤ 20% sem carregar: aviso + push (uma vez por descarga; rearma ao carregar ou passar
  de 30%).
* Fora do pulso: abre o aviso na remoção e fecha no retorno (duração).
* Sem sinal: nenhuma telemetria por 5 min em pulseira ativa → aviso + push; no retorno, aviso
  de reconexão com a duração.
* Firmware atualizado ou revertido.

### Tempo real
`GET /api/stream` (SSE, autenticado por cookie). Eventos `alert`, `person`, `feed`, `device`,
`contacts`, `firmware`, sempre filtrados pelo acesso do usuário (RN08); eventos de alertas em
modo de teste só vão para administradores. O painel invalida as consultas correspondentes ao
receber cada evento e refaz tudo ao reconectar.

### Várias instâncias
Com PostgreSQL, a API pode rodar em mais de uma instância no mesmo banco
(`realtime/cluster.ts`):

* **Tópico `ew_stream`.** Todo evento publicado numa instância sai por `NOTIFY`, e as outras o
  entregam aos seus clientes de tempo real (painel e app Android). A instância de origem já
  entregou localmente e ignora a própria mensagem. Mudanças de vínculo cuidador ↔ idoso também
  passam pelo tópico, para todas recalcularem o acesso.
* **Líder.** Uma conexão dedicada disputa um advisory lock do PostgreSQL a cada 5 s. Quem tem o
  lock roda as tarefas de manutenção (pulseiras sem sinal e retenção). Se a instância cair, a
  conexão fecha, o banco solta o lock e outra assume. Em teste local, a outra assumiu em 3 s.
* **Escalonamento.** O despachante roda em todas as instâncias: cada aviso só é enviado por quem
  conseguir mudar o status de `scheduled` para `sent` num `UPDATE` condicional.
* **Idempotência.** Cada evento da pulseira tem um id aleatório de 128 bits; o índice único
  (pulseira, id) descarta reenvios em qualquer instância.

Com PGlite (desenvolvimento e testes) há uma instância só, sempre líder. Produção roda uma
instância, porque a VM tem 1 GB de memória. O job "Várias instâncias (PostgreSQL)" do CI testa o
repasse e a troca de líder com um PostgreSQL de verdade.

### Saúde do sistema
`GET /api/admin/system` (administrador) e a tela `/sistema` do painel mostram a instância, o
banco, a fila de avisos, as pulseiras online, as tarefas periódicas e os tempos em p50, p95 e p99:
da pulseira ao servidor, do servidor ao push ou SMS e da queda ao alarme tocar no celular (30
dias, calculados no banco), além das requisições HTTP dos últimos 15 minutos (memória do processo).

### Segurança
* Sessão em cookie `httpOnly`, `SameSite=Lax`, `Secure` em produção; token aleatório de 32 bytes
  guardado como SHA-256.
* Toda requisição de escrita do painel exige o cabeçalho `X-Requested-With: elderwatch`
  (defesa contra CSRF; não há CORS).
* Senhas com scrypt e sal aleatório; mínimo de 8 caracteres.
* Limite de tentativas no login e nas rotas da pulseira.
* Cabeçalhos de segurança (Helmet) e CSP restrita ao próprio domínio.
* Em produção, a Cloudflare fica na frente do site: DDoS, WAF, limite de login na borda e origem
  fechada para quem não vem dela (docs/DEPLOY.md, "Cloudflare na frente do site").
* Validação Zod em todas as entradas; respostas sem dados de idosos não vinculados.
* Auditoria de login, acesso administrativo a dados de saúde, exportação e exclusão.

### Configuração (variáveis de ambiente)
| Variável | Padrão | Uso |
|----------|--------|-----|
| `NODE_ENV` | `development` | `production` liga o cookie `Secure` e desliga a demonstração automática |
| `PORT` / `HOST` | `3000` / `0.0.0.0` | servidor HTTP |
| `LOG_LEVEL` | `info` | nível do log (pino) |
| `DATABASE_URL` | `pglite:./data/pglite` | `postgres://…` ou `pglite:<pasta>` ou `pglite:memory` |
| `APP_URL` | `http://localhost:5173` | links nas notificações |
| `API_PUBLIC_URL` | `APP_URL` | endereço da API visto pelas pulseiras e pelo Twilio |
| `APP_TIMEZONE` | `America/Sao_Paulo` | textos de SMS, push e PDF |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | — | Web Push (gerar com `pnpm --filter @elderwatch/api vapid`) |
| `SMS_PROVIDER` | `console` | `console` ou `twilio` |
| `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` / `TWILIO_FROM` | — | SMS real |
| `SEED` / `SEED_AT` | `demo` em desenvolvimento | `demo` (história dos slides deslocada para hoje) ou `slides` (27/09/2026) num banco vazio |
| `DEMO_CLOCK` / `DEMO_CLOCK_MODE` | — / `flowing` | fixa o relógio (`frozen`) ou o desloca (`flowing`) para apresentações e testes visuais |
| `WEB_DIST` | — | pasta do build do painel para servir junto da API em produção |
| `TRUST_PROXY` / `COOKIE_SECURE` | `false` / ligado em produção | proxy reverso com HTTPS; cookie `Secure` |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME` | — | cria o primeiro administrador numa instalação vazia |
| `JOBS` | `true` | tarefas periódicas (desligadas nos testes) |
| `INSTANCE_NAME` | nome da máquina | nome da instância na tela "Saúde do sistema" |
| `APP_REVISION` | — | commit em produção, mostrado na tela "Saúde do sistema" |
| `BACKUP_STATUS_DIR` | — | pasta dos resumos de backup e do teste de restauração (`deploy/vm/`) |

## Painel (`apps/web`)

React 19 + Vite, React Router 7, TanStack Query 5, CSS Modules com tokens em variáveis CSS,
ícones `lucide-react`, gráficos em SVG próprios (controle total do traço para fidelidade).
Fonte Inter 4.1 servida localmente (sem chamadas a terceiros).

Rotas:

| Rota | Tela | Origem |
|------|------|--------|
| `/entrar` | Login | RF19 |
| `/` | Visão geral; vira a tela de alerta quando há alerta aberto | slides 4 e 5 |
| `/alertas/:id` | Detalhe do alerta; no celular vira a tela de socorro | slides 6 e 9 |
| `/pessoas/:id` | Página da pessoa | slide 7 |
| `/pessoas/:id/batimentos` | Batimentos e oxigenação por período | RF14 |
| `/historico` | Histórico de alertas (mês, pessoa, tipo; PDF) | slide 8, RF13 |
| `/pulseiras` | Pulseiras (estado, bateria, último sinal, versão) | RF17, RF20 |
| `/pulseiras/:id` | Detalhe da pulseira, OTA, calibração, modo de teste | RF09, RF18 |
| `/pulseiras/firmware` | Versões de firmware (administrador) | RF18 |
| `/ajustes` | Perfil, notificações, pessoas, contatos, privacidade, usuários | RF16, LGPD |

O painel sincroniza o relógio com o servidor (diferença calculada a cada resposta) para que
"há 12 s" e o cronômetro do alerta sejam corretos mesmo com o relógio do aparelho errado.
Quando um alerta chega, toca um alarme (Web Audio), o título da aba pisca e o favicon fica
laranja.

## Firmware (`firmware/`)

Detalhes em [`FIRMWARE.md`](./FIRMWARE.md). Resumo dos módulos: drivers dos sensores, detector
de quedas (máquina de estados pura, testada no computador), botão, vibração, bateria, Wi-Fi,
cliente HTTPS, fila persistente, relógio (SNTP), OTA com verificação e rollback, energia.

## Protocolo pulseira ↔ servidor

Detalhes em [`PROTOCOLO.md`](./PROTOCOLO.md).
