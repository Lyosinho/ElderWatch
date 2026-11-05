# Matriz de rastreabilidade

Cada requisito da Especificação de Requisitos aparece com o lugar onde foi implementado e o
modo como é verificado. Abreviações dos caminhos:

| Prefixo | Pasta |
|---------|-------|
| **F** | `firmware/` (núcleo testável em `lib/ew_core/src/`, drivers e rede em `src/`) |
| **A** | `apps/api/src/` (testes em `apps/api/test/`) |
| **W** | `apps/web/src/` (testes de tela em `apps/web/e2e/`) |
| **S** | `apps/simulator/` (pulseira virtual; testes em `apps/simulator/test/`) |
| **C** | `packages/shared/src/` (contrato) |

Testes do firmware: `firmware/test/<suíte>/test_main.cpp` (rodam no computador com
`pio test -e native`). "Aceite" remete aos critérios do PI em [`TESTES.md`](./TESTES.md), que
só podem ser medidos com a pulseira real — está marcado **(hardware)** onde a verificação
automatizada não substitui o teste físico.

Além dos testes citados em cada linha, `apps/web/e2e-system/system.spec.ts` (`pnpm e2e:system`)
percorre os fluxos principais de ponta a ponta com o backend real, o painel e pulseiras virtuais:
queda com a janela real de 15 s (RF01, RF03, RF05, RF11, RF12, RNF01), "Estou a caminho" e
encerramento (RF13, RF15, D04), SOS cancelado (RF02, RF04, D02), fila sem Wi-Fi e reenvio
idempotente (RF07, UC01 6a), bateria baixa (RF20), escalonamento (RF12), OTA confirmada e download
corrompido descartado (RF09, RF18, RNF08) e RN08 (ver [`TESTES.md`](./TESTES.md), seção 1.1).

## Requisitos funcionais

| Requisito | Onde foi implementado | Como é verificado |
|-----------|-----------------------|-------------------|
| **RF01** Monitorar a aceleração e identificar queda (queda livre, impacto, imobilidade) | F `lib/ew_core/src/FallDetector.*`, `lib/ew_core/src/MotionTracker.*`, `src/hw/Adxl345.*` | F `test_fall_detector` (quedas com e sem queda livre, queda em superfície acolchoada, sentar com força, caminhada, palmas, deitar devagar, corrida…); aceite b e c **(hardware)** |
| **RF02** SOS manual pelo botão de toque | F `lib/ew_core/src/TouchLogic.*`, `lib/ew_core/src/AlertStateMachine.*`, `src/hw/Peripherals.*` | F `test_sos_exige_segurar_e_o_proprio_toque_nao_cancela`, `test_segurar_dispara_hold_uma_vez`; S `alert-machine.test.ts` ("SOS exige segurar o botão…"); aceite e **(hardware)** |
| **RF03** Confirmar por vibração e abrir janela de 15 s | F `AlertStateMachine.*`, `lib/ew_core/src/Haptics.*` | F `test_queda_abre_janela_vibra_e_envia_apos_15s`, `test_vibracao_acionamento_600ms`; S "queda abre a janela de 15 s, lembra aos 10 s e 5 s restantes…" |
| **RF04** Cancelar com toque dentro da janela | F `AlertStateMachine.*`; A `modules/device-api/events.ts` + `modules/alerts/engine.ts` (registro `alert_cancelled`, D02) | F `test_toque_dentro_da_janela_cancela_com_duas_vibracoes`, `test_toque_iniciado_na_janela_cancela_mesmo_soltando_depois`; A `alerts.test.ts` › "cancelamento na pulseira (D02, RF04)" |
| **RF05** Enviar o alerta quando a janela expira | F `src/App.cpp`, `src/net/ApiClient.*`, `src/net/Protocol.*`; A `modules/device-api/routes.ts`, `modules/alerts/engine.ts` | A `alerts.test.ts` › "cria o alerta com os dados da pulseira e a linha do tempo"; S `integration.test.ts` › "queda sem cancelamento vira alerta…" |
| **RF06** Medir batimentos em janelas periódicas e transmitir | F `lib/ew_core/src/PpgEstimator.*`, `src/hw/PpgSensor.*`; A `modules/devices/telemetry.ts` | F `test_ppg_72_bpm_e_spo2_97`, `test_ppg_sem_contato_com_a_pele`; A `devices.test.ts` › "atualiza o estado, grava leituras…"; aceite a **(hardware)** |
| **RF07** Guardar eventos não enviados e reenviar | F `lib/ew_core/src/EventQueue.*`, `src/storage/LittleFsQueueStorage.*` | F `test_fila_envia_alertas_primeiro_e_persiste`, `test_falha_de_gravacao_nao_corrompe_a_fila`; S `event-queue.test.ts` › "persiste no arquivo e sobrevive a uma reinicialização (RF07)" |
| **RF08** Vibrar quando estiver sem conexão | F `src/App.cpp`, `src/net/WifiManager.*`, `Haptics.*` | F `test_falha_de_envio_vibra_uma_vez`, `test_sos_com_alerta_na_fila_sem_rede_vibra_nao_enviado`; S `integration.test.ts` › "sem rede o alerta fica na fila, vibra e é enviado…" |
| **RF09** Atualização remota pelo painel | A `modules/firmware/service.ts`, `modules/device-api/routes.ts` (`/firmware/:jobId`); W `pages/Firmware/`, `pages/DeviceDetail/OtaCard.tsx`; F `src/ota/OtaManager.*` | A `ota.test.ts` › "upload → publicação → oferta → download verificado → sucesso"; W `e2e/admin-firmware.spec.ts`, `e2e/admin-devices.spec.ts`; S `ota.test.ts`; aceite i **(hardware)** |
| **RF10** Voltar à versão anterior se a nova não confirmar o boot | F `src/ota/OtaManager.*` (autoteste + rollback do bootloader), ambiente `esp32c3-falha-autoteste`; A eventos `ota/rolled_back` | A `ota.test.ts` › "versão que não confirma o boot volta sozinha (RF10, UC04 6a)…"; S "versão nova que falha no autoteste volta sozinha…"; aceite i **(hardware)** |
| **RF11** Registrar alerta com pulseira, gatilho, data/hora e versão do firmware | A `db/schema.ts` (tabela `alerts`), `modules/alerts/engine.ts` | A `alerts.test.ts` › "cria o alerta com os dados da pulseira e a linha do tempo" |
| **RF12** Notificar quem cuida em tempo real | A `realtime/bus.ts`, `realtime/sse.ts`, `notifications/dispatcher.ts`, `notifications/push.ts`, `notifications/sms.ts`; W `api/sse.ts`, `lib/alarm.ts`, `public/sw.js` | A `alerts.test.ts` › "quem é avisado (RF12, D05)", "escalonamento (D04)"; A `sse.test.ts`; W `src/api/sse.test.ts` |
| **RF13** Ver alertas ativos e histórico de 7 dias | A `modules/alerts/queries.ts`; W `pages/AlertTakeover/`, `pages/History/` | A `history.test.ts` › "filtra por tipo, pessoa e últimos 7 dias…"; W `e2e/history.spec.ts`, `e2e/pixel.spec.ts` (slides 5 e 8) |
| **RF14** Consultar histórico de batimentos | A `modules/people/service.ts` (`/api/elders/:id/readings`); W `pages/Person/`, `pages/PersonReadings/` | A `history.test.ts` › "agrega por intervalo e apaga leituras com mais de 90 dias", "página da pessoa traz curvas…"; W `e2e/person.spec.ts`, pixel slide 7 |
| **RF15** Confirmar atendimento (quem e quando) ou alarme falso | A `modules/alerts/engine.ts` (`close`); W `components/alert/CloseAlertForm.tsx`, `pages/AlertDetail/` | A `alerts.test.ts` › "encerrar o alerta (RF15, UC03)"; W `e2e/alert.spec.ts` (botão só habilita com desfecho; corpo do POST), pixel slide 6 |
| **RF16** Cadastrar, alterar e remover contatos de emergência | A `modules/contacts/service.ts`; W `pages/Overview/RecipientModal.tsx`, `pages/Settings/sections/ContactsSection.tsx` | A `contacts.test.ts`; W `src/pages/Overview/recipientForm.test.ts`, `e2e/settings-users.spec.ts` |
| **RF17** Cadastrar pulseiras e vincular a idoso e cuidadores | A `modules/devices/service.ts`, `modules/users/service.ts`; W `pages/Devices/`, `pages/DeviceDetail/AccessCard.tsx`, `pages/Settings/sections/UsersSection.tsx` | A `devices.test.ts` › "cadastra a pulseira e mostra o token uma única vez", "só ativa com pessoa, cuidador, contato e consentimento"; W `e2e/admin-devices.spec.ts` |
| **RF18** Publicar firmware e acompanhar o resultado por pulseira | A `modules/firmware/service.ts`; W `pages/Firmware/`, `pages/DeviceDetail/OtaCard.tsx`, `StepTracker.tsx` | A `ota.test.ts`, `review.test.ts` › "cancelar a atualização de uma pulseira (RF18)"; W `e2e/admin-firmware.spec.ts` |
| **RF19** Exigir autenticação no painel | A `auth/`, `http/auth-plugin.ts`; W `pages/Login/`, `layout/session.tsx` | A `auth.test.ts` (login, CSRF, expiração, saída); W `e2e/login.spec.ts` |
| **RF20** Mostrar bateria e última comunicação de cada pulseira | A `modules/devices/telemetry.ts`, `modules/people/state.ts`; W `pages/Overview/AgoraCard.tsx`, `pages/Devices/`, `pages/Person/` | A `devices.test.ts` › "telemetria (RF06, RF20)", `scenario.test.ts` › slide 4; W pixel slide 4 |

## Requisitos não funcionais

| Requisito | Onde foi implementado | Como é verificado |
|-----------|-----------------------|-------------------|
| **RNF01** Alerta no painel em até 10 s após a janela | F envio imediato ao fim da janela; A SSE no registro; horários `receivedAt` e `displayedAt` (`latency` no detalhe do alerta, colunas de latência do CSV em `modules/alerts/report.ts`); W mediana e p95 em `pages/DeviceDetail/DetectionsCard.tsx` | Aceite d com o CSV **(hardware)**; sistema: `e2e-system/system.spec.ts` › "b) queda da Maria com a janela real de 15 s…" exige latência pulseira→servidor e servidor→painel abaixo de 10 s |
| **RNF02** Consultas de histórico em até 3 s | A índices em `db/schema.ts` (alertas por pessoa e horário; leituras por pessoa e horário) | Sem teste de carga automatizado; conferir no critério h |
| **RNF03** ≥ 90% de 30 quedas e ≤ 3 falsos positivos em 8 h | F `FallDetector.*` com limiares configuráveis pelo painel (`pages/DeviceDetail/CalibrationCard.tsx`) | F `test_fall_detector` (sinais sintéticos); aceite b e c **(hardware)**; com manequim, `manequim on` no console |
| **RNF04** Erro médio ≤ 5 bpm | F `PpgEstimator.*` | F `test_ppg_*`; aceite a **(hardware)** |
| **RNF05** 12 h com uma carga | F `src/power/PowerManager.*`, `src/power/PmLocks.*`, ambiente `esp32c3-lowpower` | Estimativa em [`FIRMWARE.md`](./FIRMWARE.md); aceite f **(hardware)** |
| **RNF06** 24 h sem travar, reiniciar ou perder eventos | F fila persistente, watchdog, temporizadores imunes ao estouro do `millis()` | F `test_falha_de_gravacao_nao_corrompe_a_fila`, `test_janela_configuravel_e_estouro_de_millis`, `test_queda_atravessando_estouro_do_millis`; aceite g **(hardware)** |
| **RNF07** Comunicação criptografada | F `src/net/ApiClient.*` com o pacote de CAs `certs/x509_crt_bundle.bin`; HTTPS pelo `deploy/Caddyfile` (perfil `https` do `docker-compose.yml`); cookie `Secure` em produção | Configuração; depende da publicação com domínio e HTTPS ([`DEPLOY.md`](./DEPLOY.md)) |
| **RNF08** Firmware por canal seguro e com integridade verificada | A validação do binário em `modules/firmware/service.ts`; F SHA-256 durante o download em `src/ota/OtaManager.*` | A `ota.test.ts` › "recusa arquivo inválido, de outro chip, grande demais ou de outra versão", "imagem corrompida no caminho…"; S `ota.test.ts`; W `src/pages/Firmware/firmwareFile.test.ts` |
| **RNF09** Bloquear OTA com bateria < 40% | A condições da oferta em `modules/firmware/service.ts`; F pré-condição em `OtaManager.*`; W botão bloqueado em `OtaCard.tsx` | A `ota.test.ts` › "bloqueia com bateria abaixo de 40% e com alerta aberto (RNF09, RN06)"; S "bateria abaixo de 40% adia…"; W `e2e/admin-devices.spec.ts` › "bloqueada com bateria abaixo de 40% (RNF09)" |
| **RNF10** Painel responsivo, funcionando no celular | W `layout/AppShell.tsx` (barra superior + gaveta), `components/alert/MobileAlert.tsx` | W projeto `pixel-mobile` (slide 9), `e2e/alert.spec.ts` › "socorro no celular (390 px)" |
| **RNF11** Nenhuma configuração pelo idoso | F provisionamento pela equipe no console (`src/console/SerialConsole.*`, `src/storage/ConfigStore.*`); configuração enviada pelo servidor (`lib/ew_core/src/DeviceConfig.*`) | F `test_configuracao_completa_e_valida`; A `devices.test.ts` › "altera a configuração (limiares de queda)…" |
| **RNF12** Dados de saúde só para cuidador vinculado e administrador (LGPD) | A `auth/access.ts`, `modules/privacy/audit.ts`, `modules/privacy/retention.ts`, exportação e exclusão em `modules/routes-panel.ts` | A `access.test.ts`, `review.test.ts` › "RN08 em todas as rotas que recebem identificador", "exclusão definitiva (LGPD, D14)" |
| **RNF13** Chrome, Firefox e Safari atuais | W padrões da web (sem APIs exclusivas de um navegador) | Testes automatizados só no Chromium (Playwright). Firefox e Safari: conferência manual. No Safari o "a" de um andar pode não aparecer (diferença só estética) |

## Regras de negócio

| Regra | Onde foi implementada | Como é verificada |
|-------|-----------------------|-------------------|
| **RN01** Toda queda e todo SOS abrem janela de 15 s | F `AlertStateMachine.*` (`cancelWindowS` padrão 15 em C `domain.ts`) | F `test_queda_abre_janela_vibra_e_envia_apos_15s`; S `alert-machine.test.ts` |
| **RN02** Só o idoso cancela, e só na janela; depois cabe a quem cuida | F cancelamento por toque; A o painel só encerra (`close`), não cancela | F `test_toque_dentro_da_janela_cancela_com_duas_vibracoes`; A `alerts.test.ts` › "encerrar o alerta (RF15, UC03)" |
| **RN03** Alerta só é entregue depois de registrado e exibido | F o alerta só sai da fila com `created`/`duplicate`; A `POST /api/alerts/:id/displayed`; W `components/alert/useAlertPresence.ts` | A `alerts.test.ts` › "abrir, exibir e responder (D04, D13, RN03)"; F `test_alerta_recusado_pelo_servidor_libera_novos_alertas`; W `e2e/alert.spec.ts` (`displayed` e `seen` uma vez) |
| **RN04** Cada pulseira com exatamente um idoso e ao menos um cuidador | A `modules/devices/service.ts`, `modules/users/service.ts`, `db/locks.ts` | A `devices.test.ts` › "cada pessoa tem no máximo uma pulseira", "só ativa com…"; `review.test.ts` › "RN04: pulseira ativa mantém pelo menos um cuidador" |
| **RN05** Ao menos um contato de emergência para ativar | A `modules/contacts/service.ts`, `modules/devices/service.ts` | A `contacts.test.ts` › "impede remover ou pausar o último contato ativo…"; W `e2e/settings-users.spec.ts` › "remover o último contato ativo mostra a regra RN05" |
| **RN06** Sem OTA com alerta pendente | A oferta em `modules/firmware/service.ts`; F `OtaManager.*` | A `ota.test.ts` › "bloqueia … com alerta aberto"; S "alerta em andamento adia a atualização (RN06)"; W `e2e/admin-devices.spec.ts` › "bloqueada com alerta aberto (RN06)" |
| **RN07** Batimentos guardados por no máximo 90 dias | A `modules/privacy/retention.ts`, `jobs/scheduler.ts` | A `history.test.ts` › "agrega por intervalo e apaga leituras com mais de 90 dias" |
| **RN08** Cuidador só acessa os idosos vinculados | A `auth/access.ts`, filtro do SSE em `realtime/sse.ts` | A `access.test.ts`, `sse.test.ts`, `review.test.ts` › "RN08 em todas as rotas…"; sistema: `e2e-system/system.spec.ts` › "i) RN08…" (API e tela) |
| **RN09** Nada de diagnóstico | Textos do painel, rodapé do PDF (`modules/alerts/report.ts`), aviso em `pages/PersonReadings/` | W `e2e/person.spec.ts` › "a página avisa sobre retenção e uso não clínico" |

## Casos de uso

| Caso de uso | Caminho no sistema | Verificação |
|-------------|--------------------|-------------|
| **UC01** Detecção automática de queda | F detector → janela → envio; A registro e notificações; W tela de alerta (slides 5, 6 e 9) | Fluxo principal: S `integration.test.ts`; 3a (cancelou): F `test_toque_dentro_da_janela…`; 5a (sem rede): S "sem rede o alerta fica na fila…"; 6a (duplicado): A `alerts.test.ts` › "é idempotente…" e "dois envios simultâneos do mesmo evento geram um único alerta" |
| **UC02** Acionamento manual de socorro | F `TouchLogic`/`AlertStateMachine`; A e W como no UC01 | F `test_sos_exige_segurar…`; 2a: S "SOS cancelado dentro da janela gera só o registro de cancelamento (D02)"; 2b (acordar do baixo consumo): só no ambiente `esp32c3-lowpower` **(hardware)** |
| **UC03** Confirmação de atendimento | W "Estou a caminho" e "Encerrar o alerta"; A `on-the-way` e `close`; 4a alarme falso alimenta a calibração (tabela de detecções em `pages/DeviceDetail/DetectionsCard.tsx`) | A `alerts.test.ts` › "encerrar o alerta (RF15, UC03)"; W `e2e/alert.spec.ts` |
| **UC04** Atualização remota de firmware | A upload, publicação e oferta; F download, verificação, gravação e autoteste | 3a bateria < 40%: A e S `ota.test.ts`; 4a integridade: "imagem corrompida no caminho…"; 6a sem confirmação: "versão que não confirma o boot volta sozinha…"; aceite i **(hardware)** |

## Fluxos principais

| Fluxo | Onde | Verificação |
|-------|------|-------------|
| Escalonamento (Pedro após 1 min sem resposta; "Estou a caminho" interrompe) | A `notifications/dispatcher.ts`, `jobs/scheduler.ts` | A `alerts.test.ts` › "avisa o Pedro depois de 1 min sem ninguém assumir", "abrir o alerta não interrompe o escalonamento" |
| Avisos do dia (bateria baixa, fora do pulso, sem sinal) | A `modules/devices/notices.ts`; W `pages/Overview/TodayCard.tsx`, `lib/feedText.ts` | A `notices.test.ts`; W `src/lib/feedText.test.ts` |
| Modo de teste só para administradores (D18) | A filtros de acesso; W selo "Teste" | A `review.test.ts` › "modo de teste só para administradores (D18)" |
| Cenário dos slides (dados de demonstração) | A `seed/` | A `scenario.test.ts` (valores dos slides 4 a 8) |
| Fidelidade visual com os slides | W todas as telas | W `e2e/pixel.spec.ts`: slides 4–8 (`pixel`) e 9 (`pixel-mobile`) |
