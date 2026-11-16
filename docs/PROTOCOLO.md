# Protocolo pulseira ↔ servidor (v1)

Contrato entre o firmware (e o simulador) e o backend. Os esquemas executáveis estão em
`packages/shared/src/device-protocol.ts`; este documento é a referência legível. Qualquer
mudança precisa ser feita nos dois lugares e no firmware (`firmware/src/net/Protocol.h`).

## Transporte e autenticação

* HTTPS em produção (RNF07). Em desenvolvimento local, HTTP.
* Base: `{API}/api/device/v1`.
* Cabeçalhos obrigatórios em todas as requisições:
  * `Authorization: Bearer ewd.<serial>.<segredo>` — token gerado no cadastro da pulseira
    (o segredo tem 43 caracteres base64url). O servidor guarda só o SHA-256 do segredo.
  * `Content-Type: application/json` (exceto no download de firmware).
  * `X-Firmware-Version: 1.0.3`.
* Horários são milissegundos desde a época Unix (UTC), vindos do relógio da pulseira
  sincronizado por SNTP. Se o SNTP falhar, a pulseira ajusta o relógio pelo `serverTime` das
  respostas. Leituras só são enviadas com horário válido.

## 1. Telemetria — `POST /telemetry`

Enviada a cada `telemetryS` segundos (padrão 60 s) e a cada `alertReadingS` (padrão 20 s)
enquanto houver alerta aberto para a pulseira (`followUp`).

```json
{
  "fw": "1.0.3",
  "boot": 17,
  "uptime": 3605,
  "ts": 1790530200000,
  "battery": { "pct": 64, "mv": 3871, "charging": false },
  "wifi": { "ssid": "Souza_Casa", "rssi": -58 },
  "onWrist": true,
  "motion": { "still": true, "stillMs": 57000 },
  "queue": 0,
  "heap": 154320,
  "cfg": 3,
  "readings": [
    { "ts": 1790530180000, "hr": 74, "spo2": 97, "q": 0.92, "mode": "routine" }
  ]
}
```

| Campo | Tipo | Regras |
|-------|------|--------|
| `fw` | string | versão semver do firmware em execução |
| `boot` | inteiro ≥ 0 | contador de inicializações (NVS) |
| `uptime` | inteiro ≥ 0 | segundos desde a inicialização |
| `ts` | inteiro | horário da pulseira (0 se ainda sem hora) |
| `battery.pct` | 0–100 | estimativa pela curva da LiPo |
| `battery.mv` | inteiro | tensão medida da bateria |
| `battery.charging` | booleano ou `null` | `null` se o pino de carga não estiver ligado |
| `wifi.ssid` / `wifi.rssi` | string / dBm | rede atual e intensidade |
| `onWrist` | booleano ou `null` | contato com a pele (MAX30102) |
| `motion` | opcional | só durante alerta: `still` e há quanto tempo está parado (`stillMs`) |
| `queue` | inteiro | eventos ainda na fila local |
| `heap` | inteiro | memória livre (diagnóstico de estabilidade, RNF06) |
| `cfg` | inteiro | versão da configuração que a pulseira está usando |
| `readings` | até 30 itens | `hr` 30–220 ou `null`; `spo2` 70–100 ou `null`; `q` qualidade 0–1; `mode` `routine` ou `alert` |

Resposta `200`:

```json
{
  "serverTime": 1790530200123,
  "cfg": {
    "version": 4,
    "telemetryS": 60,
    "readingEveryS": 600,
    "readingWindowS": 30,
    "alertReadingS": 20,
    "cancelWindowS": 15,
    "sosHoldMs": 1000,
    "offlineVibrateMin": 10,
    "fall": {
      "freeFallG": 0.5,
      "freeFallMinMs": 60,
      "impactG": 2.5,
      "impactWindowMs": 1000,
      "settleMs": 1500,
      "stillCheckMs": 4000,
      "stillMaxDevG": 0.15,
      "noFreeFallImpactG": 3.5,
      "minOrientationDeg": 0
    }
  },
  "followUp": { "alertId": "4f6c2c3e-1f0b-4a57-9d55-0d1f3c1b9a10" },
  "ota": {
    "jobId": "0b7a3f5e-8f9a-4b8e-a1c3-2c1f6a0e9d77",
    "version": "1.0.4",
    "url": "/api/device/v1/firmware/0b7a3f5e-8f9a-4b8e-a1c3-2c1f6a0e9d77",
    "size": 1180448,
    "sha256": "9f2c…(64 hex)"
  }
}
```

* `cfg` só vem quando a versão do servidor difere de `cfg` enviado pela pulseira.
* `followUp` vem enquanto existir alerta aberto da pulseira; a pulseira passa a medir e enviar a
  cada `alertReadingS` e inclui `motion`. Quando some, ela volta à rotina.
* `ota` só vem quando há atualização liberada e as condições do servidor são atendidas
  (bateria ≥ 40% na última telemetria e nenhum alerta aberto — RN06, RNF09). A pulseira confere
  as condições de novo antes de começar.

## 2. Eventos — `POST /events`

Eventos ficam numa fila persistente na pulseira (RF07) e são enviados assim que gerados, em
lotes de até 20. Cada evento tem `id` único (32 caracteres hexadecimais aleatórios) e o
servidor é idempotente por (`pulseira`, `id`) (UC01 6a).

```json
{ "events": [
  {
    "id": "5d1c9a7e0b3f4e2a8c6d1f0e9b7a3c21",
    "type": "alert",
    "trigger": "fall",
    "triggeredAt": 1790530325000,
    "windowEndedAt": 1790530340000,
    "fw": "1.0.3",
    "battery": 63,
    "hr": 75,
    "spo2": 97,
    "fall": { "impactG": 3.8, "freeFallMs": 180, "stillS": 13.5, "orientationDeg": 72, "thresholdG": 2.5 }
  },
  {
    "id": "0e9b7a3c215d1c9a7e0b3f4e2a8c6d1f",
    "type": "alert_cancelled",
    "trigger": "sos",
    "triggeredAt": 1790507520000,
    "cancelledAt": 1790507524000,
    "fw": "1.0.3"
  },
  { "id": "…", "type": "boot", "at": 1790500000000, "fw": "1.0.3", "reset": "poweron", "partition": "ota_0" },
  { "id": "…", "type": "ota", "at": 1790500100000, "jobId": "…", "status": "failed", "version": "1.0.4", "error": "sha256_mismatch" }
]}
```

| `type` | Quando | Campos |
|--------|--------|--------|
| `alert` | janela de 15 s expirou sem toque (RF05) | `trigger` (`fall`/`sos`), `triggeredAt`, `windowEndedAt`, `fw`, `battery`, `hr`, `spo2`, `fall` (só quedas) |
| `alert_cancelled` | o idoso tocou dentro da janela (RF04, D02) | `trigger`, `triggeredAt`, `cancelledAt`, `fw`, `fall` opcional |
| `boot` | toda inicialização | `fw`, `reset` (`poweron`/`software`/`panic`/`watchdog`/`brownout`/`deepsleep`/`other`), `partition` |
| `ota` | cada etapa da atualização | `jobId`, `status` (`downloading`/`installed`/`succeeded`/`failed`/`rolled_back`/`postponed`), `version`, `error` opcional (`download_failed`, `sha256_mismatch`, `image_invalid`, `write_failed`, `low_battery`, `alert_pending`, `self_test_failed`) |

Resposta `200`:

```json
{
  "serverTime": 1790530340412,
  "results": [
    { "id": "5d1c9a7e0b3f4e2a8c6d1f0e9b7a3c21", "status": "created", "alertId": "4f6c2c3e-…" },
    { "id": "0e9b7a3c215d1c9a7e0b3f4e2a8c6d1f", "status": "duplicate" }
  ]
}
```

`status` por evento: `created`, `duplicate` (já registrado — a pulseira remove da fila),
`ignored` (pulseira inativa ou sem vínculo — `reason` explica; a pulseira remove da fila) ou
`invalid` (evento malformado — removido da fila para não travar). O reenvio de um `id` já
recebido (por exemplo, quando a resposta se perdeu no caminho) devolve o mesmo resultado da
primeira vez: `duplicate` só para eventos que foram registrados; um evento ignorado continua
`ignored` com o mesmo `reason`, e um malformado continua `invalid`. Só um corpo ilegível gera
`400`. Erros `5xx`, falhas de rede ou tempo esgotado mantêm o evento na fila e a pulseira tenta
de novo com espera crescente: 1, 2, 4, 8, 15 e depois 30 s.

Um alerta só conta como entregue depois de `created` ou `duplicate` (RN03). Ao receber a
confirmação, a pulseira vibra o padrão "registrado" (D09). Se o alerta voltar `ignored` ou
`invalid` (por exemplo, pulseira ainda não ativada no painel), ele sai da fila, a pulseira vibra
"não enviado" (3 curtas) e volta a aceitar novos acionamentos.

## 3. Download de firmware — `GET /firmware/:jobId`

Responde o binário (`application/octet-stream`) com os cabeçalhos `Content-Length`,
`X-Firmware-Sha256` e `X-Firmware-Version`. Só responde para a pulseira dona do job.

Fluxo na pulseira (UC04):
1. Confere bateria ≥ 40% e ausência de alerta em andamento; se não, envia `ota/postponed`.
2. Envia `ota/downloading`, grava o binário na partição livre calculando o SHA-256.
3. Se o hash difere do informado, aborta e envia `ota/failed` com `sha256_mismatch` (UC04 4a).
4. Valida a imagem (ESP-IDF), marca a nova partição para o próximo boot, guarda o job na NVS,
   envia `ota/installed` e reinicia.
5. A versão nova executa o autoteste (sensores respondem, Wi-Fi conecta, telemetria aceita) em
   até 120 s. Se passar, confirma a imagem e envia `ota/succeeded`. Se falhar ou travar, o
   bootloader volta para a versão anterior, que envia `ota/rolled_back` com `self_test_failed`
   (UC04 6a, RF10).

## 4. Códigos de erro

| HTTP | Corpo | Ação da pulseira |
|------|-------|------------------|
| 400 | `{"error":"bad_request"}` | descarta o lote (só ocorre com corpo ilegível) |
| 401 | `{"error":"invalid_token"}` | tenta de novo a cada 5 min; registra no log serial |
| 403 | `{"error":"device_disabled"}` | idem 401 |
| 429 | `{"error":"rate_limited"}` | espera 30 s |
| 5xx | — | espera crescente |

## 5. Trecho bruto do sensor óptico — `POST /ppg-raw`

Só a pulseira de bancada (`EW_PPG_CONTINUA`) envia, a cada 1 min e com contato com a pele, um
trecho de ~10 s do infravermelho e do vermelho, para calibrar o estimador de batimentos com o
sinal real do pulso. Campos: `ts` (início, relógio da pulseira), `fs` (amostras/s), `led`
(amplitude dos LEDs), `gaps` (transbordamentos da fila do sensor no trecho) e as listas `ir` e
`red` (até 640 amostras de 18 bits) e, do mesmo intervalo, o acelerômetro em mg (`ax`, `ay`,
`az`, com `accelT0` = atraso da 1ª amostra em ms). Resposta `200` com `{"ok": true}` (um `204` sem corpo fazia o
HTTPClient da ESP32 esperar até o servidor fechar a conexão). O servidor guarda os 30 últimos de cada
pulseira só em memória; a administração lê em `GET /api/devices/:id/ppg-raw`.
