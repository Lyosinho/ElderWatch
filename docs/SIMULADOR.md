# Simulador de pulseira

O simulador (`apps/simulator`) é uma **pulseira virtual** que fala exatamente o mesmo protocolo
do firmware ([`PROTOCOLO.md`](./PROTOCOLO.md)). Ele serve para:

* desenvolver e testar o backend e o painel sem o protótipo físico (só existe uma pulseira);
* demonstrar o sistema ao vivo na apresentação (as três pessoas dos slides, com a queda da Maria
  no momento escolhido);
* rodar testes automatizados ponta a ponta (biblioteca `VirtualBracelet`).

Tudo o que ele envia é validado com os esquemas de `packages/shared` antes do envio, e toda
resposta do servidor é validada antes de ser usada. Se o backend sair do protocolo, o simulador
acusa.

## Como rodar

Pré-requisitos: dependências instaladas na raiz (`pnpm install`) e o backend no ar
(`pnpm dev` na raiz, ou só a API).

1. **Obtenha o token de uma pulseira.** Com os dados de demonstração (`pnpm dev` num banco
   vazio), as pulseiras EW-0001 (Maria), EW-0002 (José) e EW-0003 (Helena) já têm tokens fixos,
   impressos no log da API e listados em [`apps/api/README.md`](../apps/api/README.md). Para uma
   pulseira nova, o token é gerado quando o administrador a cadastra (tela Pulseiras do painel)
   ou pelo próprio simulador:

   ```bash
   pnpm simulator -- provision --email equipe@elderwatch.app --password elderwatch \
     --serial EW-0004 --label "Pulseira de testes" --save pulseiras.json
   ```

   Se a pulseira já existir (por exemplo, as do seed `EW-0001`…`EW-0003`), acrescente
   `--rotate` para gerar um token novo. **Atenção:** uma pulseira recém-cadastrada fica sem
   vínculo; os alertas dela são ignorados pelo servidor até o administrador vinculá-la a uma
   pessoa e ativá-la (RN04, RN05).

2. **Ligue a pulseira virtual:**

   ```bash
   pnpm simulator -- --token ewd.EW-0004.… --name "Maria Aparecida" --battery 64 --ssid Souza_Casa
   # ou, com o arquivo gerado no passo 1:
   pnpm simulator -- --devices pulseiras.json
   ```

O terminal mostra o registro de tudo o que a pulseira faz e, embaixo, uma linha de estado por
pulseira (versão, bateria, rede, batimentos, fase do alerta, fila e tempo de resposta do
servidor).

> `pnpm simulator -- <args>` é o atalho da raiz para `pnpm --filter @elderwatch/simulator start -- <args>`.
> Caminhos de arquivo (`--devices`, `--script`, `--save`, `--data-dir`) são relativos à pasta
> onde você chamou o comando.

## Teclas

| Tecla | Ação |
|-------|------|
| `q` | queda detectada pelo acelerômetro (abre a janela de 15 s) |
| `s` | SOS: segura o botão pelo tempo exigido (1 s por padrão, D08) |
| `c` | toque: cancela o alerta dentro da janela (RF04) |
| `m` | a pessoa se mexe / fica parada (aparece no painel como "Sem se mexer") |
| `w` | tira / coloca a pulseira no pulso (D17) |
| `o` | desliga / liga o Wi-Fi (os eventos ficam na fila, RF07/RF08) |
| `b` | bateria: 80% → 40% → 18% → 5% |
| `l` | coloca / tira do carregador |
| `t` | envia a telemetria agora |
| `1`–`9` | escolhe a pulseira (quando há várias) |
| `h` | ajuda |
| `x` ou `Ctrl+C` | sai (a fila fica gravada para a próxima vez) |

## Opções

| Opção | Padrão | Descrição |
|-------|--------|-----------|
| `--api <url>` | `http://localhost:3000` | endereço do backend |
| `--token <token>` | — | token `ewd.<serial>.<segredo>` |
| `--serial <serial>` | o do token | número de série |
| `--name <nome>` | — | nome da pessoa (só exibição) |
| `--fw <versão>` | `1.0.3` | força a versão do firmware |
| `--data-dir <pasta>` | `apps/simulator/.sim-data` | estado e fila persistentes |
| `--fresh` | — | apaga estado e fila antes de começar ("gravar do zero") |
| `--hr-base <bpm>` | `72` | média de batimentos (o ritmo circadiano soma ~2 bpm à tarde e tira ~6 de madrugada) |
| `--spo2-base <%>` | `97` | média de oxigenação |
| `--battery <%>` | `80` | carga inicial |
| `--drain <%/h>` | `2,2` | descarga por hora (1,6× durante alerta) |
| `--charging` | — | começa no carregador |
| `--ssid <rede>` | `Casa_WiFi` | rede Wi-Fi informada na telemetria |
| `--rssi <dBm>` | `-58` | média do sinal (oscila sozinho) |
| `--speed <n>` | `1` | acelera telemetria, leituras, bateria e prazos de rede |
| `--fast-window` | — | acelera também a janela de 15 s e o tempo de segurar o SOS |
| `--no-ntp` | — | sem SNTP: a pulseira começa sem hora e acerta pelo servidor (D12) |
| `--clock-skew <ms>` | `0` | desvio inicial do relógio (com `--no-ntp`) |
| `--ota-fail <modo>` | — | `self-test`, `download` ou `corrupt` (ver OTA) |
| `--seed <n>` | do serial | semente das curvas (mesma semente = mesmas curvas) |
| `--no-exercise` | — | sem caminhadas aleatórias nas curvas |
| `--tz <fuso>` | `America/Sao_Paulo` | fuso do ritmo circadiano |
| `--devices <arquivo>` | — | várias pulseiras (ver abaixo) |
| `--script <arquivo>` | — | roteiro de ações (ver abaixo) |
| `--non-interactive` | — | sem teclado (CI, segundo plano) |
| `--duration <s>` | — | encerra depois de N segundos |
| `--log <pretty\|json>` | `pretty` | registro legível ou uma linha JSON por acontecimento |
| `--quiet` | — | não registra cada telemetria |
| `--verbose` | — | registra também leituras e detalhes da fila |

`elderwatch-sim help` lista tudo. Erros de uso saem com código 2; falhas (rede no cadastro,
arquivo inválido) com código 1.

## O que a pulseira virtual faz

| Comportamento | Como | Origem |
|---------------|------|--------|
| Telemetria | a cada `telemetryS` (60 s) ou `alertReadingS` (20 s) durante alerta; bateria, Wi-Fi, no pulso, fila, memória, versão da configuração | PROTOCOLO §1 |
| Leituras | rotina a cada `readingEveryS` (10 min) e a cada 20 s durante alerta, com qualidade `q`; nenhuma leitura fora do pulso | RF06, D20 |
| Curvas | média individual, ritmo circadiano, ruído correlacionado, caminhadas ocasionais; depois de uma queda os batimentos sobem ~43 bpm (75 → ~118) e descem devagar quando o alerta termina; SOS sobe ~14 bpm | slides 5–7 |
| Queda | impacto 3–4 g (ou o informado), queda livre 120–260 ms, orientação 45–85°, limite `fall.impactG`; impactos abaixo do limite não disparam | RF01 |
| Janela | vibração longa, lembretes aos 10 s e 5 s restantes, toque cancela com duas vibrações e gera `alert_cancelled`; sem toque, envia `alert` | RF03–RF05, D02, D09 |
| Repetições | novos acionamentos são ignorados durante a janela, com alerta na fila ou em acompanhamento | — |
| Fila | arquivo JSON por pulseira; reenvio com espera 1, 2, 4, 8, 15, 30 s; sai da fila só com `created`/`duplicate`/`ignored`/`invalid`; lote recusado (400) é descartado | RF07, RN03 |
| Acompanhamento | após o registro do alerta e enquanto o servidor devolver `followUp`: leituras a cada 20 s com imobilidade (`motion`) | slides 5–6 |
| Sem rede | aviso por vibração depois de 2 min sem conexão, repetido a cada `offlineVibrateMin` | RF08 |
| Relógio | com `--no-ntp`, `ts: 0` até o primeiro `serverTime`; leituras e eventos esperam o horário válido; desvio > 2 s é corrigido | D12 |
| Configuração | adota o `cfg` da resposta (janela, limites, intervalos) e informa a versão na telemetria | PROTOCOLO §1 |
| Energia | bateria ≤ 1% fora do carregador: sono profundo de proteção (para de transmitir); acorda ao ir para o carregador, com boot `deepsleep` | D07 |
| Boot | evento `boot` a cada inicialização (`poweron`, `software`, `deepsleep`) com a partição | PROTOCOLO §2 |

### OTA

Quando a telemetria traz `ota`, a pulseira confere bateria ≥ 40% e ausência de alerta
(senão envia `ota/postponed` uma única vez por motivo), baixa o binário, confere o SHA-256 e a
imagem (byte mágico `0xE9` do ESP32, tamanho e versão embutida `ELDERWATCH_FW_VERSION=`),
envia `installed`, "reinicia" na outra partição e só confirma (`succeeded`, duas vibrações
longas) depois da primeira telemetria aceita. Para os testes de aceite do PI:

| Situação | Como provocar | Resultado |
|----------|---------------|-----------|
| Imagem corrompida no caminho | marcar "corromper o download (teste)" no painel, ou `--ota-fail corrupt` | `failed` / `sha256_mismatch`, continua na versão anterior |
| Versão nova que não confirma a inicialização | `--ota-fail self-test` | `installed` → `rolled_back` / `self_test_failed`, volta à versão anterior |
| Queda de rede no download | `--ota-fail download` | `failed` / `download_failed` |
| Bateria baixa | `--battery 30` | `postponed` / `low_battery` |
| Alerta em andamento | provocar uma queda antes de liberar a versão | `postponed` / `alert_pending` |

O estado (versão, partição, OTA pendente) fica em `.sim-data/<serial>/state.json`; se o
simulador for fechado no meio da atualização, o autoteste é retomado na próxima vez.

## Velocidade

`--speed 60` faz um minuto de pulseira passar em um segundo: telemetria a cada 1 s, leituras a
cada 10 s, bateria descarregando 60× mais rápido e os prazos de rede (aviso de 2 min sem
conexão, autoteste de 120 s) encurtados. Os **horários enviados continuam reais** (o servidor
recebe leituras mais frequentes, não horários no futuro). A janela de 15 s e o tempo de segurar
o SOS só aceleram com `--fast-window` — sem ela dá tempo de cancelar com a tecla `c`.

## Roteiros (`--script`)

Ações em segundos reais desde o início:

```json
{
  "description": "Queda sem cancelamento, depois a pessoa se mexe",
  "steps": [
    { "at": 20, "action": "fall", "impactG": 3.8 },
    { "at": 200, "action": "move" },
    { "at": 600, "action": "exit" }
  ]
}
```

| `action` | Campos | Efeito |
|----------|--------|--------|
| `fall` | `impactG` | queda |
| `sos` | `holdMs` (opcional; menor que o exigido = toque curto, não aciona) | segura o SOS |
| `tap` / `cancel` | — | toque (cancela na janela) |
| `move` / `still` | — | pessoa se mexe / fica parada |
| `wrist` | `value: true\|false` | coloca / tira do pulso |
| `offline` / `online` | — | desliga / liga o Wi-Fi |
| `battery` | `value: <%>` | ajusta a bateria |
| `charging` | `value: true\|false` | carregador |
| `telemetry` | — | telemetria imediata |
| `exercise` | `minutes` | caminhada (batimentos sobem) |
| `log` | `message` | anotação no registro |
| `exit` | — | encerra o simulador |

`device` escolhe a pulseira pelo número de série (padrão: a primeira; `"*"` = todas). Também
é aceita uma lista simples de passos, sem o objeto. Exemplos prontos em
`apps/simulator/examples/roteiros/`: `queda-sem-cancelar.json`, `sos-cancelado.json`,
`sem-rede.json`, `sos-20-cancelados.json` (20 acionamentos cancelados) e `dia-27-09.json`
(acontecimentos do dia dos slides com as três pulseiras).

## Várias pulseiras (`--devices`)

```json
{
  "api": "http://localhost:3000",
  "devices": [
    { "serial": "EW-0001", "token": "ewd.EW-0001.…", "name": "Maria Aparecida", "hrBase": 72, "battery": 64, "ssid": "Souza_Casa" },
    { "serial": "EW-0002", "token": "ewd.EW-0002.…", "name": "José Carlos", "hrBase": 67, "battery": 82 }
  ]
}
```

Campos por pulseira: `serial`, `token` (obrigatório), `name`, `fw`, `hrBase`, `spo2Base`,
`battery`, `drain`, `charging`, `ssid`, `rssi`, `onWrist`, `otaFail`, `seed`, `exercise`. As
opções de linha de comando valem como padrão para todas. Modelo:
`apps/simulator/examples/pulseiras.exemplo.json`. O comando `provision --save` cria e atualiza
esse arquivo.

## Na apresentação

```bash
# 1. backend + painel; em desenvolvimento, um banco vazio já nasce com a demonstração
#    (Maria, José e Helena com as pulseiras EW-0001..EW-0003)
pnpm dev
# 2. em outro terminal: as três pulseiras virtuais, gerando tokens novos para EW-0001..EW-0003
pnpm simulator -- scenario apresentacao --provision \
  --email equipe@elderwatch.app --password elderwatch --save pulseiras.json
# nas próximas vezes basta: pnpm simulator -- scenario apresentacao --devices pulseiras.json
```

`--provision` troca os tokens das três pulseiras: os tokens fixos impressos no log da API deixam
de valer para aquele banco (use o `pulseiras.json` salvo). Roteiro completo da aula em
[`APRESENTACAO.md`](./APRESENTACAO.md).

| Tecla | Acontecimento |
|-------|---------------|
| `q` | Maria cai (impacto 3,8 g, queda livre 180 ms, orientação 72°) e não cancela: em ~15 s o painel e o celular de quem cuida mudam para o alerta |
| `m` | Maria volta a se mexer / fica parada |
| `j` | José aperta o SOS e cancela em 4 s (aparece em "Hoje", ninguém é chamado) |
| `w` | Helena tira / recoloca a pulseira |
| `b` | bateria da Helena em 18% (aviso e push de bateria baixa) |
| `o` | Wi-Fi da Maria desliga / volta (o alerta espera na fila) |
| `t` | telemetria imediata das três |

`--fall-at 90` faz a Maria cair sozinha 90 s depois de começar e `--jose-sos-at 30` dispara o
SOS cancelado do José. Depois que quem cuida clicar em "Estou a caminho" e encerrar o alerta no
painel, a pulseira da Maria sai do acompanhamento e os batimentos voltam ao normal aos poucos.

## Em testes automatizados

O pacote exporta a biblioteca (`import { VirtualBracelet } from '@elderwatch/simulator'`):

```ts
import { VirtualBracelet, memorySink } from '@elderwatch/simulator';

const log = memorySink();
const b = new VirtualBracelet({
  api: 'http://localhost:3000',
  token,                 // de POST /api/devices ou do seed
  dataDir: null,         // fila e estado só em memória
  speed: 60,             // telemetria a cada 1 s
  fastWindow: true,      // janela de 15 s em 250 ms
  exercise: false,       // curvas estáveis
  seed: 1,
  log,
});
await b.start();
b.triggerFall({ impactG: 3.8 });
const { alertId } = await b.waitFor<{ alertId: string | null }>('alert-registered');
// … o teste age no painel (Estou a caminho, encerrar) …
await b.waitFor('follow-up-ended');
await b.stop();
```

Ações: `triggerFall()`, `holdSos(ms?)`, `tap()`, `setMoving()`, `setOnWrist()`, `setNetwork()`,
`setBattery()`, `setCharging()`, `startExercise()`, `sendTelemetryNow()`, `flushQueue()`,
`reboot()`. Leitura: `snapshot()`, `config`, `queuedEvents()`, `buildTelemetry()`.

Eventos (`b.on(...)` ou `b.waitFor(nome, filtro?, tempoLimite?)`): `log`, `state`,
`vibration` (nome do padrão D09), `telemetry` (`{ request, response, rttMs }`),
`telemetry-error`, `events-sent`, `alert-window`, `alert-cancelled`, `alert-queued`,
`alert-registered` (`{ eventId, alertId, status }`), `alert-ignored`, `follow-up`,
`follow-up-ended`, `config`, `ota` (`{ jobId, status, version, error }`), `reboot`, `sleep`,
`clock-synced`.

Os testes do próprio simulador (`pnpm --filter @elderwatch/simulator test`) usam um servidor
falso em `test/helpers/fake-server.ts`, que também pode servir de referência do protocolo.

## Arquivos gerados

`apps/simulator/.sim-data/<serial>/state.json` (contador de boots, versão, partição,
configuração, OTA pendente) e `queue.json` (eventos ainda não confirmados). A pasta está no
`.gitignore`. `--fresh` apaga os de uma pulseira; apagar a pasta reinicia todas.

## Limitações

* Não há acelerômetro: a queda é um evento sintético com medidas plausíveis; o algoritmo de
  detecção é testado no firmware (testes nativos), não aqui.
* A "vibração" é uma linha no terminal com o nome do padrão.
* A verificação da imagem OTA cobre SHA-256, tamanho, byte mágico e versão embutida; não
  executa o binário.
* Eventos gerados sem hora válida ficam em memória até o relógio ser acertado; se o simulador
  for fechado antes disso, eles se perdem (como na RAM da pulseira).
* `--speed` não altera os horários enviados: um dia acelerado gera leituras reais mais densas,
  não um dia "no futuro".
* No Windows, a linha de estado depende de um terminal com suporte a sequências ANSI (Windows
  Terminal, PowerShell 7, VS Code); em outros, use `--log json` ou `--non-interactive`.
