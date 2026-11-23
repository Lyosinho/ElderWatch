# Entrega do software do ElderWatch — 05/10/2026

Todo o software do projeto foi construído, revisado e verificado. Este arquivo resume o que foi
entregue, o estado verificado e o que depende de vocês (hardware, contas e versionamento).
Comece pelo [`README.md`](README.md).

## O que foi entregue

| Parte | Pasta | Destaques |
|-------|-------|-----------|
| Firmware da pulseira | `firmware/` | ESP32-C3 (Arduino/PlatformIO): detecção de quedas (queda livre → impacto → imobilidade), SOS segurando 1 s, janela de 15 s com vibração, batimentos e oxigenação, detecção de "no pulso", fila offline persistente, HTTPS, OTA com SHA-256 e retorno automático, console serial de configuração, modo manequim para o teste de aceite e uma variante de baixo consumo (`esp32c3-lowpower`) |
| Backend | `apps/api/` | Fastify + PostgreSQL (ou PGlite embutido): API do painel e da pulseira, motor de alertas (quem avisar, por onde, quando), escalonamento, tempo real (SSE), Web Push, SMS (Twilio), OTA, relatório PDF/CSV, LGPD (consentimento, exportação, exclusão, retenção de 90 dias), auditoria |
| Painel web | `apps/web/` | React (PWA): as 6 telas dos slides *pixel perfect*, tela de socorro no celular e as telas de administração e ajustes na mesma linguagem visual |
| Simulador de pulseira | `apps/simulator/` | pulseira virtual com o mesmo protocolo, para testar e apresentar sem hardware |
| Contrato compartilhado | `packages/shared/` | esquemas do protocolo e da API e formatação em português |
| Documentação | `docs/` | arquitetura, protocolo, API, decisões, design, testes de aceite, rastreabilidade, implantação e roteiro da apresentação |

## Estado verificado (rodado nesta máquina em 05/10/2026)

| Verificação | Resultado |
|-------------|-----------|
| `pnpm typecheck` | sem erros |
| `pnpm lint` | sem erros |
| `pnpm test` | **597 testes** passando (34 contrato, 99 API, 68 simulador, 396 painel) |
| `pnpm --filter @elderwatch/web e2e` | **52 testes** no navegador, incluindo as 6 telas dos slides |
| `pnpm e2e:system` | **9 cenários ponta a ponta** com API real, painel real e pulseiras virtuais: queda com a janela real de 15 s chegando ao painel em menos de 10 s, "Estou a caminho", encerramento, SOS cancelado, fila offline sem duplicar, bateria baixa, escalonamento, OTA confirmada e download corrompido descartado, isolamento entre cuidadores (RN08) |
| Firmware `pio test -e native` | **66 testes** passando |
| Firmware `pio run` | `esp32c3`, `esp32c3-falha-autoteste` e `esp32c3-lowpower` compilando; os três binários validados (chip, tamanho, versão) |
| `pnpm build` + `pnpm smoke:prod` | build de produção sem erros de console nem de CSP, service worker registrado, links diretos funcionando |

### Fidelidade com as telas dos slides (1440×900 @2x; celular 390×844)

| Slide | Com dados de teste | Com o backend real |
|-------|--------------------|--------------------|
| 4 — Visão geral | 0,29% | 0,35% |
| 5 — Alerta chegando | 0,41% | 0,54% |
| 6 — Detalhe do alerta | 0,49% | 0,53% |
| 7 — Página da pessoa | 0,37% | 0,61% |
| 8 — Histórico | 0,38% | 0,38% |
| 9 — Socorro no celular | 0,46% | 0,46% |

Porcentagem de pixels diferentes; o que sobra é antisserrilhamento das letras. Com o backend real,
as diferenças ficam só dentro dos gráficos, porque os próprios slides têm dados que não batem entre
si (ex.: a curva da Maria no slide 4 não é a mesma do gráfico de 24 h do slide 7). Detalhes em
[`docs/TESTES.md`](docs/TESTES.md).

## Revisões independentes

Cada parte passou por uma revisão adversarial depois de pronta; todo defeito só foi corrigido
depois de reproduzido em teste:

* **Firmware**: 6 defeitos corrigidos, entre eles a pulseira travando quando o servidor recusa um
  alerta (ex.: pulseira ainda não ativada) e as quedas do teste com manequim sendo ignoradas.
* **Backend**: 6 defeitos corrigidos, entre eles o tempo de resposta contando o período offline da
  pulseira, o cancelamento de OTA que não surtia efeito, a regra RN04 contornável e a exclusão LGPD
  que deixava dados de saúde; depois, o modo de teste ficou restrito aos administradores e foram
  adicionadas travas contra ações simultâneas no PostgreSQL.
* **Painel**: 9 correções, entre elas o foco saindo dos formulários a cada atualização em tempo
  real e o push continuando ativo depois de sair da conta.
* **Integração**: 2 correções (gráfico do alerta subindo antes da queda; violação de CSP no build
  de produção).

## Decisões que vocês precisam conhecer

Todas estão em [`docs/DECISOES.md`](docs/DECISOES.md). As principais:

* **Cancelamento na pulseira** gera só um registro (aparece no histórico como nos slides), sem
  avisar ninguém — a especificação dizia "nada é enviado", o slide 8 mostra o registro.
* **Oxigenação** aparece como estimativa, sem tom de diagnóstico (a especificação tira SpO2
  "clínico" do escopo, os slides mostram oxigenação).
* **"Toca mesmo no silencioso"** não existe em notificação web; o alerta vai por push de alta
  prioridade e por SMS.
* **SOS exige segurar 1 s** (evita acionamento acidental); um toque cancela dentro da janela.
* **Modo de teste** por pulseira: alertas visíveis só para administradores, sem SMS/push para a
  família, para os testes de aceite.

## O que depende de vocês

1. **Ligações da pulseira** — confirmar no protótipo (detalhes em [`docs/FIRMWARE.md`](docs/FIRMWARE.md)):
   pull-ups do MAX30102 em 3,3 V (não 1,8 V), SDO do GY-291 no GND, TTP223 com saída ativa em alto,
   motor por transistor com diodo no GPIO10, divisor 2×220 kΩ da bateria no GPIO0, OUT+ do TP4056
   no pino 5V.
2. **Calibração no hardware**: limiar de contato com a pele (50 000), ordem dos LEDs do MAX30102
   (`PPG_SWAP_RED_IR`) e fator `BATTERY_CAL` da bateria.
3. **Autonomia (critério "f")**: com a bateria 501530, a versão padrão deve durar ~8–11 h. Usem a
   variante **`esp32c3-lowpower`** no relógio final (estimativa de 25–60 h) e confirmem na bancada:
   o toque e uma queda precisam acordar a pulseira, e o consumo real precisa ser medido.
4. **Teste "b" com manequim**: desde o firmware 1.1.13 a queda vale mesmo sem pele sob o sensor (D27).
5. **Notificação no celular**: exige HTTPS e as chaves VAPID (`pnpm --filter @elderwatch/api vapid`).
   SMS real exige uma conta Twilio; sem ela, os SMS só aparecem no log. Ver [`docs/DEPLOY.md`](docs/DEPLOY.md).
6. **Docker**: os arquivos estão prontos, mas não foram executados aqui (o Docker desta máquina
   estava desligado). O CI do GitHub monta a imagem.
7. **Alarme sonoro no painel**: os navegadores só tocam som depois de um clique na página; clique
   uma vez no painel antes de apresentar.
8. **Tokens de demonstração** (EW-0001 a EW-0003) são públicos: servem só para a demonstração.

## Como versionar (o commit é de vocês)

O repositório já tem `git init`, mas nenhum commit. Sugestão:

```bash
cd C:\Users\lyosi\elderwatch
git add -A
git commit -m "feat: software completo do ElderWatch (firmware, backend, painel e simulador)" \
  -m "Firmware ESP32-C3 com detecção de quedas, SOS, janela de 15 s, fila offline e OTA com rollback; backend Fastify com motor de alertas, escalonamento, SSE, push, SMS, OTA e LGPD; painel React (PWA) fiel às telas da apresentação; simulador de pulseira, contrato compartilhado, testes e documentação." \
  -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

Ao publicar no GitHub, o fluxo `.github/workflows/ci.yml` roda tipos, lint, testes, E2E, telas,
firmware e a imagem Docker.

## Ferramentas instaladas nesta máquina

* PlatformIO (ambiente Python 3.12) e o compilador GCC (WinLibs) em `C:\Users\lyosi\.elderwatch-tools`.
* Chromium do Playwright em `%LOCALAPPDATA%\ms-playwright`.

Nada foi instalado fora da sua pasta de usuário.
