# Cenário de demonstração (dados fictícios dos slides)

Este cenário reproduz a história contada na apresentação. Ele é usado por:
* `apps/api/src/seed` — `pnpm --filter @elderwatch/api seed --scenario slides --at <horário>` grava
  no banco o estado do mundo até o horário pedido (executando as mesmas regras de negócio do
  servidor, com o relógio fixado em cada passo);
* `apps/web/e2e/fixtures` — respostas da API usadas nos testes de fidelidade visual.

Todos os horários são de Brasília (UTC−3). Data base: **domingo, 27/09/2026**.
Curvas de batimentos e oxigenação: `tools/pixel/data/slides-series.json` (digitalizadas das telas).

## Pessoas

| Pessoa | Pronome | Nascimento | Situação | Pulseira | Telefone |
|--------|---------|------------|----------|----------|----------|
| Maria Aparecida | ela | 10/03/1948 (78) | mora sozinha | EW-0001 | +55 34 99811-2040 |
| José Carlos | ele | 02/05/1944 (82) | mora com a esposa | EW-0002 | +55 34 99733-5120 |
| Helena Ferreira | ela | 18/07/1952 (74) | mora com o neto | EW-0003 | +55 34 99652-7781 |

Maria: Rua Olegário Maciel, 412, Centro, Patos de Minas. Wi-Fi da casa `Souza_Casa`.
"Como entrar": *Chave reserva com a vizinha, Dona Célia, casa 418* (versão curta: *Chave com a
Dona Célia, casa 418*). Faixa normal de batimentos 60–100; oxigenação normal ≥ 95%.
José: Rua Major Gote, 1080, Centro, Patos de Minas; Wi-Fi `Carlos_2G`.
Helena: Avenida Getúlio Vargas, 255, Brasil, Patos de Minas; Wi-Fi `Ferreira_Net`.
Consentimento registrado para os três (dado por Ana Souza em 17/08/2026).

## Contas

| Conta | E-mail | Senha | Papel | Vínculos |
|-------|--------|-------|-------|----------|
| Ana Souza | `ana@elderwatch.app` | `elderwatch` | cuidadora | os três |
| Pedro Souza | `pedro@elderwatch.app` | `elderwatch` | cuidador | os três |
| Equipe ElderWatch | `equipe@elderwatch.app` | `elderwatch` | administrador | — |

## Quem recebe os alertas (igual para as três pessoas)

| Contato | Conta | Canais | Atraso | Gatilhos | Telefone |
|---------|-------|--------|--------|----------|----------|
| Ana Souza | Ana | painel, celular | 0 | todos | +55 34 99901-1122 |
| Pedro Souza | Pedro | celular | 60 s | todos | +55 34 99902-3344 |
| Dra. Lúcia Mendes (médica) | — | SMS | 0 | só quedas | +55 34 99903-5566 |

## Pulseiras

Todas com firmware 1.0.3 (atualizado em 20/09), ativas, no pulso.

| Pulseira | Bateria | Último sinal (às 14:30:00) | Batimentos / oxigenação atuais |
|----------|---------|----------------------------|--------------------------------|
| EW-0001 (Maria) | 64% (61% às 16:05; descarga de ~2,23%/h desde 08:00) | 14:29:48 (há 12 s) | 74 bpm / 97% |
| EW-0002 (José) | 82% | 14:29:51 (há 9 s) | 69 bpm / 96% |
| EW-0003 (Helena) | 14% (18% às 13:50) | 14:29:39 (há 21 s) | 71 bpm / 98% |

RSSI de todas: −58 dBm ("sinal bom"). A estimativa da bateria da Maria às 16:05 deve dar
"Dura até amanhã, por volta das 19h" (regressão linear das últimas 6 h extrapolada até 0%).

## Histórico de setembro (slide 8)

| Quando | Pessoa | Gatilho | Como terminou | Quem respondeu | Tempo |
|--------|--------|---------|---------------|----------------|-------|
| 27/09 14:32:05 | Maria | Queda (3,8 g) | Recebeu ajuda | Ana Souza | 20 s |
| 27/09 10:02:12 | José | Botão SOS | Cancelado na pulseira em 4 s | — | — |
| 22/09 19:47:30 | José | Botão SOS | Alarme falso | Ana Souza | 41 s |
| 15/09 07:58:10 | Helena | Queda | Está bem | Ana Souza | 35 s |
| 11/09 16:20:40 | Maria | Queda | Cancelado na pulseira em 9 s | — | — |
| 06/09 02:40:15 | Maria | Botão SOS | Recebeu ajuda | Pedro Souza | 1 min 34 s |
| 03/09 11:05:50 | José | Queda | Cancelado na pulseira em 6 s | — | — |

O tempo de resposta é contado do envio (fim da janela de 15 s) até a primeira abertura. No
SOS de 06/09 (madrugada) a Ana não abriu; o Pedro foi avisado após 60 s e abriu aos 94 s.
Resumo do mês: 7 alertas; 3 cancelados na pulseira; os outros 4 respondidos em 38 s na
mediana. A última queda não cancelada antes do dia 27 é a da Helena em 15/09 ("há 12 dias").

## O dia 27/09

| Horário | Acontecimento |
|---------|---------------|
| 08:14 | Helena tira a pulseira; recoloca às 08:44 ("tirou a pulseira por 30 minutos"; "Provavelmente para o banho.") |
| 10:02:12 | José segura o SOS; cancela às 10:02:16 ("cancelou em 4 segundos") |
| 13:50 | Aviso de bateria da Helena em 18% (push "Bateria da Helena em 18%") |
| **14:30:00** | **Slide 4** — visão geral calma |
| 14:32:05 | Queda da Maria: impacto 3,8 g, queda livre 180 ms, mudança de orientação 72°, limite 2,5 g |
| 14:32:20 | Fim da janela sem toque → alerta enviado; avisa Ana (painel e celular) e Dra. Lúcia (SMS); Pedro agendado para 14:33:20 |
| 14:32:21 | SMS da Dra. Lúcia entregue; alerta exibido no painel da Ana |
| 14:32:40 | Ana toca na notificação e abre o alerta — **slide 9** (celular) |
| **14:33:02** | **Slide 5** — visão geral em modo alerta (anel "há 0:42", "Sem se mexer 57 s", 118 bpm, 95%) |
| 14:33:05 | Ana: "Estou a caminho" → aviso ao Pedro cancelado |
| **14:34:10** | **Slide 6** — detalhe do alerta ("Alerta aberto há 2 min 05 s", 116 bpm, "Sem se mexer 2 min 05 s") |
| 14:48:00 | A pulseira volta a registrar movimento |
| 14:51:00 | Ana encerra: "Recebeu ajuda", observação "Escorregou na cozinha. Cheguei às 14:47 e ela está sem ferimentos." |
| **16:05:00** | **Slide 7** — página da Maria ("Tudo bem agora", 72 bpm, bateria 61%) |
| **18:00:00** | **Slide 8** — histórico de setembro (horário sugerido para a captura) |

Leituras: rotina a cada 10 min nos minutos :05, :15, :25…; durante o alerta, a cada 20 s de
14:32:20 a 14:51:00. A leitura das 14:25 é 75 bpm ("Antes da queda, 75"). Às 14:33:00 a leitura
é 118 bpm e às 14:34:00, 116 bpm.
