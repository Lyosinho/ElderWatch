# Plano de testes

Duas camadas: os **testes automatizados** do software (rodam no computador, sem hardware) e os
**testes de aceite** do Projeto de Intervenção (seção 3.5), feitos com a pulseira real e
registrados com a ajuda do próprio sistema.

## 1. Testes automatizados

| Comando | O que cobre |
|---------|-------------|
| `pnpm --filter @elderwatch/shared test` | contrato: esquemas do protocolo e da API, formatação pt-BR, textos das notificações |
| `pnpm --filter @elderwatch/api test` | regras de negócio (RN01–RN09), motor de alertas, escalonamento, OTA, acesso (RN08), retenção (RN07), cenário dos slides |
| `pnpm --filter @elderwatch/simulator test` | máquina de estados da pulseira virtual, fila offline, OTA simulada |
| `pnpm --filter @elderwatch/web test` | componentes, textos de estado, formulários |
| `pnpm --filter @elderwatch/web e2e` | fluxos no navegador (Chromium, com respostas da API vindas de fixtures) e comparação visual com os slides (projetos `pixel` e `pixel-mobile`) |
| `cd firmware && pio test -e native` | detector de quedas, janela de cancelamento, bateria, batimentos, fila e protocolo (no computador) |
| `cd firmware && pio run -e esp32c3 -e esp32c3-falha-autoteste -e esp32c3-lowpower` | compilação dos três ambientes do firmware |
| `pnpm e2e:system` | **sistema completo**: backend real + painel real + pulseiras virtuais (seção 1.1) |
| `pnpm build && pnpm smoke:prod` | build de produção servido pela própria API: todas as rotas como cuidadora e como administrador, sem erro no console nem violação de CSP, service worker registrado, manifest e deep links |
| `pnpm test` / `pnpm typecheck` / `pnpm lint` | tudo o que é TypeScript, de uma vez (testes, tipos e ESLint) |

O firmware precisa do PlatformIO no `PATH` e, para os testes nativos, de um compilador C++
(`g++`). Nesta máquina eles estão em `C:\Users\lyosi\.elderwatch-tools\pio-venv\Scripts` e
`C:\Users\lyosi\.elderwatch-tools\winlibs\mingw64\bin` (ver [`FIRMWARE.md`](./FIRMWARE.md)).

Resultado em 05/10/2026: 34 (shared) + 99 (api) + 68 (simulador) + 396 (painel) testes
unitários e de integração, 52 testes no navegador com fixtures (46 de fluxo + 6 telas dos slides),
9 cenários de sistema (`pnpm e2e:system`), a fumaça do build de produção (`pnpm smoke:prod`), 66
testes nativos do firmware e os três ambientes compilando. `pnpm typecheck` e `pnpm lint` limpos.

### 1.1 Testes de sistema (`pnpm e2e:system`)

`apps/web/e2e-system/system.spec.ts` sobe a API de verdade (PGlite em memória, roteiro dos slides
às 14:30 com o relógio andando), o painel (Vite) e três pulseiras virtuais do
[simulador](./SIMULADOR.md), que falam o protocolo real com os tokens de demonstração. Nada é
simulado com fixtures. Em ordem, numa história contínua:

| Cenário | O que prova |
|---------|-------------|
| a) visão geral calma | login real da Ana, dados vindos do banco e das pulseiras conectadas |
| b) queda da Maria | janela de **15 s real**; o alerta aparece no painel e a API registra latência pulseira→servidor e servidor→painel abaixo de 10 s (RNF01), a abertura pela Ana e a linha do tempo |
| c) "Estou a caminho" e encerramento | o aviso agendado do Pedro é cancelado (D04); encerrar com "Recebeu ajuda" leva à página da Maria ("Tudo bem agora"), aparece no histórico e a pulseira sai do acompanhamento |
| d) SOS cancelado do José | só um registro no resumo do dia e no histórico; ninguém é chamado (D02) |
| e) sem Wi-Fi | o alerta espera na fila e chega uma única vez quando a rede volta; o reenvio do mesmo evento devolve `duplicate` (RF07, UC01 6a) |
| f) bateria em 18% | aviso no resumo do dia e a pessoa em roxo na barra lateral |
| g) escalonamento | um contato com atraso de 5 s é avisado quando ninguém assume |
| h) atualização remota | firmware enviado e publicado pela tela de versões; a pulseira baixa, confere o SHA-256 e confirma a 1.0.4; depois, com "Corromper o download (teste)", descarta o arquivo e continua na 1.0.4 (RF09, RNF08) |
| i) RN08 | o Pedro não acessa (API e tela) uma pessoa à qual não está vinculado |

### 1.2 Fidelidade com o backend real

Além da comparação com fixtures (`pixel`, `pixel-mobile`), `node tools/pixel/scripts/live-slides.mjs`
sobe a API com `SEED=slides` e o relógio parado no horário de cada tela, abre o painel real logado
como a Ana e compara com o slide. Diferença de pixels (1440×900 @2x; celular 390×844):

| Tela | Fixtures | Backend real | O que explica a diferença restante |
|------|----------|--------------|------------------------------------|
| 4 — visão geral | 0,290% | 0,354% | a curva de 6 h da Maria vem dos dados reais, coerentes com a página da pessoa; no slide 4 essa curva não bate com a do slide 7 |
| 5 — alerta chegando | 0,410% | 0,542% | antes da queda há uma leitura a cada 10 min (o slide desenha uma a cada 20 s); horários reais têm milissegundos (pontos da linha do tempo ~1 px) |
| 6 — detalhe do alerta | 0,494% | 0,530% | mesma razão do gráfico do slide 5 |
| 7 — página da pessoa | 0,370% | 0,608% | a oxigenação chega em números inteiros (protocolo), e o slide desenha frações; vértices da curva de 24 h nos minutos :05, :15… |
| 8 — histórico | 0,384% | 0,384% | idêntico |
| 9 — celular | 0,457% | 0,458% | idêntico |

Os textos, números, cores e a posição de todos os elementos são os mesmos; a diferença está só
no traçado dos gráficos. Ao montar essa comparação apareceu um defeito real, já corrigido: antes
da correção, a linha dos gráficos de alerta subia da última leitura de rotina direto para a
primeira leitura depois da queda, como se o coração tivesse acelerado minutos antes do evento.
Agora os batimentos que a pulseira informa no gatilho viram uma leitura no horário da queda
(`apps/api/src/modules/alerts/engine.ts`, teste "grava os batimentos informados no gatilho…").

### 1.3 Teste de carga

`tools/carga/carga.mjs` cadastra pulseiras de teste (`EW-CARGA-001`…), faz cada uma mandar
telemetria a cada 5 s, como o firmware 1.1.12, em estágios crescentes, mede cada requisição e
lê a tela "Saúde do sistema" no fim de cada estágio. No fim, apaga as pulseiras de teste.

```bash
CARGA_SENHA=… node tools/carga/carga.mjs --api http://localhost:3000 --email equipe@elderwatch.app \
  --estagios 10,50,100,200,400 --estagio-s 40 --saida carga.json
```

Num PC (Ryzen 7 5700X, PostgreSQL 17 local, build de produção), em 23/11/2026:

| Pulseiras | Requisições/s | p50 | p95 | p99 | Erros |
|----------:|--------------:|----:|----:|----:|------:|
| 10 | 2 | 6 ms | 41 ms | 578 ms | 0 |
| 50 | 10 | 5 ms | 7 ms | 22 ms | 0 |
| 100 | 20 | 4 ms | 8 ms | 139 ms | 0 |
| 200 | 40 | 4 ms | 6 ms | 21 ms | 0 |
| 400 | 80 | 4 ms | 6 ms | 8 ms | 0 |

O p99 alto dos primeiros estágios é o aquecimento do processo (compilação do JavaScript e conexões
novas com o banco). As pulseiras de teste não têm pessoa vinculada, então o servidor não grava as
leituras: a carga real por envio é um pouco maior. A VM de produção é bem mais fraca que o PC.

## 2. Preparação para os testes de aceite

1. Suba o sistema (ver [`DEPLOY.md`](./DEPLOY.md)) e entre como administrador.
2. Em **Pulseiras**, abra a pulseira e ligue o **Modo de teste**. Os alertas aparecem em tempo
   real só para administradores, marcados como "Teste"; os cuidadores não os veem e nenhum SMS
   ou push vai para os contatos (D18).
3. Use a planilha de testes com as colunas: data, cenário, entrada, resultado esperado, resultado
   obtido, evidência (PI 3.3, oitava etapa). O botão **Exportar CSV** do histórico gera essas
   colunas com todos os horários (`;` como separador, abre direto no Excel).
4. Ao terminar, desligue o modo de teste.

## 3. Testes de aceite (PI 3.5 / TAP 1.14)

| Critério | Procedimento | Evidência no sistema | Meta |
|----------|--------------|----------------------|------|
| a) Batimentos: erro médio ≤ 5 bpm | 20 medições em repouso, comparando a leitura da pulseira com um oxímetro de dedo ao mesmo tempo | página **Batimentos e oxigenação** (leituras com horário) | erro médio ≤ 5 bpm |
| b) Detecção ≥ 90% de 30 quedas | 30 quedas simuladas em superfície acolchoada (manequim ou integrantes), sem tocar na pulseira. **Com manequim**, digite `manequim on` no console serial antes (sem pele, a pulseira ignoraria as quedas por estar "fora do pulso") e `manequim off` ao terminar | histórico filtrado por "Queda" no período do teste; CSV | ≥ 27 alertas |
| c) ≤ 3 falsos positivos em 8 h | 8 h de uso normal (andar, sentar, deitar, gesticular) | alertas no período (os cancelados na pulseira também são contados) | ≤ 3 |
| d) Alerta no painel ≤ 10 s após a janela | em cada alerta do item b, o sistema mede o fim da janela (relógio da pulseira), a chegada ao servidor e a primeira exibição no painel | CSV: colunas `latencia_pulseira_servidor_ms`, `latencia_servidor_painel_ms` e `latencia_total_fim_janela_ate_painel_ms`; detalhe da pulseira mostra mediana e p95 | total ≤ 10 000 ms (≤ 25 s da queda) |
| e) 20 acionamentos do SOS | segurar o botão 20 vezes seguidas, deixando a janela expirar | 20 alertas "Botão SOS" no histórico, todos com vibração e janela | 20/20 |
| f) Autonomia ≥ 12 h | carga completa, uso real com o Wi-Fi da casa | gráfico **Bateria nas últimas 24 horas** do detalhe da pulseira | ≥ 12 h |
| g) 24 h sem travar nem perder eventos | uso contínuo por 24 h com alertas de teste espalhados | detalhe da pulseira: "Ligada desde" sem reinício; contagem de eventos enviados × registrados | 0 reinícios, 0 perdas |
| h) Tempo real, 7 dias e celular | abrir o painel no celular; disparar um alerta; consultar o histórico | painel muda sozinho; histórico com os últimos 7 dias; layout do celular | ok |
| i) 3 OTA seguidas + imagem corrompida | publicar 3 versões seguidas (ex.: 1.0.4, 1.0.5, 1.0.6) e atualizar; depois enviar com "Corromper o download (teste)" e, separadamente, a versão do ambiente `esp32c3-falha-autoteste` (grava a versão 1.1.90) | **Atualização remota** no detalhe da pulseira: 3 "Confirmada"; a corrompida "descartada"; a com falha "voltou para a versão anterior" | 3/3 e retorno automático |

## 4. Teste rápido sem hardware

Com o backend no ar e o simulador ([`SIMULADOR.md`](./SIMULADOR.md)):
1. `pnpm simulator -- --token <token da EW-0001> --name "Maria Aparecida"` (os tokens de
   demonstração estão em [`apps/api/README.md`](../apps/api/README.md)).
2. Tecle `q` (queda) e não cancele: em 15 s o alerta aparece no painel com alarme.
3. Tecle `s` (SOS) e depois `c` dentro da janela: aparece "cancelou em N segundos" no resumo do
   dia e nada é enviado aos contatos.
4. Tecle `o` (offline), gere uma queda, depois `o` de novo: o alerta chega quando a rede volta,
   sem duplicar.
