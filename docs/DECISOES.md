# Decisões de projeto

Registro das decisões tomadas na implementação, principalmente onde os documentos do projeto
(Especificação de Requisitos, Projeto de Intervenção, TAP) e as telas da apresentação divergem
ou deixam lacunas. Cada decisão cita a origem.

## D01 — Painel web responsivo instalável (PWA), sem aplicativo nativo
**Origem:** TAP 1.10 (fora do escopo: app nativo), RNF10, slide 9 (alerta no celular).
O painel é uma única aplicação React responsiva. No celular ela pode ser instalada na tela
inicial (PWA) para receber notificações push. Não existe app de loja.

## D02 — Cancelamento na pulseira é registrado, mas não gera alerta
**Origem:** ERS UC01 fluxo 3a ("nada é enviado ao servidor") × slides 4 e 8 ("José apertou o
botão SOS e cancelou em 4 segundos"; histórico com "Cancelado na pulseira em 4 s").
A pulseira não envia *alerta* quando o idoso cancela dentro da janela: ninguém é notificado.
Ela envia apenas um *registro de cancelamento* (evento `alert_cancelled`), que aparece no
histórico e no resumo do dia e alimenta a calibração do detector (UC03 4a). Assim o slide é
respeitado sem violar a regra de negócio RN02.

## D03 — Oxigenação exibida como estimativa
**Origem:** ERS (fora do escopo: SpO2 "com precisão clínica") × slides 4–7 (coluna
"Oxigenação"). O MAX30102 estima SpO2 junto com a frequência cardíaca; o valor é mostrado como
acompanhamento, sem limiares de alerta e sem linguagem clínica (RN09).

## D04 — "Tempo de resposta" e escalonamento
**Origem:** slides 5, 6 e 8. O tempo de resposta do histórico é o intervalo entre o registro do
alerta no servidor e a primeira vez que alguém que recebeu o alerta o abre (Ana abriu às
14:32:40, 20 s depois do envio às 14:32:20). A contagem parte do registro no servidor, e não do
relógio da pulseira, para que um alerta que ficou na fila sem rede não pareça respondido com
atraso. Já o escalonamento só é interrompido quando alguém
assume o atendimento ("Estou a caminho") ou encerra o alerta — no slide 5 a Ana já tinha aberto
o alerta e o aviso ao Pedro continuava agendado; no slide 6 o "Estou a caminho" evitou a
chamada do Pedro.

## D05 — Contatos de emergência = "Quem recebe os alertas"
**Origem:** RF16, RN05, slide 4. Cada idoso tem uma lista de contatos. Cada contato tem canais
(painel, celular via push, SMS), atraso (imediato ou "após N min sem resposta"), filtro de
gatilho (todos, só quedas, só SOS), horário opcional e situação (ativo/pausado). Contatos
ligados a um usuário do painel recebem painel e push; contatos sem conta recebem SMS. A tela
Visão geral agrupa os contatos de todas as pessoas acompanhadas (mesmo usuário ou mesmo
telefone = mesma linha). RN05: a pulseira só é ativada com pelo menos um contato ativo, e o
último contato ativo não pode ser removido enquanto a pulseira estiver ativa.

## D06 — Notificação no celular por Web Push + SMS
**Origem:** slide 9 ("notificação crítica, que toca mesmo no silencioso"), RF12, D01.
Notificações da web não conseguem furar o modo silencioso (isso exige o recurso nativo
"Critical Alerts" do iOS). O alerta usa Web Push com urgência alta, vibração, `requireInteraction`
e renotificação; o SMS é o canal complementar para quem não tem o painel. Provedor de SMS
configurável: `console` (desenvolvimento, apenas registra) ou `twilio`.

## D07 — Estratégia de energia
**Origem:** ERS (restrições: modo de baixo consumo), TAP (riscos: autonomia), PI 3.3, bateria
LiPo 501530 (~150–180 mAh) mostrada no vídeo do slide 2. Deep sleep desligaria a CPU e a
conexão Wi-Fi, impedindo a análise contínua do acelerômetro e o acompanhamento a cada 20 s
durante um alerta. Decisão: Wi-Fi conectado em *modem sleep*, CPU a 80 MHz, light sleep
automático quando o SDK permitir, ADXL345 em baixo consumo com FIFO, MAX30102 desligado entre
as janelas de medição. O deep sleep é usado apenas como proteção quando a bateria fica crítica.
Os intervalos (telemetria, medição) são configuráveis pelo servidor para calibrar a autonomia
(RNF05). O núcleo Arduino pré-compilado não traz o light sleep automático; por isso existe o
ambiente `esp32c3-lowpower` (Arduino + ESP-IDF com gerenciamento de energia), recomendado para o
relógio final — estimativas e medição em [`FIRMWARE.md`](./FIRMWARE.md).

## D08 — Botão de SOS: segurar 1 s para acionar, toque simples para cancelar
**Origem:** UC02, RF02–RF04, risco de acionamento acidental de um sensor capacitivo no pulso.
Acionar exige segurar o toque por 1 s (configurável; 0 desativa a exigência). Durante a janela
de 15 s, qualquer toque cancela. Isso reduz falsos alarmes sem dificultar o pedido de ajuda.
Com a tampa virada para o chão, o botão é ignorado (não aciona nem cancela): nessa posição, o que
encosta nele é o chão, e quem caía com o pulso no chão cancelava o próprio alerta.

## D09 — Padrões de vibração
| Situação | Padrão |
|----------|--------|
| Acionamento (queda ou SOS) — abre a janela de 15 s | 1 vibração longa (600 ms) |
| Lembrete durante a janela (aos 10 s e aos 5 s restantes) | 1 vibração curta (120 ms) |
| Cancelado pelo idoso | 2 vibrações curtas (UC01 3a) |
| Alerta registrado no servidor | 1 longa + 1 curta |
| Alerta não enviado (sem rede) — fica na fila | 3 curtas; repete a cada 10 min sem rede (RF08) |
| Sem conexão por mais de 2 min | 3 curtas; repete a cada 10 min |
| Atualização de firmware concluída | 2 longas |

## D10 — Atualização remota segura
**Origem:** RF09, RF10, RNF08, RNF09, RN06, UC04, PI 3.3 (sétima etapa).
Tabela de partições com duas áreas de aplicação (ota_0/ota_1). O binário é baixado por HTTPS,
o SHA-256 é conferido contra o valor registrado no servidor no upload e a imagem é validada
pelo ESP-IDF antes de trocar a partição de boot. Depois de reiniciar, a versão nova faz um
autoteste (sensores, Wi-Fi e servidor) e só então se confirma; se não confirmar, o bootloader
volta sozinho para a versão anterior. A atualização é recusada com bateria abaixo de 40% ou com
alerta pendente. Para o teste com imagem corrompida, o administrador pode marcar
"corromper o download (teste)" e o firmware possui um ambiente de build `esp32c3-falha-autoteste`
que gera uma versão que falha de propósito no autoteste.

## D11 — Autenticação da pulseira
Cada pulseira recebe um token gerado pelo administrador no cadastro (mostrado uma única vez,
armazenado no servidor apenas como hash). O token vai no cabeçalho `Authorization` de todas as
requisições, sempre por HTTPS em produção (RNF07).

## D12 — Hora dos eventos e latência
A pulseira sincroniza o relógio por SNTP. Cada evento traz os horários do dispositivo (detecção,
fim da janela) e o servidor registra o horário de recebimento e o horário em que o alerta foi
exibido pela primeira vez em um painel. Isso permite medir a latência exigida no RNF01 e o
critério "d" do PI.

## D13 — "Entregue" significa exibido no painel
**Origem:** RN03. Um alerta é considerado entregue quando um painel de quem o recebeu confirma
que o exibiu (o painel envia essa confirmação automaticamente ao renderizar o alerta). A
pulseira só remove o alerta da fila depois da confirmação de registro do servidor.

## D14 — Retenção e privacidade
**Origem:** RN07, RN08, RNF12, LGPD. Leituras de batimentos e oxigenação são apagadas
automaticamente após 90 dias. Cuidadores só acessam idosos vinculados; o administrador acessa
tudo e esse acesso a dados de saúde fica registrado em auditoria. O consentimento do idoso ou
responsável é registrado antes da ativação da pulseira. Há exportação dos dados de um idoso
(portabilidade) e exclusão definitiva (eliminação).

## D15 — Banco de dados
PostgreSQL em produção (PI/TAP). Para desenvolvimento, testes e demonstração sem Docker, o
backend também roda com PGlite (o próprio PostgreSQL compilado para WebAssembly, embutido no
processo). O mesmo esquema e as mesmas migrações servem aos dois.

## D16 — Localização "Em casa"
**Origem:** slides 5 e 9 ("Veio pelo Wi-Fi da casa. A pulseira não tem GPS."). A localização é
inferida pela rede Wi-Fi: se a pulseira está na rede cadastrada como a da casa do idoso, o
painel mostra "Em casa" e o endereço cadastrado. Em outra rede, mostra o nome da rede.

## D17 — Pulseira fora do pulso
**Origem:** slide 4 ("Helena tirou a pulseira por 30 minutos"), slide 7 ("No pulso"). O MAX30102
detecta contato com a pele pelo nível de infravermelho refletido. A remoção e o retorno geram
registros no resumo do dia; enquanto estiver fora do pulso, a pessoa aparece em roxo
(atenção com a pulseira).

## D18 — Modo de teste por pulseira
Para os testes de aceite do PI (30 quedas simuladas, 20 acionamentos do SOS, 8 h de uso
normal), cada pulseira tem um "modo de teste": os alertas aparecem apenas para os
administradores (no painel, no histórico e no CSV, marcados como "Teste") e não disparam SMS nem
push para os contatos. Os cuidadores não veem alertas de teste em lugar nenhum, para que a família
não seja alarmada durante as quedas simuladas. A pulseira se comporta exatamente como em uso real
(janela, envio, acompanhamento a cada 20 s), então as medidas de latência valem para o critério
"d". O histórico pode ser exportado em CSV com todos os tempos para a planilha de testes.

## D19 — Fuso horário
Todos os horários são exibidos no fuso `America/Sao_Paulo` (configurável). O servidor guarda
tudo em UTC.

## D20 — Limiares padrão
| Item | Valor | Origem |
|------|-------|--------|
| Janela de cancelamento | 15 s | RF03, RN01 |
| Limite de impacto | 2,5 g | slide 6 ("Limite de queda: 2,5 g") |
| Bateria baixa (aviso e cor roxa) | ≤ 20% | slide 4 (Helena 14–18%) |
| Bloqueio de OTA | < 40% | RNF09 |
| Pulseira sem sinal | 5 min sem telemetria | — |
| Leituras durante alerta | a cada 20 s | slides 5–7 |
| Leituras de rotina | média a cada 10 min | slide 7 |
| Retenção de leituras | 90 dias | RN07 |
| Histórico do painel | mês atual (inclui os 7 dias do RF13) | RF13, slide 8 |

## D21 — Histórico de batimentos por período
**Origem:** RF14 × slide 7 (apenas "últimas 24 horas"). A página da pessoa mantém o visual do
slide; o título do gráfico leva à página "Batimentos e oxigenação", com seleção de período
(24 horas, 7, 30 e 90 dias).

## D22 — Fidelidade visual
As telas dos slides foram feitas em 1440×900 com densidade 2× (celular: 390×844). O painel
reproduz essas medidas exatamente nessas resoluções e se adapta às demais. Os dados de
demonstração reproduzem as pessoas e os eventos fictícios dos slides.

## D23 — App Android para o alarme que toca no silencioso
**Origem:** slide 9 ("notificação crítica, que toca mesmo no silencioso"), D01, D06. Revisa D01:
além do painel instalável, existe um app Android (`apps/android`, ver [`ANDROID.md`](./ANDROID.md)).
O app mostra o próprio painel num WebView, com o mesmo login, e acrescenta o que a web não
consegue: quedas e SOS tocam no volume de alarme, em tela cheia por cima da tela de bloqueio, até
alguém tocar em "Estou a caminho". Ele ouve o mesmo tempo real do painel (`GET /api/stream`), então
o backend não mudou. No iPhone continua valendo a D06 (Web Push + SMS).

## D24 — LGPD com efeito real e SMS fora por enquanto
**Origem:** revisão LGPD de 12/11/2026 e pedido do Lucas no mesmo dia.
* **Consentimento:** batimentos, oxigenação e alertas só são gravados com a pulseira ativa, e ativar
  exige consentimento. Revogar (`DELETE /api/elders/:id/consent`) zera o registro, pausa a pulseira
  e fica na auditoria. O que já foi guardado continua até alguém pedir a exclusão (LGPD, art. 8 §5).
* **Prazos:** além dos 90 dias de leituras e dos 30 dias de telemetria, alertas encerrados, avisos
  terminados e a auditoria saem depois de 12 meses. A auditoria guarda só ids: excluir uma pessoa
  não deixa o nome dela nem o de quem consentiu.
* **Pulseira trocada de pessoa:** a rede Wi-Fi da casa, o "no pulso" e a telemetria da pessoa
  anterior são apagados.
* **Aviso público:** `/privacidade` abre sem login, com o que é guardado, para quê, quem recebe, por
  quanto tempo e os direitos. Fica ligado no consentimento e em Ajustes → Privacidade; o login
  continua só com o logo e o formulário.
* **SMS:** fora do painel por enquanto. O backend continua com o envio, e em produção o provedor
  `console` registra o aviso como "não enviado", com o número mascarado no log. Sem SMS, o
  iPhone fica só com o Web Push da D06. No painel, quem recebe precisa de uma conta, e o contato
  não tem mais telefone; um contato antigo só por SMS abre sem canal e pede um ao salvar. O
  cenário de demonstração não tem mais a Dra. Lúcia, que só recebia por SMS.

## D25 — Menos texto nas telas
**Origem:** pedido do Lucas (12/11/2026): tirar o que é óbvio ou redundante. Uma revisão de todas as
telas cortou:
* códigos de requisito à vista ("(RN08)", "(RN05)", "(RNF09)");
* frases que repetem o título, o selo ou a linha ao lado ("O e-mail é o seu login", "Ela não
  cancelou o alerta na pulseira" num alerta que só chega porque ela não cancelou, "Tudo certo depois
  da atualização");
* explicações técnicas sem ação para quem cuida ("Uma leitura a cada 20 s").

Ficam o SAMU 192 e o essencial da LGPD. As telas dos slides mudaram onde havia essas frases, então
os testes de pixel aceitam uma diferença maior nesses casos. A volta do sinal deixou de ser um
registro separado no "Hoje": o aviso de sem sinal encerrado já diz quanto tempo durou.

## D26 — Contatos da administração
**Origem:** pedido do Lucas (16/11/2026). Com uma conta de cuidador, ele editava o contato ligado à
conta de um administrador. Agora o cuidador vê esse contato na lista, marcado com um cadeado,
e só um administrador o altera ou remove. O cuidador também não liga um contato novo a uma conta de
administração. O contato continua visível porque a família precisa saber que a equipe também
recebe os alertas.

## D27 — Queda vale mesmo fora do pulso
**Origem:** pedido do Lucas (23/11/2026). Até a 1.1.12, uma queda com a pulseira "fora do pulso"
(sem pele sob o sensor óptico) era descartada, para a pulseira caindo da mesa não virar alarme, e
os testes com manequim exigiam `manequim on` no console. O contato é medido pela luz infravermelha
e erra nos dois sentidos (a pulseira de bruços na mesa reflete quase como o pulso). Perder uma
queda de verdade custa mais que um alarme falso, que a pessoa cancela nos 15 s. Desde a 1.1.13 a
queda vale sempre; o log marca as que vieram sem contato com a pele, e o modo manequim saiu.
