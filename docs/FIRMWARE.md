# Firmware da pulseira

Firmware em C++ sobre o framework Arduino para a **ESP32-C3 SuperMini**, com o acelerômetro
**ADXL345** (GY-291), o sensor óptico **MAX30102**, o botão de toque **TTP223**, o motor de
vibração **1027**, o carregador **TP4056** (USB-C, com proteção) e uma bateria **LiPo 501530
3,7 V**. Código em [`firmware/`](../firmware), protocolo com o servidor em
[`PROTOCOLO.md`](./PROTOCOLO.md), decisões em [`DECISOES.md`](./DECISOES.md) (D02, D07–D12, D17,
D20).

| Item | Valor |
|------|-------|
| Plataforma | PlatformIO `espressif32@7.1.3` (núcleo Arduino 2.0.17, ESP-IDF 4.4) |
| Ambientes | `esp32c3` (bancada), `esp32c3-lowpower` (**relógio final**, light sleep automático), `esp32c3-falha-autoteste` (teste de rollback), `native` (testes) |
| Versão | `fw_version` em `platformio.ini` (marcador `ELDERWATCH_FW_VERSION=` no binário) |
| Uso de memória (1.0.3) | `esp32c3`: RAM estática 73 KB de 320 KB (22,4%), flash 1,15 MB de 1,84 MB da partição (62,7%); `esp32c3-lowpower`: 72 KB (21,9%), 1,16 MB (63,0%) |
| Testes no computador | 66 casos (detector de quedas, alerta, botão, vibração, bateria, batimentos, fila, protocolo) |

## Arquitetura

```mermaid
flowchart LR
  ADXL[ADXL345<br/>50 Hz, FIFO] -- INT1 --> S
  MAX[MAX30102] --> P
  TOUCH[TTP223] --> L
  subgraph Firmware
    S[Tarefa de sensores<br/>prioridade 5<br/>FallDetector + MotionTracker]
    P[Tarefa de batimentos<br/>prioridade 3<br/>janelas de medição, contato com a pele]
    L[Laço principal 20 ms<br/>AlertStateMachine, TouchLogic,<br/>HapticPlayer, bateria, console]
    N[Tarefa de rede<br/>prioridade 2<br/>fila, telemetria, cfg, OTA]
    Q[(Fila de eventos<br/>LittleFS)]
    S -- queda confirmada --> L
    L -- alerta / cancelamento --> Q
    Q --> N
    P -- leituras --> N
    N -- confirmação, followUp, cfg --> L
  end
  L --> MOTOR[Motor de vibração]
  N <-- HTTPS --> API[(Servidor ElderWatch)]
```

* **Tarefa de sensores** — acorda a cada interrupção de marca d'água do FIFO do ADXL345
  (16 amostras, ~320 ms), roda o detector de quedas e o rastreador de imobilidade. Nunca espera
  a rede: a detecção continua mesmo durante um download de firmware.
* **Laço principal** — botão (segurar 1 s = SOS; toque = cancelar), máquina de estados do
  alerta (janela de 15 s), vibrações, bateria, aviso de "sem conexão", console serial,
  autoteste pós-atualização.
* **Tarefa de batimentos** — medição de rotina (`readingWindowS` = 30 s a cada
  `readingEveryS` = 10 min, mediana de trechos de 10 s) e, durante um alerta, uma leitura a cada
  `alertReadingS` = 20 s. Entre medições o MAX30102 fica desligado; a cada minuto faz uma
  verificação rápida (~300 ms) de contato com a pele (D17).
  No ambiente de bancada `esp32c3` (a pulseira de demonstração), `EW_PPG_CONTINUA` deixa o sensor
  sempre ligado: a cada 5 s ele analisa os últimos 10 s, cada análise vira uma leitura e a telemetria
  sai a cada 5 s, para o painel mostrar o pulso quase ao vivo. Gasta bem mais bateria; o `esp32c3-lowpower` mantém a rotina.
  O estimador (`PpgEstimator` + `PpgTracker`) é ajustado para o pulso, onde o batimento fica em
  ~0,02–0,04% da luz (dezenas de vezes menor que no dedo) e a oscilação lenta da respiração é
  muito maior que ele. Calibrado com trechos brutos reais do pulso (`POST /ppg-raw`):
  * linha de base tirada em três passadas de média móvel de 1,5 s, com as pontas estendidas por
    reflexão ímpar (como o `filtfilt` do scipy): resposta plana de 40 a 180 bpm e sobra da
    respiração desprezível; com a janela encolhendo nas bordas, a sobra invadia o trecho;
  * suavização em duas passadas de ~140 ms;
  * o período vem da **autocorrelação** (o atraso entre 40 e 180 bpm em que o sinal mais se repete),
    não da contagem de picos: no pulso o ruído cria picos entre os batimentos e a contagem dava
    73 bpm num pulso real de 52. Se a metade do atraso escolhido também tem pico forte, o período
    é a metade (pulso fraco às vezes favorece o dobro);
  * o `PpgTracker` faz a média da autocorrelação dos últimos 5 trechos de 10 s, um a cada 5 s (~30 s):
    num trecho só, a periodicidade do pulso fraco fica do tamanho da que o ruído alcança por acaso; o
    ruído não se repete entre trechos e se anula. A primeira leitura sai com os 5 trechos (~30 s de
    contato);
  * vale como batimento com periodicidade ≥ 0,6 e repetição no dobro do período ≥ 0,25. Em
    sinais sintéticos: ruído puro, 0 falsos em 2.388 trechos; pulso fraco a 52 bpm, todos certos.
  A SpO2 exige periodicidade de 0,8 ou mais e usa a razão R média dos 3 trechos; a CA do vermelho
  vem da regressão contra o infravermelho: o ruído do vermelho não acompanha o pulso e se anula,
  em vez de puxar a SpO2 para baixo. A corrente dos LEDs se ajusta sozinha (`LedGain`): começa em 7,2 mA e sobe em
  passos de ~1,3x até 15,4 mA enquanto o infravermelho fica abaixo de 150 mil, e desce acima de
  235 mil ou se começar a saturar (teto de 262 mil). No pulso o batimento é da ordem do ruído do
  próprio sensor (~0,015% da luz), e mais luz diminui o peso desse ruído. Sem contato com a pele
  a corrente nunca sobe. A telemetria leva o diagnóstico do último trecho (`ppg`: nível,
  saturação, perfusão, periodicidade, nota, bpm calculado e corrente), que o detalhe da pulseira
  mostra em `ppgDiag`.
* **Tarefa de rede** — envia a fila (alertas primeiro, lotes de até 20, espera crescente
  1→30 s), a telemetria (60 s; 20 s durante alerta), aplica a configuração vinda do servidor e
  conduz a atualização remota.

### Módulos

| Pasta / arquivo | Responsabilidade |
|-----------------|------------------|
| `lib/ew_core/` | **Lógica pura, sem Arduino** (testada no computador): `FallDetector`, `MotionTracker`, `AlertStateMachine`, `TouchLogic`, `Haptics`, `BatteryGauge`, `PpgEstimator`, `EventQueue`, `DeviceConfig`, `Util` (id de evento, semver, token) |
| `src/net/Protocol.*` | JSON do protocolo v1, espelho de `packages/shared/src/device-protocol.ts` (também testado no computador) |
| `src/net/ApiClient.*` | HTTP/HTTPS com o pacote de CAs raiz da Mozilla (`certs/x509_crt_bundle.bin`) e conexão mantida (keep-alive) |
| `src/net/WifiManager.*`, `TimeSync.*` | Wi-Fi com reconexão e modem sleep; SNTP com reserva pelo `serverTime` |
| `src/hw/` | `Adxl345` (registradores), `PpgSensor` (MAX30102), motor, bateria, LED, trava do I2C |
| `src/storage/` | `ConfigStore` (NVS) e `LittleFsQueueStorage` (um arquivo por evento, gravação atômica) |
| `src/ota/OtaManager.*` | download com SHA-256, instalação, autoteste e detecção de rollback |
| `src/power/PowerManager.*` | CPU a 80 MHz (40–80 MHz com light sleep automático no `esp32c3-lowpower`), despertar por GPIO, estado dos pinos no sono e sono profundo de proteção |
| `src/power/PmLocks.*` | travas de energia (`esp_pm`) que impedem o light sleep durante trabalho sensível ao tempo; sem efeito no `esp32c3` |
| `src/console/SerialConsole.*` | provisionamento e diagnóstico pela USB |
| `src/App.*`, `src/main.cpp` | orquestração das tarefas |

## Pinagem e ligação

| Componente | Pino do módulo | ESP32-C3 SuperMini | Observações |
|------------|----------------|--------------------|-------------|
| ADXL345 (GY-291) | VCC / GND | 3V3 / GND | CS em 3V3 (modo I2C) e SDO em GND (endereço 0x53) — padrão do GY-291 |
| | SDA / SCL | **GPIO6 / GPIO7** | I2C a 400 kHz, compartilhado |
| | INT1 | **GPIO3** | marca d'água do FIFO, ativo em nível alto |
| MAX30102 | VIN / GND | 3V3 / GND | endereço 0x57 |
| | SDA / SCL | GPIO6 / GPIO7 | ver "armadilha do módulo roxo" abaixo |
| TTP223 | VCC / GND | 3V3 / GND | jumpers A e B abertos (saída ativa em alto, momentânea) |
| | I/O | **GPIO0** | entrada com pull-down interno |
| Motor 1027 | + | 3V3 | motor de 3 V, ~70 mA |
| | − | coletor/dreno do transistor | NPN (S8050/2N2222, base com 1 kΩ) ou MOSFET N (AO3400) |
| | base/gate do transistor | **GPIO10** | PWM 5 kHz; diodo 1N4148 em paralelo com o motor (catodo no +) |
| Bateria (divisor) | saída da chave (antes do 1N5819) | **GPIO4** | 100 kΩ da chave ao GPIO4 e 100 kΩ do GPIO4 ao GND |
| TP4056 | B+ / B− | bateria | módulo com proteção (DW01 + 8205A) e USB-C |
| | OUT+ / OUT− | 5V / GND da SuperMini | o regulador da placa gera os 3,3 V |
| | CHRG (opcional) | **GPIO5** | fio no catodo do LED vermelho de carga; compile com `-DHAS_CHARGE_PIN=1` |
| LED da placa | — | GPIO8 | só para depuração (pisca sem provisionamento e na janela de 15 s) |

```
                 ┌─────────────────────────────┐
  LiPo 501530 ──►│ TP4056 USB-C   OUT+ ────────┼──► 5V  ┌────────────────────┐
     3,7 V       │ (proteção)     OUT− ────────┼──► GND │  ESP32-C3 SuperMini│
                 │                CHRG ·······─┼──► GPIO5 (opcional)        │
                 └─────────────────────────────┘        │                    │
   chave ─ 100k ─┬─ 100k ─ GND                           │ GPIO4 ◄── divisor  │
                 └──────────────────────────────────────►│                    │
                                                         │ GPIO6 ◄─► SDA ─┬─ ADXL345 (0x53)
   3V3 ─ motor 1027 ─┬─ coletor (NPN) ◄─ 1k ◄─ GPIO10     │ GPIO7 ◄─► SCL ─┴─ MAX30102 (0x57)
         1N4148 ─────┘   emissor ─ GND                   │ GPIO3 ◄── INT1 do ADXL345
                                                         │ GPIO0 ◄── I/O do TTP223
                                                         └────────────────────┘
```

**Por que estes pinos.** GPIO2, GPIO8 e GPIO9 são pinos de *strapping* (definem o modo de
boot; GPIO9 em baixo entra em gravação, GPIO8 tem o LED azul). O ADC2 do ESP32-C3 não é
confiável com o Wi-Fi ligado, então a bateria usa o ADC1 (GPIO0–4). Só GPIO0–5 acordam o chip do
deep sleep: toque, acelerômetro e pino de carga ficam nessa faixa para o modo de proteção.
GPIO6/7 são livres e não são strapping, ideais para o I2C.

**Armadilha do módulo roxo do MAX30102.** Muitos módulos roxos trazem os resistores de pull-up
do I2C ligados ao regulador de **1,8 V**. Com o ESP32 a 3,3 V isso fica abaixo do nível alto
mínimo e o barramento falha de forma intermitente (inclusive derrubando o ADXL345). Corte a
trilha/jumper dos pull-ups do módulo ou mude-os para 3,3 V; os pull-ups do GY-291 bastam.

### Lista de materiais

| Qtd | Item |
|-----|------|
| 1 | ESP32-C3 SuperMini (4 MB de flash) |
| 1 | ADXL345 em módulo GY-291 |
| 1 | MAX30102 em módulo |
| 1 | TTP223 (módulo de toque capacitivo) |
| 1 | Motor de vibração tipo moeda 1027 (3 V) |
| 1 | Transistor NPN S8050/2N2222 (ou MOSFET AO3400) + resistor 1 kΩ + diodo 1N4148 |
| 1 | TP4056 com proteção e USB-C |
| 1 | LiPo 3,7 V 501530 (ou maior, ver energia) |
| 2 | Resistor 100 kΩ (divisor da bateria) |
| 1 | Caixa impressa em 3D (PLA) e pulseira |

## Energia (RNF05: 12 h com uma carga)

O firmware tem **dois sabores**, com o mesmo código-fonte, o mesmo marcador de versão, a mesma
tabela de partições e o mesmo protocolo:

| Ambiente | SDK | Consumo médio estimado | Autonomia com a 501530 (≈150–180 mAh) |
|----------|-----|------------------------|----------------------------------------|
| `esp32c3` | Arduino 2.0.17 pré-compilado (sem gerenciamento de energia) | ≈ 13–18 mA | **≈ 8–11 h** — não atinge as 12 h |
| `esp32c3-lowpower` | Arduino 2.0.17 como componente do ESP-IDF 4.4.7, com light sleep automático | ≈ 2,5–5 mA | **≈ 25–60 h** |

**Recomendação: use `esp32c3-lowpower` no relógio final** (é o único que cumpre o critério "f"
com a célula 501530). O `esp32c3` continua útil na bancada: compila em segundos e o console USB
fica sempre disponível. As duas imagens são compatíveis entre si por OTA (mesmas partições e
bootloader com rollback), mas publique para o relógio sempre imagens do mesmo sabor — uma imagem
`esp32c3` instalada por OTA funciona, porém sem o light sleep.

### Estimativa do `esp32c3` (sem light sleep)

| Parte | Consumo médio estimado |
|-------|------------------------|
| ESP32-C3 a 80 MHz acordado o tempo todo, Wi-Fi em modem sleep máximo (DTIM 3) | 11–15 mA |
| Telemetria HTTPS a cada 60 s com conexão mantida | ~0,5 mA (~2 mA se o servidor fechar a conexão a cada envio) |
| ADXL345 a 50 Hz em baixo consumo | < 0,1 mA |
| MAX30102: 30 s a cada 10 min + verificação de pele por minuto | ~0,1 mA |
| Regulador da placa, divisor (≈10 µA), TP4056/DW01, TTP223 | ~0,1 mA |
| **Total** | **≈ 13–18 mA** |

### Variante de baixo consumo (`esp32c3-lowpower`)

```bash
cd firmware
pio run -e esp32c3-lowpower                 # 1ª vez: baixa ~1 GB de ferramentas e compila o ESP-IDF (vários minutos)
pio run -e esp32c3-lowpower -t upload       # grava bootloader, partições e app pela USB
python tools/check_bin.py .pio/build/esp32c3-lowpower/firmware.bin   # antes de publicar por OTA
```

Como funciona:

* `framework = arduino, espidf`: o núcleo Arduino 2.0.17 é compilado como componente do
  ESP-IDF 4.4.7 (a mesma versão sobre a qual ele foi construído). A configuração fica em
  `firmware/sdkconfig.defaults`, gerado por `tools/gen_sdkconfig_lowpower.py` a partir do próprio
  sdkconfig do Arduino (paridade de Wi-Fi, LWIP, mbedTLS com pacote de CAs, watchdog, FreeRTOS a
  1000 Hz) com: `CONFIG_PM_ENABLE`, `CONFIG_FREERTOS_USE_TICKLESS_IDLE`
  (`CONFIG_FREERTOS_IDLE_TIME_BEFORE_SLEEP=3`), `CONFIG_ESP_WIFI_STA_DISCONNECTED_PM_ENABLE`,
  `CONFIG_ESP_PHY_MAC_BB_PD` (rádio desligado no sono), `CONFIG_PM_SLP_DISABLE_GPIO` (GPIOs
  isolados no sono), CPU a 80 MHz, flash DIO, partições do projeto, sem Bluetooth e, obrigatório,
  `CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE`. O componente `components/esp_littlefs` (v1.14.1, a mesma
  do Arduino) traz o LittleFS da fila de eventos.
* `esp_pm_configure`: CPU entre 40 e 80 MHz e **light sleep automático** sempre que todas as
  tarefas estão bloqueadas; o Wi-Fi continua associado (acorda nos beacons, intervalo de escuta
  3 — modem sleep máximo).
* **Despertar por GPIO** (nível alto): INT1 do ADXL345 (GPIO3) e TTP223 (GPIO0). As interrupções
  desses pinos são de nível, se desarmam ao disparar e são rearmadas pela tarefa (FIFO lido / dedo
  solto), sem tempestade de interrupções.
* **Travas de energia** (`src/power/PmLocks.*`) impedem o sono enquanto há trabalho sensível ao
  tempo: rajadas I2C, janelas de medição do MAX30102 e verificação de pele, requisições HTTPS
  (também CPU no máximo e rádio acordando a cada beacon durante a requisição), download/gravação de
  OTA, padrões de vibração (o PWM do motor para no sono), janela de 15 s / botão pressionado,
  leitura do ADC da bateria e console USB. `status` no console mostra as travas ativas.
* No sono, o pino do motor vira entrada com pull-down (o transistor nunca conduz) e o do LED fica
  com pull-up (apagado); os demais GPIOs ficam isolados.
* Tempos preservados: a janela de 15 s roda com o laço a cada 20 ms e sem sono (trava `Ui`); o
  acompanhamento a cada 20 s depende só dos temporizadores do FreeRTOS, compensados no tickless
  idle; quedas e toques acordam o laço na hora por notificação.

Estimativa (a confirmar com a medição abaixo):

| Parte | Consumo médio estimado |
|-------|------------------------|
| Piso do light sleep com o rádio desligado entre beacons | 0,15–0,8 mA |
| Recepção de beacons (a cada ~300 ms) | 0,3–0,6 mA |
| Despertares das tarefas (FIFO do acelerômetro a cada ~320 ms, laço a cada 200 ms, batimentos a cada 250 ms, rede a cada 1 s) | 0,3–0,8 mA |
| Telemetria HTTPS a cada 60 s (conexão mantida) | 0,2–2 mA |
| MAX30102 + CPU acordada durante as janelas (30 s a cada 10 min) e verificação de pele | 0,7–1 mA |
| ADXL345, regulador, divisor, TP4056/DW01, TTP223 | 0,15–0,25 mA |
| **Total** | **≈ 2,5–5 mA** → 25–60 h com 127–153 mAh utilizáveis |

Custos e cuidados:

* Primeiro build bem mais longo (compila o ESP-IDF inteiro); os seguintes são incrementais.
* Latência de despertar de ~1–3 ms (CPU e rádio religados); irrelevante diante dos 20 ms do laço e
  dos 15 s da janela. Pacotes vindos do servidor fora das requisições podem esperar até ~300 ms
  (intervalo de escuta).
* **Console USB**: o USB do ESP32-C3 desliga no light sleep. Por isso o sono fica bloqueado nos
  **primeiros 60 s após ligar** e enquanto houver computador conectado. Para usar o console,
  conecte a USB e reinicie a placa (botão RESET). Se o upload automático falhar, grave em modo de
  gravação: segure **BOOT**, conecte a USB e solte.
* Para medir consumo, **desconecte a USB** (ela mantém o chip acordado).
* Para mudar a configuração do ESP-IDF, edite `OVERRIDES` em `tools/gen_sdkconfig_lowpower.py`,
  rode o script e apague `firmware/sdkconfig.esp32c3-lowpower` (gerado; os valores dele têm
  prioridade sobre o `sdkconfig.defaults`) antes de compilar.

### Medição para o critério "f" (autonomia ≥ 12 h)

1. Grave o `esp32c3-lowpower`, provisione e coloque a pulseira no pulso (ou num braço de teste),
   sem cabo USB.
2. **Corrente média** (opcional, ajuda a prever o resultado): meça em série com a bateria (B+ →
   multímetro em mA/µA, INA219 ou um medidor de perfil de energia) por 10 min em cada situação:
   ocioso com Wi-Fi, durante uma janela de medição de batimentos e durante um alerta em
   acompanhamento. Autonomia prevista ≈ capacidade utilizável (mAh × 0,85) ÷ corrente média.
3. **Teste real** (o que vale para o critério): carregue até o LED azul do TP4056 acender,
   desconecte o carregador e anote o horário. Use a pulseira normalmente (o modo de teste do painel
   evita avisos aos contatos). O painel recebe a bateria a cada telemetria; o teste termina na
   última telemetria antes do sono de proteção (3,40 V). Aprovado com **≥ 12 h**.
4. Registre na planilha de testes: início, fim, porcentagem de hora em hora (histórico da pulseira
   no painel) e a corrente média medida.

O deep sleep não é usado no dia a dia (D07) porque desligaria a análise contínua do
acelerômetro. Ele entra só como **proteção**: com a bateria abaixo de 3,40 V em três leituras seguidas
(~1 min) e sem alerta em andamento, a pulseira avisa o servidor, vibra duas vezes e dorme até o carregador
ser ligado (se o pino CHRG estiver ligado), o botão ser tocado ou passarem 30 min.

## Detecção de quedas (RF01)

O algoritmo é uma máquina de estados pura (`lib/ew_core/src/FallDetector.*`), alimentada a
50 Hz:

1. **Monitorando** — guarda a orientação de repouso (vetor gravidade médio).
2. **Queda livre** — |a| < `freeFallG` (0,5 g) por pelo menos `freeFallMinMs` (60 ms).
3. **Impacto** — até `impactWindowMs` (1 s) depois do fim da queda livre, |a| ≥ `impactG`
   (**2,5 g**, o "Limite de queda" do painel). Sem queda livre (desmaio, escorregão contra um
   móvel) o impacto precisa ser ≥ `noFreeFallImpactG` (3,5 g).
4. **Acomodação** — espera `settleMs` (1,5 s) para os quiques do impacto passarem; o pico
   continua sendo registrado nos primeiros 300 ms.
5. **Imobilidade** — por `stillCheckMs` (4 s), no máximo 5% das amostras podem ter |a| a mais de
   `stillMaxDevG` (0,15 g) da média. Se `minOrientationDeg` > 0, exige também essa mudança de
   orientação em relação à de antes da queda.
6. **Queda confirmada** — abre a janela de 15 s com o padrão de vibração de acionamento. O
   alerta leva `impactG`, `freeFallMs`, `stillS` (imobilidade até o envio), `orientationDeg` e
   o limite usado (`thresholdG`).

Quedas detectadas com a pulseira **fora do pulso** (sobre a mesa, no carregador) são ignoradas;
o SOS continua funcionando. Nos testes com manequim, `manequim on` desliga essa proteção. Todos os limiares vêm do servidor (`cfg.fall`) e podem ser
calibrados pelo painel sem regravar o firmware.

Os testes `test/test_fall_detector` cobrem: queda com e sem queda livre, queda suave em
superfície acolchoada, três quedas seguidas, estouro do `millis()`, e rejeitam sentar com força,
caminhada longa, balanço vigoroso do braço, palmas contínuas, deitar devagar, corrida leve,
queda seguida de levantar (a pessoa está bem) e queda livre sem impacto.

### Procedimento de calibração (critérios "b" e "c" do PI)

1. No painel, ative o **modo de teste** da pulseira (os alertas não chegam aos contatos reais).
2. Conecte a USB e use `log debug` no console: cada candidato aparece como detectado ou
   descartado, com impacto, queda livre e orientação.
3. **30 quedas simuladas** em superfície acolchoada (colchão ou tatame), com manequim ou
   integrante da equipe: para frente, para trás, de lado, a partir de sentado e escorregando.
   Ninguém toca na pulseira depois da queda. Meta: ≥ 27 detecções. **Com manequim**, digite
   `manequim on` no console antes: sem pele sob o sensor a pulseira se considera "fora do pulso"
   e descartaria todas as quedas (proteção contra a pulseira caindo da mesa). Ao terminar,
   `manequim off` (o `status` e o log de boot avisam enquanto estiver ligado).
4. **8 h de uso normal**: sentar e levantar, andar, escadas, deitar, bater palmas, apoiar o braço
   na mesa, lavar louça. Conte os alertas que **não** foram cancelados. Meta: ≤ 3.
5. Ajuste pelo painel e repita: quedas perdidas → reduza `impactG` (ex.: 2,2 g) ou
   `freeFallMinMs`; falsos positivos → aumente `impactG`, ative `minOrientationDeg` (30–45°) ou
   aumente `stillCheckMs`.
6. Exporte o CSV de alertas do painel para a planilha de testes (cada alerta traz as medidas e
   os horários).

## Alerta, janela de 15 s e vibrações

* **Queda** confirmada ou **SOS** (toque **segurado por 1 s**, `sosHoldMs`) abrem a janela de
  cancelamento (`cancelWindowS` = 15 s, RN01).
* Um **toque** iniciado dentro da janela cancela (RF04) assim que é confirmado (~30 ms), sem
  esperar o dedo sair: duas vibrações curtas e um registro `alert_cancelled` sem notificação (D02).
  Vale o início do toque — quem tocou aos 14,9 s não dispara o alerta por soltar depois dos 15 s.
  O toque que acionou o SOS não cancela. Na janela de uma queda, tocar e **continuar segurando**
  por 1 s cancela a queda e abre um pedido de SOS (para quem caiu e quer pedir ajuda pelo botão).
* Com a **tampa virada para o chão** (até uns 50° de inclinação, pela média da gravidade no
  acelerômetro), o botão é ignorado: não abre SOS nem cancela a janela. O sensor capacitivo não
  distingue o chão de um dedo, e uma queda com o pulso no chão abria um SOS e depois o cancelava,
  sem alerta nenhum. O lado da tampa vem de `ACCEL_LID_SIGN` em `config.h`: `1.0f` com o chip do
  ADXL345 virado para a tampa, `-1.0f` se ele foi montado virado para a pele.
* Sem toque, ao fim da janela o alerta entra na fila e é enviado na hora (RF05); se a rede falhar
  ele permanece na fila persistente e é reenviado (RF07). Um segundo gatilho não cria alerta
  duplicado.
* Ao receber a confirmação do servidor, a pulseira passa ao **acompanhamento**: telemetria e
  leituras a cada 20 s com o tempo "sem se mexer", até quem cuida encerrar o alerta.
  A vibração da própria pulseira não conta como movimento: enquanto o motor vibra, e até 0,3 s
  depois, o rastreador de imobilidade descarta o acelerômetro (a detecção de quedas continua).
* Se o servidor **não registrar** o alerta (`ignored` — pulseira ainda não ativada ou sem
  vínculo —, `invalid`, lote recusado com 400) ou se não houver como gravá-lo na fila, a pulseira
  vibra "não enviado" (3 curtas) e volta a aceitar novos alertas. Ative a pulseira no painel antes
  de testar o SOS.
* A janela de 15 s fica na memória RAM: se a pulseira reiniciar exatamente durante a janela (queda
  de energia, travamento), aquele acionamento se perde. Por isso o watchdog cobre a pior
  requisição de rede (60 s, ver "Robustez") e a bateria crítica leva ao sono de proteção antes de
  o regulador desligar a placa.

| Situação | Padrão (D09) |
|----------|--------------|
| Acionamento (queda ou SOS) | 1 longa (600 ms) |
| Lembrete na janela (10 s e 5 s restantes) | 1 curta (120 ms) |
| Cancelado pelo idoso | 2 curtas |
| Alerta registrado no servidor (ou SOS repetido com alerta aberto) | 1 longa + 1 curta |
| Alerta não enviado (fica na fila), recusado pelo servidor, ou SOS repetido sem rede | 3 curtas |
| Sem falar com o servidor há mais de 2 min (RF08) | 3 curtas, repete a cada `offlineVibrateMin` (10 min) |
| Atualização confirmada | 2 longas |
| Bateria crítica (antes do sono de proteção) | 2 curtíssimas |
| Dois toques: abriu a janela de troca de Wi-Fi | 2 curtas + 1 longa |
| Rede nova salva pelo app | 2 longas |
| Senha errada, rede fora do alcance ou janela fechada sem troca | 1 bem longa (900 ms) |

O aviso de "sem conexão" não toca enquanto a pulseira está carregando nem antes do
provisionamento.

## Compilar, gravar e configurar

Pré-requisitos: [PlatformIO](https://platformio.org) (extensão do VS Code ou
`pip install platformio`).

```bash
cd firmware
pio run -e esp32c3                 # compila (bancada)
pio run -e esp32c3 -t upload       # grava pela USB-C da SuperMini
pio run -e esp32c3-lowpower -t upload   # relógio final (light sleep automático; ver "Energia")
pio device monitor                 # console (115200)
```

Se a placa não entrar em modo de gravação, segure o botão **BOOT** ao conectar a USB. Com o
`esp32c3-lowpower` gravado, a porta USB só existe nos primeiros 60 s após ligar (ou com o
computador conectado desde o boot): aperte **RESET** antes de gravar ou abrir o console.
O pacote de CAs (`certs/x509_crt_bundle.bin`) já está no repositório; para atualizá-lo:
`python tools/gen_crt_bundle.py` (requer `pip install cryptography`).

### Provisionamento pelo console

Nenhuma credencial é compilada no firmware: a mesma imagem serve a todas as pulseiras e é
distribuída por OTA. Cadastre a pulseira no painel (Pulseiras → Cadastrar pulseira), copie o token
mostrado uma única vez e, no console:

```
help
wifi "Souza_Casa" minha-senha
api https://elderwatch.exemplo.com
token ewd.EW-0001.<segredo de 43 caracteres>
status
```

| Comando | Função |
|---------|--------|
| `status` | versão, partição, rede, servidor, hora, bateria, pulso, sensores, estado do alerta, fila |
| `wifi "<rede>" <senha>` | salva uma rede Wi-Fi (aspas para nomes com espaços); até 5, a última salva é tentada primeiro |
| `redes` | redes salvas, na ordem de tentativa |
| `esquecer "<rede>"` | tira uma rede da lista |
| `trocar-wifi` | abre a janela de troca de Wi-Fi pelo app (o mesmo que dois toques no botão) |
| `api <url>` | endereço do servidor (HTTPS em produção; HTTP só em rede local de desenvolvimento) |
| `token <token>` | token da pulseira (validado antes de salvar) |
| `config` | configuração recebida do servidor |
| `fila` | eventos aguardando envio |
| `i2c` | procura dispositivos no barramento (espera 0x53 e 0x57) |
| `test vibrate` / `test fall` | testa o motor / simula uma queda (abre a janela de 15 s) |
| `manequim <on\|off>` | testes com manequim: quedas valem mesmo sem pele no sensor (desligue depois) |
| `log <erro\|aviso\|info\|debug>` | nível do log |
| `reboot` / `factory-reset` | reinicia / apaga rede, servidor, token e fila |

Para desenvolvimento, `include/secrets.example.h` pode ser copiado para `include/secrets.h`
(ignorado pelo Git) e compilado com `-DEW_USE_SECRETS_H=1` para preencher a NVS no primeiro
boot.

### Redes Wi-Fi e troca pelo app

A pulseira guarda até **5 redes** (casa, hotspot do celular, faculdade...). Ao ligar e sempre que
cai, ela busca as redes por perto e tenta as conhecidas que apareceram, na ordem da lista; a que
conecta passa a ser a primeira. Se nenhuma conhecida aparece (rede oculta), tenta todas. Cada rede
tem 12 s para conectar; depois de uma rodada sem sucesso a espera cresce de 5 s até 60 s. Versões
até a 1.0.3 guardavam uma rede só: ela vira a primeira da lista na atualização.

Para trocar a rede **sem cabo**, use o app Android (Pulseiras → "Trocar Wi-Fi por perto"):

1. **Dois toques rápidos** no botão (cada um com até 0,5 s, o segundo até 0,7 s depois do
   primeiro). A pulseira vibra 2 curtas + 1 longa e, por **5 minutos**, cria a rede com o nome do
   serial (ex.: `EW-0004`) e a senha fixa `elderwatch` (o app Android só conecta em WPA2; a senha
   não é segredo). Os dois toques não abrem a janela com alerta em andamento nem
   nos 5 s seguintes a um (os toques que cancelam a janela de 15 s não contam).
2. O app procura as redes `EW-...` por perto, conecta o celular nela por alguns segundos e usa o
   **provisionamento padrão da Espressif** (`wifi_provisioning`, segurança 1: troca de chaves
   Curve25519 e AES-CTR, com o serial como prova de posse). A pulseira mostra as redes de 2,4 GHz
   que enxerga; a senha vai cifrada.
3. A pulseira testa a rede: só confirma ao app (e salva no começo da lista) depois de conectar.
   Senha errada ou rede fora do alcance vibram 1 longa e deixam tentar de novo na mesma janela.
   Quando um celular entra nessa rede, a janela passa a durar pelo menos mais 3 minutos, para dar
   tempo de escolher a rede e digitar a senha.
4. Ao fechar a janela (rede salva ou 5 min sem troca), a pulseira **reinicia** (uns 3 s) para
   voltar ao normal com a lista nova. Nunca reinicia no meio de um alerta: espera ele terminar.

Durante a janela a tarefa de rede fica parada (a conexão TLS é fechada antes de a janela abrir) e
os eventos esperam na fila; quedas e SOS continuam funcionando. A janela usa o rádio Wi-Fi que já
existe: o Bluetooth do núcleo do Arduino (Bluedroid) ocuparia ~700 KB e não cabe na partição de
aplicação (1,75 MB). Limitação conhecida: com o serial como prova de posse, a proteção é a
exigência dos dois toques na própria pulseira e a janela curta; uma prova de posse secreta,
entregue pelo servidor ao app, fica para uma próxima versão.

## Atualização remota (RF09, RF10, UC04)

```mermaid
sequenceDiagram
  participant A as Painel (admin)
  participant S as Servidor
  participant P as Pulseira
  A->>S: upload firmware.bin (versão, SHA-256)
  A->>S: publicar
  P->>S: telemetria (bateria, versão)
  S-->>P: ota {jobId, versão, url, tamanho, sha256}
  P->>P: bateria ≥ 40%? sem alerta? (senão "postponed")
  P->>S: ota downloading
  P->>S: GET /firmware/:jobId (HTTPS)
  P->>P: grava na partição livre calculando SHA-256
  alt hash diferente
    P->>S: ota failed (sha256_mismatch) — continua na versão atual
  else hash confere
    P->>P: ESP-IDF valida a imagem e marca a nova partição
    P->>S: ota installed
    P->>P: reinicia (imagem "pendente de verificação")
    alt autoteste ok em 120 s (acelerômetro, Wi-Fi, telemetria aceita)
      P->>S: ota succeeded
    else falhou ou travou
      P->>P: bootloader volta à versão anterior
      P->>S: ota rolled_back (self_test_failed)
    end
  end
```

Passo a passo:

1. Aumente `fw_version` em `[common]` do `platformio.ini` (ex.: `1.0.4`) e compile.
2. Confira o binário: `python tools/check_bin.py .pio/build/esp32c3/firmware.bin --expect 1.0.4`
   (byte mágico, chip ESP32-C3, tamanho e versão — as mesmas checagens do servidor).
3. No painel (Pulseiras → Firmware), envie `firmware.bin` com a versão 1.0.4 e publique.
4. Em até um ciclo de telemetria (60 s) a pulseira baixa, confere, instala e reinicia; o painel
   mostra cada etapa.

**Critério "i" do PI.** Três atualizações seguidas: repita o passo a passo com 1.0.4, 1.0.5 e
1.0.6. Teste da imagem corrompida: ao pedir a atualização de uma pulseira, marque
**"corromper o download (teste)"**; o servidor altera bytes durante o envio, a pulseira detecta
o SHA-256 diferente, informa `failed / sha256_mismatch` e continua na versão atual. Teste do
retorno automático: `pio run -e esp32c3-falha-autoteste` gera a versão **1.1.90**, que falha de
propósito no autoteste 20 s após iniciar; publique esse binário, aguarde a instalação e confira
que a pulseira volta sozinha à versão anterior e informa `rolled_back`. Depois, aposente a 1.1.90
no painel.

A atualização é recusada com bateria abaixo de 40% (RNF09) ou com alerta em andamento (RN06). Por
enquanto, a pulseira de bancada (ambiente `esp32c3`, `EW_OTA_IGNORA_BATERIA`) atualiza com qualquer
bateria, e o servidor também não exige bateria se `OTA_MIN_BATTERY_PCT=0` (assim está na produção);
a versão final segue a regra dos 40%.
Se um alerta começar durante o download, ele é interrompido e retomado depois.

## Testes no computador

```bash
cd firmware
pio test -e native
```

O ambiente `native` precisa de `gcc`/`g++` no `PATH`. No Linux e no macOS eles já existem. No
Windows, baixe o GCC portátil do [WinLibs](https://winlibs.com) (zip UCRT, sem instalação),
extraia numa pasta do usuário e rode, no PowerShell:

```powershell
$env:PATH = "C:\caminho\para\winlibs\mingw64\bin;" + $env:PATH
pio test -e native
```

Resultado em 05/10/2026: **66 casos, todos passando** (`test_fall_detector` 19,
`test_alert_state_machine` 15, `test_touch_haptics` 9, `test_sensors` 10, `test_queue_protocol` 13).
Rastreabilidade dos requisitos em [`RASTREABILIDADE.md`](./RASTREABILIDADE.md) e procedimentos de
aceite em [`TESTES.md`](./TESTES.md).

## Robustez (RNF06: 24 h sem travar nem perder eventos)

* Watchdog de tarefas de 60 s em todas as tarefas. O prazo cobre a pior requisição HTTPS
  bloqueante da tarefa de rede (DNS até 15 s no núcleo do Arduino + conexão 10 s + TLS 10 s +
  resposta 10 s); com 30 s, uma internet ruim reiniciava a pulseira. O download de firmware
  alimenta o watchdog a cada bloco.
* Fila de eventos em arquivos individuais com gravação atômica (arquivo temporário + renomeação);
  sobras de gravação interrompida são removidas no boot.
* Todos os prazos usam diferenças sem sinal do `millis()` (seguros ao passar dos 49 dias);
  esperas de reenvio são "tempo desde a falha", nunca horários absolutos.
* Memória livre enviada em toda telemetria (`heap`) para acompanhar vazamentos no teste de 24 h.
* Barramento I2C protegido por trava própria (o `Wire` do Arduino não protege a leitura dos bytes
  recebidos entre tarefas).
* Eventos criados antes de a pulseira saber a hora guardam horários relativos ao boot e são
  convertidos no envio (o `serverTime` de qualquer resposta acerta o relógio se o SNTP falhar).

## Solução de problemas

| Sintoma | Verifique |
|---------|-----------|
| `i2c` não mostra 0x53/0x57 | ligações SDA/SCL, alimentação 3V3, pull-ups do MAX30102 (1,8 V) |
| Wi-Fi não conecta | rede 2,4 GHz (a ESP32-C3 não tem 5 GHz), senha, distância; a potência já vem reduzida para 8,5 dBm, o que estabiliza a antena da SuperMini (`WIFI_TX_POWER_QDBM`) |
| "servidor recusou o token" | token completo (`ewd.<serial>.<segredo>`), pulseira cadastrada e ativa no painel |
| Erro de HTTPS | URL com `https://` e certificado público válido (Let's Encrypt, Google, Amazon…); certificados autoassinados não são aceitos — em rede local use `http://` |
| SpO2 sempre baixa ou absurda | canais vermelho/infravermelho invertidos no módulo: compile com `-DPPG_SWAP_RED_IR=1` |
| "fora do pulso" com a pulseira no braço | ajuste `PpgEstimator::kContactIrThreshold` (padrão 50.000) e a intensidade do LED (`PpgSensor::kLedAmplitude`) |
| Bateria com valor errado | resistores do divisor; calibre `BATTERY_CAL` com um multímetro |
| Nada aparece no monitor serial | reabra o monitor após o boot ou use `reboot`; o log não é emitido sem computador conectado |
| Porta USB some ou a gravação falha (`esp32c3-lowpower`) | o USB do chip desliga no light sleep: aperte RESET e conecte em até 60 s (com o computador conectado o sono fica bloqueado), ou segure BOOT ao conectar |
| Consumo acima do esperado (`esp32c3-lowpower`) | `status` no console mostra se o light sleep está ativo e quais travas estão em uso; meça sem a USB, que bloqueia o sono |
| Reinícios ou Wi-Fi instável só no `esp32c3-lowpower` | veja o motivo do reset no log; teste desligar `PM_POWER_DOWN_CPU_IN_LIGHT_SLEEP` e `ESP_PHY_MAC_BB_PD` no gerador (seção "Energia") e, se persistir, use o `esp32c3` com uma bateria maior |

## Limitações conhecidas

* Sem giroscópio: movimentos bruscos seguidos de imobilidade (ex.: uma palma e as mãos paradas no
  colo) podem parecer queda; a janela de 15 s existe para cancelar esses casos.
* Depende do Wi-Fi da casa; sem GPS e sem rede móvel (escopo do projeto).
* Oxigenação e batimentos são estimativas de acompanhamento, não medições clínicas (RN09).
* Contato com a pele pelo nível do infravermelho (`kContactIrThreshold` = 50 mil). No protótipo
  (MAX30102 verde, 7,2 mA e 4096 nA), o pulso dá ~140 a 230 mil e o ar fica bem abaixo. Mas a
  pulseira de bruços na mesa reflete quase igual (~168 mil, sem pulso) e conta como "no pulso". O
  limite fica baixo de propósito: errar para "no pulso" no máximo gera um alarme que a pessoa cancela,
  e errar para "fora do pulso" deixaria passar uma queda de verdade. Separar mesa de pele exigiria
  olhar também o pulso (índice de perfusão) nas leituras.
* Autonomia: com a célula 501530, as 12 h dependem do `esp32c3-lowpower` (estimativa de
  25–60 h, a confirmar pela medição da seção de energia); o `esp32c3` fica em ≈ 8–11 h.
* O firmware foi compilado e a lógica foi testada no computador; a validação no hardware (limiar
  de contato com a pele, calibração da bateria, ordem dos LEDs do MAX30102, consumo real e, no
  `esp32c3-lowpower`, o despertar do light sleep pelo toque e pelo acelerômetro) faz parte das
  etapas de bancada do PI.
