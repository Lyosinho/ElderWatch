# Roteiro da demonstração em aula

## Slides técnicos no navegador

A página `/apresentacao` (pública, sem login) tem os slides técnicos: arquitetura, stack, sensor de
movimento, sensor óptico, segurança e criptografia, e LGPD. As setas, o espaço e Home/End trocam de
slide; F liga a tela cheia. Os gráficos do sensor óptico usam um sinal real da pulseira, e as
ilustrações de cada seção foram geradas localmente no estilo da arte da casa.

Tudo roda no notebook, sem internet depois da instalação. A pulseira real é opcional: o
simulador ([`SIMULADOR.md`](./SIMULADOR.md)) faz o papel das pulseiras da Maria, do José e da
Helena.

## Antes da aula

1. Com internet, uma única vez: `pnpm install` na raiz do projeto.
2. Para a história começar "hoje", comece com o banco limpo: apague a pasta `apps/api/data/`
   (se existir).
3. Terminal 1: `pnpm dev`. Espere a API (porta 3000) e o painel (porta 5173) subirem.
4. No navegador, abra http://localhost:5173 e entre como `ana@elderwatch.app` / `elderwatch`.
   Clique uma vez em qualquer lugar da página: o navegador só libera o som do alarme depois de um
   clique ou tecla. Deixe a janela em tela cheia (F11).
5. Terminal 2, na primeira vez:

   ```bash
   pnpm simulator -- scenario apresentacao --provision \
     --email equipe@elderwatch.app --password elderwatch --save pulseiras.json
   ```

   Isso gera tokens novos para EW-0001, EW-0002 e EW-0003 e liga as três pulseiras virtuais.
   Nas próximas vezes (com o mesmo banco): `pnpm simulator -- scenario apresentacao --devices
   pulseiras.json`. Em poucos segundos as três pessoas aparecem conectadas ("há N s").
6. Opcional, celular recebendo o push: exige HTTPS e internet — siga
   [`DEPLOY.md`](./DEPLOY.md), itens 2 e 4 (build de produção, túnel HTTPS, chaves VAPID e
   **Ajustes → Notificações neste aparelho**). No iPhone, adicione o ElderWatch à Tela de Início.

## Durante a apresentação

| Momento | O que fazer | O que acontece |
|---------|-------------|----------------|
| 1. Dia normal | mostrar a **Visão geral** | as três pessoas com batimentos das últimas 6 horas, oxigenação, bateria e último sinal; resumo do dia; quem recebe os alertas |
| 2. Pedido cancelado | tecla `j` no terminal do simulador | o José aperta o SOS e cancela em 4 s: aparece em "Hoje" ("Como ele cancelou, ninguém foi chamado") |
| 3. A queda | tecla `q` | a pulseira da Maria "vibra" e abre a janela de 15 s (o terminal mostra os lembretes); explicar que um toque cancelaria |
| 4. O alerta chega | esperar os 15 s | o painel inteiro fica laranja, o alarme toca e a aba pisca; "Quem foi avisado" mostra você no painel, a Dra. Lúcia por SMS (no log da API) e o Pedro agendado para 1 minuto depois |
| 5. Assumir | **Estou a caminho** | abre o detalhe do alerta: o que a pulseira mediu, linha do tempo ("Por isso o Pedro não foi chamado") |
| 6. Encerrar | escolher **Recebeu ajuda**, escrever uma observação, **Encerrar alerta** | volta para a página da Maria, "Tudo bem agora", com o pico dos batimentos marcado no gráfico de 24 h |
| 7. Histórico | **Histórico de alertas** | o mês com os alertas, quem respondeu e em quanto tempo; **Baixar relatório em PDF** |
| 8. Bastidores (opcional) | entrar como `equipe@elderwatch.app` → **Pulseiras** | estado das pulseiras, atualização remota, calibração e modo de teste |

Outras teclas do cenário: `m` (Maria volta a se mexer / fica parada), `w` (Helena tira ou
recoloca a pulseira), `b` (bateria da Helena em 18%), `o` (Wi-Fi da Maria cai e volta — o
alerta espera na fila e chega quando a rede volta), `t` (telemetria imediata). Com
`--fall-at 90`, a Maria cai sozinha 90 s depois de o simulador começar.

## Se algo der errado

* **Sem internet na sala:** nada muda no painel nem no simulador (tudo é `localhost`); só o push
  no celular deixa de funcionar.
* **"Sem conexão com o servidor" no painel:** confira o terminal do `pnpm dev`.
* **Pessoas "sem sinal":** o simulador não está rodando ou os tokens não batem com o banco.
* **Recomeçar do zero:** pare o `pnpm dev` e o simulador, apague `apps/api/data/`, suba o
  `pnpm dev` de novo e rode o cenário outra vez **com `--provision`** (o banco novo volta aos
  tokens de demonstração; o `pulseiras.json` antigo deixa de valer).

## Mostrar exatamente as telas dos slides

Para abrir o painel parado em um horário dos slides (por exemplo o alerta das 14:33:02), sem
interação, suba a API com o roteiro dos slides e o relógio congelado. No PowerShell:

```powershell
$env:DATABASE_URL="pglite:memory"; $env:SEED="slides"; $env:DEMO_CLOCK="2026-09-27T14:33:02-03:00"; $env:DEMO_CLOCK_MODE="frozen"
pnpm --filter @elderwatch/api dev
```

e, em outro terminal, `pnpm --filter @elderwatch/web dev`. Os horários de cada slide estão em
[`apps/api/README.md`](../apps/api/README.md). Com `DEMO_CLOCK_MODE=flowing`, o relógio anda a
partir do horário escolhido e a história continua (o Pedro é avisado às 14:33:20 se ninguém
clicar em "Estou a caminho").
