# Como rodar e publicar

## 1. No computador, sem Docker (desenvolvimento e apresentação)

Requisitos: Node.js 22 e pnpm 8 (`npm install -g pnpm@8` ou `corepack enable`).

```bash
pnpm install
pnpm dev
```

* Painel: http://localhost:5173 (o Vite repassa `/api` para a API em http://localhost:3000).
* O banco embutido (PGlite, o próprio PostgreSQL em WebAssembly) fica em `apps/api/data/pglite`
  e nasce com a demonstração: as pessoas, as pulseiras e o histórico dos slides, deslocados para
  hoje.
* Contas (senha `elderwatch`): `ana@elderwatch.app` (cuidadora), `pedro@elderwatch.app`
  (cuidador) e `equipe@elderwatch.app` (administrador).
* Para as pulseiras aparecerem "conectadas", rode o simulador em outro terminal
  ([`SIMULADOR.md`](./SIMULADOR.md)) ou ligue a pulseira real apontando para
  `http://IP-DO-COMPUTADOR:3000`.
* Para recomeçar do zero, apague `apps/api/data/`.

### Reproduzir exatamente uma tela dos slides

```bash
DATABASE_URL=pglite:memory SEED=slides DEMO_CLOCK=2026-09-27T14:33:02-03:00 DEMO_CLOCK_MODE=frozen pnpm --filter @elderwatch/api dev
pnpm --filter @elderwatch/web dev
```

Horários de cada tela em [`apps/api/README.md`](../apps/api/README.md). Com
`DEMO_CLOCK_MODE=flowing` o relógio anda a partir do horário escolhido (a história continua: o
Pedro é avisado às 14:33:20 se ninguém clicar em "Estou a caminho").

### Celular na mesma rede (sem HTTPS)

O Vite de desenvolvimento só atende o próprio computador. Para abrir o painel no celular pela
rede, rode o painel com `pnpm --filter @elderwatch/web dev --host` e acesse
`http://IP-DO-COMPUTADOR:5173` (o firewall do Windows pode pedir permissão). Mesmo assim,
**notificações push exigem HTTPS** (exceto em `localhost`): para testar o push no celular, use o
item 3 com um domínio ou um túnel HTTPS (por exemplo `cloudflared tunnel --url
http://localhost:3000` apontando para o build de produção do item 2).

## 2. Build de produção sem Docker

```bash
pnpm install
pnpm build                                   # shared + painel (apps/web/dist) + API (apps/api/dist)
cd apps/api
DATABASE_URL=postgres://usuario:senha@localhost:5432/elderwatch \
WEB_DIST=../web/dist NODE_ENV=production APP_URL=https://seu-dominio \
ADMIN_EMAIL=voce@exemplo.com ADMIN_PASSWORD='uma-senha-forte' \
node dist/server.js
```

A API aplica as migrações ao subir e serve o painel na mesma porta. `ADMIN_EMAIL` e
`ADMIN_PASSWORD` criam o primeiro administrador numa instalação vazia. Para experimentar o build
no próprio computador, sem PostgreSQL e sem HTTPS, troque por `DATABASE_URL=pglite:memory`,
`APP_URL=http://localhost:3000` e `COOKIE_SECURE=false` (em produção o cookie de sessão é
`Secure` e só trafega por HTTPS).

Num servidor com Nginx na mesma máquina, como o `elderwatch.codag.site`:

* `TRUST_PROXY=127.0.0.1`: o IP de quem acessa só é lido do `X-Forwarded-For` vindo do Nginx, e o
  Nginx precisa sobrescrever esse cabeçalho (`proxy_set_header X-Forwarded-For $remote_addr;`). Com
  `true`, qualquer um forja o IP e escapa do limite de tentativas de login.
* `LOG_LEVEL=warn`: o log da API não guarda uma linha por requisição com o IP de cada pessoa
  (LGPD). Os registros de acesso com IP ficam só no Nginx, por 14 dias (`logrotate`). O journald não
  foi limitado porque a VM tem outros serviços.
* Backup: `pg_dump` diário às 03:30 UTC (00:30 em Brasília), guardado por 14 dias em
  `/var/backups/elderwatch` (só root lê). Scripts e timers em `deploy/vm/`:
  * `elderwatch-backup`: com `/etc/elderwatch/backup-par-url` (URL de pré-autenticação só de
    escrita de um bucket privado do Object Storage da Oracle, terminada em `/o/`), cada dump também
    sobe para fora da VM. O Object Storage criptografa os objetos com AES-256.
  * `elderwatch-restore-test` (domingo, 04:00 UTC): o último dump volta num banco temporário, as
    tabelas principais são contadas e o banco é apagado. Em 23/11/2026 levou 4 s.
  * Os dois gravam um resumo em `/var/lib/elderwatch/*.json` (`BACKUP_STATUS_DIR`), mostrado na
    tela "Saúde do sistema".
* Ao atualizar o painel, copie os arquivos de `assets/` da versão anterior para a nova pasta antes
  de trocar, e apague os com mais de 7 dias. Quem está com o painel ou o app aberto continua com a
  versão antiga até recarregar, e ela pede arquivos com o nome antigo; sem eles, a tela quebra.
  Arquivo de `assets/` que não existe dá 404, e o painel recarrega sozinho.

### Deploy automático (GitHub Actions)

Desde 23/11/2026, cada push na `main` com os cinco jobs do CI verdes é publicado sozinho pelo job
"Publicar em produção":

1. O job faz o build e monta um pacote com `apps/web/dist`, `apps/api/dist`, as migrações
   (`apps/api/drizzle`), os assets da API e os manifestos do pnpm.
2. O pacote vai por SSH com a chave do segredo `DEPLOY_SSH_KEY` do repositório. Na VM, essa chave
   está no `authorized_keys` do `ubuntu` com `restrict,command="/usr/local/bin/elderwatch-deploy-ssh"`:
   ela só aceita `deploy <commit>` com o pacote na entrada padrão e não abre terminal.
3. `elderwatch-deploy-ssh` roda o `elderwatch-deploy` numa unidade do systemd, que termina mesmo
   se a conexão cair, e um deploy por vez. O script reinstala as dependências da API só quando o
   `pnpm-lock.yaml` muda, mantém os assets do painel da versão anterior por 7 dias, troca as pastas
   (as atuais ficam em `*.old`) e reinicia o serviço.
4. Em até 45 s, o `/api/health` precisa responder e a API precisa servir o `index.html` novo.
   Senão a versão anterior volta sozinha (pastas, dependências e `APP_REVISION`) e o job falha.

Na `main`, uma execução do CI espera a anterior terminar em vez de cancelá-la, para nenhum deploy
ser interrompido. Sem o segredo, o job só avisa que nada foi publicado.

Os scripts ficam em `deploy/vm/`. Depois de mudar algum deles, instale de novo na VM:

```bash
scp deploy/vm/elderwatch-deploy deploy/vm/elderwatch-deploy-ssh ubuntu@<vm>:/tmp/
ssh ubuntu@<vm> 'sudo install -m 755 /tmp/elderwatch-deploy /tmp/elderwatch-deploy-ssh /usr/local/bin/'
```

Deploy à mão pelo mesmo caminho (com a chave de administração da VM):

```bash
pnpm build
tar czf release.tgz apps/web/dist apps/api/dist apps/api/drizzle apps/api/assets package.json \
  pnpm-lock.yaml pnpm-workspace.yaml .npmrc apps/*/package.json packages/*/package.json tools/*/package.json
ssh ubuntu@<vm> "SSH_ORIGINAL_COMMAND='deploy $(git rev-parse --short HEAD)' elderwatch-deploy-ssh" < release.tgz
```

Para testar a volta automática, rode o `elderwatch-deploy` na VM com `SIMULAR_FALHA=1`: ele
publica, finge que a versão nova não respondeu e devolve a anterior. Para revogar a chave, apague a
linha `github-actions-deploy` do `authorized_keys` e o segredo no GitHub.

### Cloudflare na frente do site

Desde 23/11/2026, `elderwatch.codag.site` passa pelo proxy da Cloudflare (plano grátis): proteção
contra DDoS, regras gerenciadas do WAF e as regras abaixo, todas restritas a esse hostname:

| Regra | O que faz |
|-------|-----------|
| Configuração | SSL estrito até a origem (o certificado do Let's Encrypt é conferido), sem injetar o Web Analytics nem ofuscar e-mails no HTML |
| Configuração | `/api/*` sem a verificação de navegador: a pulseira e o app Android não são navegadores |
| Limite de taxa | mais de 5 logins (`POST /api/auth/login`) em 10 s do mesmo IP: bloqueio de 10 s (HTTP 429) |
| WAF próprio | bloqueia varreduras comuns (`.php`, `/wp-`, `/.env`, `/.git`, `phpmyadmin`) |

O certificado que a Cloudflare entrega é do Let's Encrypt (Universal SSL da zona), e a cadeia
termina na ISRG Root X1, que está no pacote de CAs do firmware. A cadeia do Google, usada no domínio
raiz e no `elderwatch-status`, termina na GlobalSign Root CA, que a Mozilla tirou do pacote: com
ela a pulseira não conseguiria conferir o servidor. Não troque a autoridade do Universal SSL.

Na VM (`deploy/vm/`):

* `elderwatch-cloudflare-ips` gera, a partir das faixas oficiais da Cloudflare, o snippet que lê o
  IP real do visitante (`CF-Connecting-IP`, só de conexões vindas da Cloudflare) e o mapa
  `$via_cloudflare`. Assim o limite de login por IP e a auditoria continuam vendo quem acessou.
* `nginx-elderwatch.conf` fecha a origem: conexão que não vem da Cloudflare recebe 403. Os sites
  `calc` e `dieta`, na mesma VM, não mudam.
* A renovação do certificado usa webroot (`/var/www/letsencrypt`), que funciona com e sem o proxy.

Para desligar o proxy, tire antes os dois blocos `if ($via_cloudflare = 0)` do nginx e recarregue;
senão o site responde 403 para todo mundo.

### Monitor externo (Cloudflare Worker)

`deploy/monitor/` é um Worker do plano grátis da Cloudflare que chama `/api/health` a cada minuto,
de fora da VM, e guarda o resultado num banco D1 por 90 dias. Uma falha isolada é confirmada com
uma segunda tentativa antes de contar como queda. A página https://elderwatch-status.codag.site
mostra a disponibilidade em 24 h, 7 e 30 dias, o tempo de resposta visto de fora (p50, p95 e p99),
um dia por barra e as quedas e retornos; `/api/status` devolve o mesmo em JSON.

```bash
cd deploy/monitor
npx wrangler login                                                   # uma vez
npx wrangler d1 execute elderwatch-status --remote --file schema.sql # tabelas (uma vez)
npx wrangler deploy
npx wrangler secret put DISCORD_WEBHOOK_URL                          # opcional: avisos de queda e retorno
```

O cron só é aceito depois que a conta tem um subdomínio `workers.dev`, criado na primeira vez que
alguém abre Workers & Pages no painel da Cloudflare.

## 3. Servidor com Docker Compose (PostgreSQL + HTTPS)

```bash
cp .env.example .env        # ajuste senhas, APP_URL, VAPID e SMS
docker compose up -d --build                          # http://SERVIDOR:3000
# com domínio próprio e certificado automático (Let's Encrypt):
DOMAIN=elderwatch.exemplo.com.br docker compose --profile https up -d --build
```

* O DNS do domínio precisa apontar para o servidor, com as portas 80 e 443 abertas.
* Com o perfil `https`, defina `TRUST_PROXY=true` e `APP_URL=https://SEU_DOMINIO` no `.env` (no
  Compose, o Caddy é o único caminho até a API).
* Sem HTTPS, acessando por `http://IP`, defina `COOKIE_SECURE=false` (senão o navegador não
  guarda o cookie de sessão).
* Atualizar: `git pull && docker compose up -d --build`. Backup do banco:
  `docker compose exec db pg_dump -U elderwatch elderwatch > backup.sql`.

Qualquer serviço que rode contêineres e PostgreSQL gerenciado (Render, Railway, Fly.io, uma VPS
comum) serve: use o `Dockerfile` da raiz e as variáveis de `apps/api/.env.example`.

> O `Dockerfile` e o `docker-compose.yml` não foram executados durante o desenvolvimento (o
> Docker da máquina de desenvolvimento estava desligado). O CI do GitHub
> (`.github/workflows/ci.yml`) compila a imagem a cada push; faça um teste completo antes da
> apresentação. O caminho de produção verificado é o do item 2 (o mesmo build, sem contêiner).

## 4. Notificações no celular (Web Push)

1. Gere as chaves: `pnpm --filter @elderwatch/api vapid` e copie `VAPID_PUBLIC_KEY` e
   `VAPID_PRIVATE_KEY` para o `.env`.
2. Acesse o painel **por HTTPS** no celular, entre e vá em **Ajustes → Notificações neste
   aparelho → Ativar notificações**.
3. No iPhone (iOS 16.4 ou mais novo) é preciso primeiro **Compartilhar → Adicionar à Tela de
   Início** e abrir o ElderWatch por esse ícone.
4. O botão **Enviar teste**, na mesma seção, confirma que está funcionando.

Notificações da web não furam o modo silencioso (ver [`DECISOES.md`](./DECISOES.md), D06); por
isso o SMS existe como canal complementar.

## 5. SMS (Twilio)

O SMS está fora do painel por enquanto (D24). O backend continua pronto para quando voltar.

1. Crie uma conta no Twilio e um número com SMS.
2. No `.env`: `SMS_PROVIDER=twilio`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM`
   (formato `+55…` ou o número do Twilio).
3. Opcional: para registrar a entrega ("entregue às 14:32:21"), a API informa ao Twilio a URL
   `API_PUBLIC_URL/api/webhooks/twilio/status` (precisa ser pública).

Com `SMS_PROVIDER=console`, as mensagens só aparecem no log da API.

## 6. Pulseiras

1. No painel, como administrador: **Pulseiras → Cadastrar pulseira** (ex.: `EW-0004`). O token
   aparece **uma única vez**; copie.
2. Grave o firmware ([`FIRMWARE.md`](./FIRMWARE.md)) e, no console serial:
   `wifi NOME_DA_REDE SENHA`, `api https://SEU_DOMINIO`, `token ewd.EW-0004.…`, `reboot`.
3. Vincule a pulseira à pessoa e ative (exige consentimento registrado e pelo menos um contato
   de emergência — RN04, RN05).
4. Para os testes de aceite, ligue o **Modo de teste** da pulseira ([`TESTES.md`](./TESTES.md)).

## 7. Atualizar o firmware pela rede (OTA)

1. `cd firmware && pio run -e esp32c3` (ou `esp32c3-lowpower`) com a nova `FW_VERSION`.
2. Painel → **Pulseiras → Versões de firmware → Enviar nova versão** com o
   `.pio/build/<env>/firmware.bin`. O servidor confere chip, tamanho e versão gravada.
3. **Publicar**: as pulseiras com versão menor recebem a oferta na próxima telemetria (se a
   bateria estiver acima de 40% e não houver alerta aberto) e o resultado aparece no detalhe de
   cada pulseira.
