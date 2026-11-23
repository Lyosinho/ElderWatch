# Telas do painel

As telas 1–6 abaixo existem nos slides e são reproduzidas *pixel perfect*. As demais foram
desenhadas na mesma linguagem (ver [`DESIGN.md`](./DESIGN.md)): barra lateral, título de página
de 31 px, subtítulo de 15,25 px em `--ew-text-2`, cards brancos de raio 20 px com padding
horizontal de 28 px e título de 19,75 px, divisórias de 1 px, botões secundários brancos com
borda, selos verde/roxo/laranja. Nenhuma cor nova. Textos em linguagem do dia a dia.

## Telas dos slides

| # | Tela | Rota | Referência | Estado |
|---|------|------|------------|--------|
| 1 | Visão geral (calma) | `/` | `01-visao-geral.png` (14:30) | sem alertas abertos |
| 2 | Visão geral com alerta | `/` | `02-alerta-chegando.png` (14:33:02) | alerta aberto, ninguém a caminho |
| 3 | Detalhe do alerta | `/alertas/:id` | `03-detalhe-alerta.png` (14:34:10) | "Estou a caminho" já informado |
| 4 | Página da pessoa | `/pessoas/:id` | `04-pagina-pessoa.png` (16:05) | alerta encerrado |
| 5 | Histórico de alertas | `/historico` | `05-historico.png` | setembro de 2026 |
| 6 | Socorro no celular | `/alertas/:id` em tela < 600 px | `06-celular.png` (direita, 14:32:40) | alerta aberto |

### Estados derivados que os slides não mostram
* **Visão geral com alerta, depois do "Estou a caminho"**: o herói continua; o terceiro botão vira
  um estado confirmado ("Você está a caminho", com ícone de check, sem ação); o texto passa a ser
  "Você avisou às 14:33:05 que está a caminho, então o Pedro não foi chamado." A linha do tempo
  horizontal mostra o evento "Você está a caminho" e não mostra mais o aviso futuro.
* **Mais de um alerta aberto**: herói do mais antigo sem atendimento; os demais aparecem logo
  abaixo como faixas laranja compactas ("José Carlos pediu ajuda · há 0:30 · Abrir").
* **Detalhe antes do "Estou a caminho"**: herói compacto com os três botões (Ligar, SAMU, Estou a
  caminho) e o texto do slide 5 adaptado ("Alerta aberto há 1 min 10 s. Se ninguém responder até
  14:33:20, avisamos o Pedro.").
* **Detalhe de alerta encerrado**: herói vira um card neutro (fundo branco, título "Maria
  Aparecida caiu às 14:32" / "José Carlos pediu ajuda às 19:47", texto "Encerrado por Ana Souza às
  14:51: recebeu ajuda." e a observação); a área "Encerrar o alerta" é substituída por "Como
  terminou" com o desfecho e a observação.
* **Alerta longo ou antigo**: o gráfico de batimentos termina 10 min depois da última leitura (a
  pulseira parou de medir), em vez de esticar até agora ou até o encerramento. As marcas do tempo
  passam a horas ou dias, no máximo 7 e sem encostar umas nas outras, e a meia-noite mostra a data
  ("24/11"). Se "Queda, 14:32:05" não couber à esquerda do marcador, vai para a direita.
* **Detalhe de cancelamento na pulseira**: card neutro "José apertou o botão SOS às 10:02 e
  cancelou em 4 segundos. Ninguém foi chamado."
* **Alerta de SOS**: título "José Carlos pediu ajuda"; métrica "Impacto" substituída por "Botão
  SOS" (horário do toque); textos "Ele apertou o botão às …".
* **Pessoa voltou a se mexer**: "Sem se mexer" vira "Mexeu-se às 14:48" e a linha do tempo ganha
  "A Maria voltou a se mexer". Se ela parar de novo, "Sem se mexer" volta a contar desde a nova
  parada ("Desde 14:49:10") e o "Agora" da linha do tempo diz "A Maria está sem se mexer desde 14:49".
* **Modo de teste**: selo roxo "Teste" ao lado do título do alerta e na linha do histórico.
* **Dia com muitos registros**: o card "Hoje" mostra os 8 mais recentes e, abaixo, "Ver os 17
  registros de hoje", que traz o dia inteiro. A volta do sinal não vira um registro à parte: o
  "ficou sem sinal por 12 minutos" já conta.
* **Mês com muitos alertas**: o "dia a dia" mostra o mês inteiro; a tabela do histórico mostra 50
  linhas e carrega mais sozinha ao chegar no fim, com o botão "Mostrar mais alertas".
* **Histórico no celular**: os filtros ficam numa linha só, que rola de lado (cada um abre o
  seletor do sistema), e os downloads ficam num botão "Exportar" ao lado.
* **Menos texto (D25)**: as telas dos slides ficaram sem as frases que repetiam o que a tela já
  mostra ("Ela não cancelou…", "tinha 15 s para cancelar", códigos como "(RN08)"). Os testes de
  pixel aceitam essa diferença.

## Login — `/entrar`

* No papel da marca (`docs/MARCA.md`): à esquerda, o título "Entrar" em serifa e um card branco
  (largura 400, raio 20, padding 28) com os campos E-mail e Senha (campo 48 px de altura, raio 12) e o botão
  primário escuro "Entrar" (48 px, largura total); embaixo, os links "Conheça o ElderWatch" e
  "Privacidade". À direita, a casa da marca num quadro de cantos de 28 px, com o logo em branco,
  sem caixa, no canto de cima à esquerda. Erro em `--ew-orange-text`.
* A senha tem o botão de mostrar/ocultar (olho), como todo campo de senha do painel.
* Celular e tablet em pé (< 900 px): a casa vira uma faixa de 168 px no alto, com o logo, e o formulário
  vem logo abaixo, para o teclado não empurrá-lo; card com padding 24/20 e raio 16.
* Depois de entrar volta para `next` ou `/`.

## Pulseiras — `/pulseiras`

* Título "Pulseiras". Subtítulo-resumo: "3 pulseiras ativas, todas na versão 1.0.3." /
  "A pulseira da Helena precisa carregar." (prioriza o que exige atenção).
* Ações (administrador), alinhadas à direita do título como o "Baixar relatório em PDF" do
  histórico: "Versões de firmware" (secundário, ícone `Cpu`) e "Cadastrar pulseira" (secundário,
  ícone `Plus`).
* Card com tabela no padrão "Agora": Pulseira (serial em 15 px/600 + apelido), Pessoa (avatar 40 +
  nome ou "Sem vínculo"), Bateria (barra 194×8 + %), Último sinal ("há 12 s"; roxo "Sem sinal há
  12 min"), Versão ("1.0.3"; "Atualizando para 1.0.4…" em secundário), Situação (selo: "Ativa"
  verde, "Teste" roxo, "Inativa"/"Sem vínculo" neutro). Linha inteira clicável.
* Cadastrar: modal com Serial (ex.: EW-0004) e Apelido → ao salvar mostra o token **uma única vez**
  com botão "Copiar" e o comando do console serial `token ewd.EW-0004.…`.
* Cuidador vê só as pulseiras das pessoas vinculadas, sem ações.
* Dentro do app Android (quando existe `window.ElderWatchAndroid`), qualquer pessoa vê, abaixo do
  título, o botão secundário de largura total "Trocar o Wi-Fi de uma pulseira" (ícone `Wifi`), que
  abre a tela nativa de troca de Wi-Fi (`docs/ANDROID.md`). No navegador ele não aparece.

## Detalhe da pulseira — `/pulseiras/:id`

* Título "Pulseira EW-0001" (ou apelido), subtítulo "Da Maria Aparecida · versão 1.0.3 · última
  comunicação há 12 s". Ações (administrador): "Atualizar firmware", "Modo de teste" (interruptor),
  menu com "Gerar novo token", "Desvincular", "Desativar".
* Linha 1 (3 cards iguais, como a página da pessoa):
  * **Agora**: selo "No pulso"/"Fora do pulso"; bateria (barra + % + estimativa "Dura até…" ou
    "Carregando"); Wi-Fi (rede, sinal); Última comunicação; Ligada desde (último boot + motivo).
  * **Bateria nas últimas 24 horas**: gráfico de linha 0–100% com faixa roxa até 20%.
  * **Detecções em 30 dias**: números grandes (alertas, quedas, SOS, cancelados na pulseira,
    alarmes falsos) e latência mediana / p95 até o servidor (RNF01: meta ≤ 10 s).
* **Atualização remota** (largura total): job atual como trilha de etapas (Oferecida → Baixando →
  Instalada → Confirmada; falhas em roxo — atenção com a pulseira, já que o laranja é reservado a quem
  pode precisar de ajuda — com o motivo em linguagem simples: "O arquivo chegou
  corrompido e foi descartado", "A versão nova não confirmou a inicialização e a pulseira voltou
  para a 1.0.3", "Adiada: bateria abaixo de 40%", "Adiada: há um alerta aberto"); formulário
  (administrador): versão publicada, "Corromper o download (teste)", "Enviar atualização" —
  desabilitado com explicação quando há alerta aberto (RN06) ou bateria < 40% (RNF09); histórico
  em tabela (Quando, De → Para, Resultado, Detalhe).
* **Calibração da detecção** (administrador): limiares editáveis (impacto em g, queda livre em g e
  ms, janela do impacto, imobilidade, limiar sem queda livre, segurar SOS em ms, intervalos de
  telemetria e medição) com "Salvar" (versão de configuração aumenta e a pulseira recebe na próxima
  telemetria) e a tabela das últimas detecções (Quando, Impacto, Queda livre, Orientação, Como
  terminou, Teste).
* **Vínculo e acesso** (administrador): pessoa vinculada (seletor), ativar/desativar com as
  mensagens das regras RN04/RN05 e do consentimento, token (dica dos últimos caracteres + gerar
  novo).

## Versões de firmware — `/pulseiras/firmware` (administrador)

* Título "Versões de firmware", subtítulo "Publique uma versão para que as pulseiras se atualizem
  pela rede, sem cabo."
* Card "Enviar nova versão": área de soltar arquivo `.bin` (borda tracejada `--ew-border`, raio 12),
  Versão (preenchida a partir do nome do arquivo quando possível), Notas, "Enviar". Erros de
  validação em português ("Este arquivo não é um firmware de ESP32-C3", "A versão gravada no
  arquivo é 1.0.4, mas você informou 1.0.5", "O arquivo passa do tamanho da partição").
* Card com a tabela: Versão, Situação (Rascunho neutro / Publicada verde / Retirada neutro),
  Tamanho, SHA-256 (8 primeiros caracteres, copiar), Enviada (quem/quando), Resultado ("3
  atualizadas · 1 revertida · 0 em andamento"), ações (Publicar, Retirar, Excluir rascunho) com
  confirmação.

## Ajustes — `/ajustes`

Coluna de seções à esquerda (desktop) ou lista no celular; cada seção é um card.
* **Seu perfil**: nome, e-mail (somente leitura), telefone; "Salvar". **Senha**: atual, nova,
  confirmar.
* **Notificações neste aparelho**: situação (Ativadas / Desativadas / Bloqueadas no navegador /
  Este navegador não recebe notificações), "Ativar notificações", "Enviar notificação de teste",
  dica para iPhone ("Adicione o ElderWatch à Tela de Início para receber alertas"), alarme sonoro
  do painel (ligado/desligado, "Testar alarme").
* **Pessoas acompanhadas**: lista (avatar, nome, idade, endereço curto, selo de consentimento) com
  "Editar" → modal com os dados de cuidado (telefone, situação, endereço, bairro, cidade, como
  entrar e versão curta, Wi-Fi da casa, faixa normal de batimentos, oxigenação mínima) e o
  consentimento ("Registrado por Ana Souza em 17/08/2026" com "Revogar", que pede confirmação e
  pausa a pulseira, ou "Registrar consentimento").
  Administrador: "Adicionar pessoa", exportar dados (JSON) e excluir (confirmação digitando o
  nome; avisa que apaga leituras e histórico).
* **Contatos de emergência**: por pessoa, lista com a descrição ("Celular, só quedas"); quem recebe
  precisa de uma conta de acesso, porque o SMS está fora do painel por enquanto (D24),
  adicionar/editar/remover, mensagens RN05.
* **Usuários** (administrador): tabela (Nome, E-mail, Papel, Pessoas, Último acesso, Situação) e
  modal de criação/edição.
* **Privacidade**: o que é coletado e para quê, retenção (90 dias das leituras, 12 meses dos
  alertas encerrados), quem acessa, direitos do titular (exportação, exclusão, revogação), o link
  para o aviso público e o aviso de que o ElderWatch não faz diagnóstico.

## Apresentação (`/conheca`)

Quem abre o endereço do site (`/`) sem sessão cai aqui; "Entrar", no topo, leva ao login. Com sessão,
`/` é o Início. No app Android, sem sessão, `/` vai direto ao login.

Página pública, no estilo de `docs/MARCA.md`, nesta ordem:

* **Topo:** a ilustração da casa ocupa o quadro (cantos de 28 px) e o título em serifa fica no céu,
  com "Entrar no painel" e "Como funciona". O cartão "Maria Aparecida pode ter caído" aparece no
  canto de baixo, já na primeira tela.
* **Uma queda, minuto a minuto** (`#como-funciona`): quatro momentos com horário (14:32:00 a pulseira
  detecta a queda, com o anel de 15 s; 14:32:15 o celular toca; 14:32:40 alguém responde; 14:41 fica
  no histórico), cada um com a tela de verdade.
* **A pulseira** (`#pulseira`): o render do modelo 3D e as peças (botão SOS, sensor de movimento,
  batimentos e oxigenação, motor de vibração, bateria com USB-C e Wi-Fi).
* **Um painel para a família toda:** o app no celular e quatro recursos.
* **Faixa da noite:** a casa à noite, o mascote, "Cuidar de perto, mesmo de longe." e o botão.
* **Rodapé:** ElderWatch, Projeto Integrador V e UNIPAM; links de privacidade e entrada.

## Aviso de privacidade (`/privacidade`)

Página pública, sem login e sem o menu do painel: logo, "Privacidade no ElderWatch", data de
atualização e as seções O que guardamos e para quê, Por que podemos usar esses dados, Quem recebe
os dados, Por quanto tempo, Seus direitos, Segurança e cookies, e Não é diagnóstico.
* **Sobre**: versão do painel, versão de firmware mais recente, equipe (Alex Barros, Lucas Pereira
  Silva, Rafael Mariano de Paula Dias — Projeto Integrador V, UNIPAM; orientação do Prof. Ms. Eder
  Manoel de Santana).

## Batimentos e oxigenação — `/pessoas/:id/batimentos` (RF14)

* Título "Batimentos e oxigenação", subtítulo "Maria Aparecida · uma média a cada 10 minutos" e
  link "Voltar para a Maria".
* Seletor de período (botões segmentados no estilo dos filtros do histórico): 24 horas, 7 dias,
  30 dias, 90 dias.
* Linha de números (cards): batimentos média/mín./máx., oxigenação média/mín., quantidade de
  leituras.
* Gráficos de linha (batimentos com "Faixa normal dela"; oxigenação com "Normal"), marcadores de
  quedas do período.
* Rodapé: "As leituras ficam guardadas por 90 dias. Valores de acompanhamento, não são
  diagnóstico."

## Celular (todas as telas)

* Barra de cima clara, da cor da página e sem divisor (60 px): logo, a pílula laranja do alerta
  aberto e o avatar de quem entrou (bolinha verde = conectado ao tempo real; leva a Ajustes). Ela
  some ao rolar para baixo e volta ao rolar para cima.
* Abas flutuantes no rodapé (pílula grafite de 64 px, 16 px das bordas): Início, Histórico,
  Pulseiras e Ajustes. Só a aba ativa mostra o nome; as outras têm o nome para leitores de tela.
  Ficam por baixo da tela de socorro. Ao trocar de aba, a pílula branca desliza até a nova (220 ms;
  parada com "menos movimento").
* **Início:** no lugar do título, um cartão-postal com a casa da marca na luz da hora (manhã das
  5 h ao meio-dia, tarde até as 18 h, noite no resto), a saudação em serifa, a data e a hora. Em
  tela larga (tablet, celular deitado), o cartão ocupa a largura toda e para em 240 px de altura. O
  resumo ("Ninguém precisa de ajuda agora…") fica logo abaixo.
* Conteúdo com margem de 16 px; cards empilhados; tabelas viram listas de cards.
* Com alerta aberto, `/` e `/alertas/:id` mostram a tela de socorro do slide 9; "Abrir o painel
  completo" leva a `/alertas/:id?completo=1`.
