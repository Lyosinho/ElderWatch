# Caixa da pulseira (impressão 3D)

Caixa de 42 × 42 × 22 mm em quatro peças, desenhada em OpenSCAD. O `pulseira.scad` é a fonte de
tudo: as medidas ficam no Customizer e a lista `pecas()` descreve cada componente (tamanho, altura e
como ele encosta nas paredes).

| Peça | Arquivo | O que leva |
|---|---|---|
| Base | `stl/1-base.stl` | sensor MAX30102 virado para a pele, motor e transistor; nas paredes, a porta USB-C, a chave e as alças da pulseira |
| Deck A | `stl/2-deck-a.stl` | bateria, carregador TP4056 e chave |
| Deck B | `stl/3-deck-b.stl` | ESP32-C3, acelerômetro e capacitor |
| Tampa | `stl/4-tampa.stl` | botão de toque (TTP223) colado por baixo |

`stl/todas-as-pecas.stl` traz as quatro numa mesa só, já na posição de imprimir.
`stl/0-teste-sensor.stl` é uma peça pequena para conferir o encaixe do sensor antes de imprimir a base.

## Ferramentas

* `python renderizar.py [stl|imagens|visualizador]` gera os STL, as imagens de conferência
  (`renders/`, todas juntas em `renders/prancha.png`) e as peças do visualizador. Sem argumento, faz
  tudo.
* `python checar_encaixe.py [-D nome=valor ...]` confere se cada componente cabe, com a folga do
  arquivo: entre eles, nas paredes, nos decks, nos ressaltos e na aba da tampa.
* `abrir_visualizador.bat` abre a caixa em 3D no navegador (explodir, cortar, esconder peças), em
  http://127.0.0.1:8792/visualizador/.

Os dois scripts usam o OpenSCAD 2026.10.29 portátil em
`%LOCALAPPDATA%\Programs\OpenSCAD\OpenSCAD-2026.10.29-x86-64`. Se ele estiver em outra pasta, mude
`OPENSCAD` no começo de cada um.

## Montagem e o que a primeira impressão ensinou

* Ordem: o TP4056 entra inclinado uns 4° (USB-C no furo, depois desce a ponta de trás), antes do
  diodo e do divisor. A chave também entra antes deles. O motor precisa de uma inclinação para passar
  pelos ressaltos, e os decks levam um ponto de cola quente.
* A tampa fecha com dois parafusos M2 × 6 escareados, pelas paredes dos lados.
* Chave: o desenho é de uma SS12F46 mini (8,6 × 3,6 × 3,5 mm). A chave montada era maior, e o rasgo foi
  aberto com o ferro de solda. Para reimprimir, meça a chave e ajuste `chave` e `chave_alavanca`.
* Capacitor: o espaço no deck B é para um eletrolítico de até Ø 5 × 5,4 mm (`capacitor`). Um maior
  impede a tampa de fechar.
