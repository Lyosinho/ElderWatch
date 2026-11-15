# ElderWatch

> Uma pulseira que detecta quedas e avisa quem cuida.

O ElderWatch é uma pulseira para idosos que passam parte do dia sozinhos. Um acelerômetro
identifica quedas, um sensor óptico acompanha batimentos e oxigenação e um botão de toque pede
ajuda. Toda queda ou pedido de SOS abre uma janela de 15 segundos para o próprio idoso cancelar;
se ninguém cancelar, o alerta segue pelo Wi-Fi e chega em segundos ao painel e ao celular de
quem cuida. Projeto Integrador V do curso de Sistemas de Informação do UNIPAM (2026). Este
repositório reúne todo o software do projeto: o firmware da pulseira, o backend e o painel web.

![Visão geral do painel](docs/imagens/visao-geral.png)

> O ElderWatch é um recurso de apoio à comunicação de emergência. Ele não faz diagnóstico e não
> substitui avaliação médica.

## O que tem aqui

| Entrega | Pasta | O que faz |
|---------|-------|-----------|
| **Firmware da pulseira** | [`firmware/`](firmware) | C++/Arduino na ESP32-C3: detecção de quedas, SOS, janela de 15 s com vibração, batimentos e oxigenação, fila offline, telemetria HTTPS e atualização remota com retorno automático |
| **Backend** | [`apps/api/`](apps/api) | API do painel e da pulseira, motor de alertas (quem avisar, quando e por onde), escalonamento, tempo real, push, SMS, OTA, relatórios e LGPD |
| **Painel web** | [`apps/web/`](apps/web) | Painel responsivo (PWA) de quem cuida, fiel às telas da apresentação, com a tela de socorro no celular |
| App Android | [`apps/android/`](apps/android) | O painel no celular com um alarme nativo: quedas e SOS tocam como despertador, em tela cheia, até alguém responder |
| Simulador de pulseira | [`apps/simulator/`](apps/simulator) | Pulseira virtual que fala o mesmo protocolo, para testar e apresentar sem o hardware |
| Contrato compartilhado | [`packages/shared/`](packages/shared) | Esquemas do protocolo e da API e a formatação em português, usados pelo backend, pelo painel e pelo simulador |
| Fidelidade visual | [`tools/pixel/`](tools/pixel) | Telas de referência dos slides e ferramentas de comparação pixel a pixel |
| Caixa 3D | [`hardware/caixa/`](hardware/caixa) | Caixa da pulseira em OpenSCAD, pronta para imprimir, com conferência de encaixe e visualizador 3D |
| Renders | [`hardware/renders/`](hardware/renders) | Imagens e vídeos do produto feitos no Blender |
| Bancada | [`tools/bancada/`](tools/bancada) | Firmware de teste em MicroPython e a página ao vivo dos sensores, usados para validar o protótipo |

## Como funciona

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

1. A pulseira detecta a queda (queda livre, impacto e imobilidade) ou o toque longo no SOS, vibra
   e abre a janela de 15 s. Um toque cancela; cancelar não avisa ninguém.
2. Sem toque, o alerta vai ao servidor (se não houver rede, espera numa fila e é reenviado).
3. O servidor registra, avisa na hora quem deve ser avisado (painel, celular, SMS) e agenda os
   próximos contatos: se ninguém disser "Estou a caminho" em 1 minuto, o próximo é chamado.
4. O painel muda inteiro para o alerta, com o que aconteceu, onde a pessoa está e o que fazer;
   quem cuida encerra o alerta com o desfecho.

Detalhes em [`docs/ARQUITETURA.md`](docs/ARQUITETURA.md) e [`docs/PROTOCOLO.md`](docs/PROTOCOLO.md).

## Telas

| | |
|---|---|
| ![Alerta chegando](docs/imagens/alerta-chegando.png) | ![Detalhe do alerta](docs/imagens/detalhe-do-alerta.png) |
| Alerta chegando (slide 5) | Detalhe do alerta (slide 6) |
| ![Página da pessoa](docs/imagens/pagina-da-pessoa.png) | ![Histórico de alertas](docs/imagens/historico.png) |
| Página da pessoa (slide 7) | Histórico de alertas (slide 8) |
| ![Pulseiras](docs/imagens/pulseiras.png) | ![Detalhe da pulseira](docs/imagens/detalhe-da-pulseira.png) |
| Pulseiras (administração) | Detalhe da pulseira: atualização remota e calibração |
| ![Ajustes](docs/imagens/ajustes.png) | ![Socorro no celular](docs/imagens/socorro-celular.png) ![Visão geral no celular](docs/imagens/visao-geral-celular.png) |
| Ajustes: contatos de emergência | No celular: tela de socorro (slide 9) e visão geral |

As telas dos slides são reproduzidas *pixel perfect* em 1440×900 (diferença de 0,29% a 0,49% dos
pixels, só antisserrilhamento); as demais seguem a mesma linguagem visual
([`docs/DESIGN.md`](docs/DESIGN.md), [`docs/TELAS.md`](docs/TELAS.md)).

## Começando

Requisitos: **Node.js 22** e **pnpm 8** (`npm install -g pnpm@8` ou `corepack enable`).

```bash
pnpm install
pnpm dev
```

* Painel em **http://localhost:5173** (a API fica em http://localhost:3000). Na primeira
  subida o banco embutido (`apps/api/data/pglite`) nasce com a demonstração: Maria, José e
  Helena, as pulseiras EW-0001 a EW-0003 e o histórico dos slides, deslocados para hoje.
* Contas de demonstração (senha `elderwatch`):

  | Conta | Papel |
  |-------|-------|
  | `ana@elderwatch.app` | cuidadora (Maria, José e Helena) |
  | `pedro@elderwatch.app` | cuidador |
  | `equipe@elderwatch.app` | administrador |

* Uma queda ao vivo, sem hardware: em outro terminal,

  ```bash
  pnpm simulator -- --token ewd.EW-0001.vmkF7M06R33rXj6u0Ozw5OFWhmHpxT5iVTU8BtZ9Ckk --name "Maria Aparecida"
  ```

  e tecle `q`. Em 15 s o painel muda para o alerta da Maria. Os tokens de demonstração são fixos e
  públicos ([`apps/api/README.md`](apps/api/README.md)); pulseiras reais recebem um token
  aleatório no cadastro.
* Para recomeçar a demonstração do zero, pare o `pnpm dev` e apague `apps/api/data/`.

Roteiro da apresentação em aula: [`docs/APRESENTACAO.md`](docs/APRESENTACAO.md). Produção com
PostgreSQL e HTTPS: [`docs/DEPLOY.md`](docs/DEPLOY.md).

## Testes

```bash
pnpm test                                  # contrato, API, simulador e painel
pnpm typecheck                             # TypeScript estrito em tudo
pnpm lint                                  # ESLint
pnpm --filter @elderwatch/web e2e          # navegador: fluxos + fidelidade visual com os slides
pnpm e2e:system                            # sistema completo: API real + painel + pulseiras virtuais
pnpm build && pnpm smoke:prod              # build de produção servido pela API (console, CSP, PWA)
cd firmware && pio test -e native          # firmware: lógica pura no computador (precisa de g++)
cd firmware && pio run -e esp32c3 -e esp32c3-lowpower -e esp32c3-falha-autoteste
```

Estado em 05/10/2026: 597 testes de TypeScript (34 do contrato, 99 da API, 68 do simulador e 396
do painel), 52 testes no navegador (46 de fluxo e as 6 telas dos slides), 9 cenários de sistema
com o backend real e pulseiras virtuais, 66 testes nativos do firmware e os três ambientes do
firmware compilando. O firmware precisa do
[PlatformIO](https://platformio.org) — nesta máquina ele está em
`C:\Users\lyosi\.elderwatch-tools` (detalhes em [`docs/FIRMWARE.md`](docs/FIRMWARE.md)).

Os testes de aceite do Projeto de Intervenção (precisão dos batimentos, 30 quedas, latência,
autonomia, 24 h e OTA) dependem da pulseira real e estão descritos em
[`docs/TESTES.md`](docs/TESTES.md); a ligação de cada requisito ao código e aos testes está em
[`docs/RASTREABILIDADE.md`](docs/RASTREABILIDADE.md).

## Estrutura

```
elderwatch/
├── apps/
│   ├── api/          backend (Fastify, Drizzle, PostgreSQL ou PGlite)
│   ├── web/          painel (React + Vite, PWA)
│   ├── android/      app Android (Kotlin): o painel num WebView e o alarme nativo
│   └── simulator/    pulseira virtual (CLI)
├── packages/
│   └── shared/       contrato: domínio, esquemas Zod, formatação pt-BR
├── firmware/         PlatformIO (ESP32-C3, Arduino)
├── hardware/
│   ├── caixa/        caixa da pulseira (OpenSCAD e STL para imprimir)
│   └── renders/      imagens e vídeos do produto (Blender)
├── tools/
│   ├── pixel/        telas de referência e comparação visual
│   ├── imagens/      artes do site em AVIF e WebP
│   └── bancada/      firmware de teste (MicroPython) e página ao vivo dos sensores
├── deploy/           Caddyfile (HTTPS)
├── docs/             documentação (pt-BR) e documentos originais do projeto
├── Dockerfile, docker-compose.yml
└── .github/workflows/ci.yml
```

## Tecnologias

| Parte | Tecnologias |
|-------|-------------|
| Firmware | C++17, Arduino 2.0.17 (ESP-IDF 4.4) no PlatformIO `espressif32@7.1.3`, ArduinoJson 7.4.3, SparkFun MAX3010x 1.1.2, Unity |
| Backend | Node.js 22, TypeScript 5.9, Fastify 5.12, Zod 4.6, Drizzle ORM 0.45, PostgreSQL (`pg` 8.23) ou PGlite 0.5, web-push 3.6, pdfkit 0.20 |
| Painel | React 19.3, React Router 7.18, TanStack Query 5.104, Vite 7.3, CSS Modules, lucide-react, fonte Inter 4.1 |
| Testes | Vitest 4.1, Playwright 1.63, Unity (firmware) |
| Ferramentas | pnpm 8 (workspaces), Prettier, Docker + Caddy, GitHub Actions |

## Documentação

| Documento | Conteúdo |
|-----------|----------|
| [`docs/ROADMAP.md`](docs/ROADMAP.md) | plano de implementação e estado de cada etapa |
| [`docs/DECISOES.md`](docs/DECISOES.md) | decisões tomadas onde requisitos e slides divergem |
| [`docs/ARQUITETURA.md`](docs/ARQUITETURA.md) | componentes, banco de dados, motor de alertas, segurança, configuração |
| [`docs/PROTOCOLO.md`](docs/PROTOCOLO.md) | protocolo pulseira ↔ servidor |
| [`docs/API.md`](docs/API.md) | rotas da API do painel |
| [`docs/FIRMWARE.md`](docs/FIRMWARE.md) | firmware: pinagem, energia, detecção, OTA, gravação |
| [`docs/SIMULADOR.md`](docs/SIMULADOR.md) | simulador de pulseira |
| [`docs/DESIGN.md`](docs/DESIGN.md) e [`docs/TELAS.md`](docs/TELAS.md) | design system medido nos slides e telas |
| [`docs/CENARIO_SLIDES.md`](docs/CENARIO_SLIDES.md) | dados fictícios da demonstração |
| [`docs/TESTES.md`](docs/TESTES.md) | testes automatizados e de aceite |
| [`docs/RASTREABILIDADE.md`](docs/RASTREABILIDADE.md) | requisito → código → teste |
| [`docs/DEPLOY.md`](docs/DEPLOY.md) | como rodar e publicar |
| [`docs/APRESENTACAO.md`](docs/APRESENTACAO.md) | roteiro da demonstração em aula |
| [`docs/referencias/`](docs/referencias) | especificação de requisitos, projeto de intervenção, TAP e apresentação originais |

## Equipe

Alex Barros, Lucas Pereira Silva e Rafael Mariano de Paula Dias — Projeto Integrador V,
Sistemas de Informação, Centro Universitário de Patos de Minas (UNIPAM), sob orientação do
Prof. Ms. Eder Manoel de Santana.

## Licença

Código sob a licença MIT ([`LICENSE`](LICENSE)). A fonte Inter é distribuída sob a SIL Open
Font License; os demais componentes de terceiros e suas licenças estão listados no `LICENSE`.
