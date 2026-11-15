// ElderWatch: caixa da pulseira para imprimir em 3D (OpenSCAD 2026.10)
//
// Coordenadas: X atravessa o pulso (a pulseira passa pelas alças nos lados ±X), Y vai ao longo do
// antebraço (−Y para o lado da mão), Z sobe a partir da pele. Z = 0 é a face de cima do fundo.
//
// Quatro peças impressas, montadas de baixo para cima:
//   base    fundo com o sensor encaixado olhando para a pele, o motor e o transistor; paredes com a
//           porta USB-C do carregador, a chave liga/desliga e as alças da pulseira
//   deck A  prateleira da bateria, do carregador TP4056 e da chave
//   deck B  prateleira da ESP32-C3, do acelerômetro e do capacitor
//   tampa   com o botão de toque (TTP223) colado por baixo e um anel em baixo-relevo para achar o botão
// Os fios sobem entre os andares por um poço no canto (−X, +Y), aberto nos dois decks.
//
// As medidas das peças são de módulos típicos e variam de 1 a 2 mm entre vendedores: confira as
// marcadas "confira" com régua ou paquímetro. Teste o encaixe do sensor antes com mostrar = "teste_sensor".

/* [Mostrar] */
// O que desenhar
mostrar = "explodida"; // [montagem, explodida, base, deck_a, deck_b, tampa, impressao, teste_sensor, mapa_1, mapa_2, mapa_3, mapa_4, checar]
// Corta ao meio para ver dentro (montagem e explodida)
cortar = false;
// Metade que fica no corte: 1 = lado +Y (cotovelo), -1 = lado -Y (mão)
lado_corte = 1; // [-1, 1]
// Mostra os componentes (só para ver; não vão para o arquivo de impressão)
mostrar_pecas = true;
// Peça sozinha (base, deck_a, deck_b, tampa, teste_sensor) já deitada na posição de imprimir
para_imprimir = false;

/* [Caixa] */
// Tamanho por fora, sem as alças: largura (X, atravessa o pulso) e comprimento (Y)
caixa = [42, 42];
// Espessura das paredes
parede = 1.8;
// Espessura do fundo (lado da pele)
fundo = 1.6;
// Espessura da tampa
tampa_esp = 2.0;
// Altura livre de dentro, do fundo até a tampa
altura_interna = 18.4;
// Raio dos cantos por fora
raio_canto = 5;
// Folga em volta de cada componente
folga = 0.3;
// Folga entre a aba da tampa e as paredes
folga_tampa = 0.3;
// Chanfro da borda que encosta na pele
chanfro_pele = 0.8;
// Chanfro da borda de cima da tampa
chanfro_tampa = 0.8;

/* [Sensor de batimentos MAX30102 (confira)] */
// Placa do módulo: largura, comprimento, espessura
max_placa = [20.3, 15.2, 1.6];
// Chip do sensor (a parte retangular que emite a luz): largura, comprimento, altura
max_chip = [5.6, 3.3, 1.55];
// Onde fica o centro do chip em relação ao centro da placa (X, Y)
max_chip_desloc = [0, 0];
// Altura das peças do lado de trás da placa (reguladores e soldas)
max_tras = 1.4;
// Quanto o chip passa da face do fundo, para encostar firme na pele
sensor_saliente = 0.3;
// Janela para a pele, centrada no chip: largura (X) e comprimento (Y). O chip e os capacitores ao lado dele passam por ela
janela = [12, 8];
// Recortes extras, se algum componente alto ficar fora da janela: [X, Y, largura, comprimento] a partir do centro do chip
recortes_smd = [];
// Rebaixo por dentro, embaixo do resto da placa, para as pecinhas SMD baixas e as soldas dos pinos (0 = sem)
alivio_smd = 0.8;
// Borda da placa que fica apoiada no fundo (fora do rebaixo); no lado dos pinos (+Y) o rebaixo vai até a borda
max_aba = 1.2;

/* [Outras peças (confira)] */
// Motor de vibração 1027: diâmetro, altura
motor = [10, 2.7];
// Quanto o motor afunda no fundo (mais perto da pele, vibra mais)
motor_fundo = 1.0;
// Rasgo na borda do bolso do motor para o nó de cola onde saem os fios: largura, quanto passa da borda
motor_rasgo = [3.8, 2.0];
// Área do transistor 2N2222A deitado + resistor 1k + diodo 1N4148: largura, comprimento, altura
driver = [13, 8, 3.8];
// Bateria 501530: largura, comprimento (com a plaquinha de proteção chega a 32), espessura
bateria = [15.5, 32, 5.2];
// Placa do carregador TP4056 USB-C: largura, comprimento sem o conector, espessura
tp4056 = [17.6, 28.15, 1.1];
// Conector USB-C do carregador: largura, altura, quanto sai da borda da placa
usbc = [8.94, 3.26, 0.81];
// Altura das peças em cima do TP4056, com o resistor R3 de perninha
tp4056_pecas = 2.6;
// Chave SS12F46: corpo (comprimento, profundidade, altura)
chave = [8.6, 3.6, 3.5];
// Alavanca da chave: largura, curso, quanto sai do corpo
chave_alavanca = [1.5, 2.0, 2.5];
// ESP32-C3 SuperMini: comprimento com o USB-C, largura, altura com o conector
esp = [24.02, 18, 4.12];
// GY-291 (ADXL345): largura, comprimento, altura
gy291 = [20, 15, 2.3];
// Capacitor eletrolítico de pé: diâmetro, altura (o 100 µF 50 V comum, 6,3 × 11, não cabe)
capacitor = [5, 5.4];
// TTP223: largura, comprimento, altura com o chip por baixo
ttp223 = [15, 11, 2.2];

/* [Posições] */
// Centro do chip do sensor: o meio do pulso
sensor = [0, 0];
motor_pos = [-13, -13.5];
driver_pos = [2.5, -13.6];
// Centro X do carregador (o USB-C fica na parede −Y; mais para fora, a placa bate no canto arredondado)
tp4056_x = -7.2;
bateria_pos = [9.75, -0.5];
// Centro X da chave (na parede +Y)
chave_x = -10;
// ESP32 deitada de lado, com o USB-C para +X
esp_pos = [0, -9.6];
gy291_pos = [0, 7.6];
capacitor_pos = [15, -5.5];
ttp223_pos = [0, 0];
// Y dos dois parafusos M2 laterais, que entram pelas paredes ±X (acima das alças) nas abas da tampa
parafusos_y = 6;
// Furos dos decks para os fios: [x0, y0, x1, y1]. O do deck A fica no vão entre a cantoneira do carregador,
// a da chave e a zona do diodo
poco_a = [-17.6, 10.5, -12.5, 14.0];
poco_b = [-17, 2, -11.6, 12.5];

/* [Encaixes e fixação] */
// Espessura dos decks
deck = 0.8;
// Altura de baixo do deck A (acima do sensor, do motor e do transistor)
z_deck_a = 4.2;
// Largura dos ressaltos onde os decks apoiam
ressalto_l = 1.0;
// Altura e espessura das cercas que seguram cada peça nos decks
cerca_alt = 1.2;
cerca_esp = 0.8;
// Distância mínima entre uma cerca e o furo dos fios
margem_furo = 0.4;
// Sobra de cerca mais fina que isto, depois de aparada, é removida (não imprime)
cerca_min = 0.6;
// Material mínimo entre o furo dos fios e a borda do deck
borda_furo = 1.2;
// Travas do deck A: dentes que vão até perto das paredes ±Y e seguram o deck nessa direção, passando por vãos no
// ressalto do deck B. X do centro na parede −Y e na parede +Y, e a largura
travas_a = [8.5, 0.5];
trava_l = 5;
// Abas da tampa que recebem os parafusos laterais: comprimento (Y), quanto entram (X), altura
aba_parafuso = [6, 4, 5];
// Furo-piloto para parafuso M2 auto-atarraxante na aba (M2 × 6)
furo_piloto = 1.7;
// Furo da parede e cabeça do parafuso escareado M2
furo_passante = 2.3;
cabeca_d = 3.8;
// Aba da tampa que entra nas paredes: altura e espessura
aba_alt = 2.0;
aba_esp = 1.0;
// Rebaixo por baixo da tampa onde o TTP223 encaixa (deixa a tampa mais fina sobre o botão)
ttp_bolso = 0.4;
// Anel em baixo-relevo em cima do botão: diâmetro de fora, de dentro, profundidade
anel = [14, 10, 0.4];
// Rebaixos por fora para o plugue USB-C entrar até o fim e para alcançar a alavanca da chave
rebaixo_plugue = 1.0;
rebaixo_chave = 0.8;

/* [Alças da pulseira] */
// Vão por onde a pulseira passa (espessura da pulseira + folga)
alca_vao = 3.2;
// Espessura da barra
alca_barra = 2.4;
// Comprimento da alça (Y); o vão útil é isso menos os dois braços
alca_y = 26;
alca_braco = 2.5;
// Altura da alça a partir da pele
alca_alt = 4.0;

/* [Hidden] */
$fn = 48;
COR_BASE = "#4A5559";
COR_DECK = "#9AA5AB";
COR_TAMPA = "#6B777C";
PECAS_IMPRESSAS = ["base", "deck_a", "deck_b", "tampa", "teste_sensor"];
ix = caixa[0] / 2 - parede;
iy = caixa[1] / 2 - parede;
raio_interno = max(raio_canto - parede, 0.5);
// O chip fica sensor_saliente para fora da face do fundo; a placa apoia logo acima dele
z_placa_max = -fundo - sensor_saliente + max_chip[2];
max_centro = sensor - max_chip_desloc;
z_a = z_deck_a + deck;
z_deck_b = z_a + bateria[2] + 0.4;
z_b = z_deck_b + deck;
tp4056_centro = [tp4056_x, -iy + tp4056[1] / 2];
ttp_z0 = altura_interna + ttp_bolso - ttp223[2];
z_parafuso = altura_interna - aba_parafuso[2] / 2;

// ---------------------------------------------------------------- componentes
// [grupo, nome, cor, tipo ("caixa" ou "cil"), centro [x, y], tamanho [x, y, z] ou [diâmetro, altura],
//  z de baixo, relação com as paredes: "livre" (precisa de folga), "encosta" (encosta de propósito)
//  ou "entra" (entra no fundo ou na parede, como o USB-C e o sensor)]
function pecas() = [
  ["sensor", "placa do MAX30102", "#2E7D4F", "caixa", max_centro, max_placa, z_placa_max, "entra"],
  ["sensor", "chip do sensor", "#151515", "caixa", sensor, max_chip, z_placa_max - max_chip[2], "entra"],
  ["sensor", "peças de trás e soldas", "#3E9E68", "caixa", max_centro,
   [max_placa[0] - 3, max_placa[1] - 3, max_tras], z_placa_max + max_placa[2], "livre"],
  ["sensor", "fios do sensor", "#D9A441", "caixa", [max_centro[0], max_centro[1] + max_placa[1] / 2 + 1.6],
   [max_placa[0] - 3, 4, 2.4], z_placa_max + max_placa[2], "livre"],
  ["motor", "motor de vibração", "#B8A06A", "cil", motor_pos, motor, -motor_fundo, "entra"],
  ["driver", "transistor, resistor e diodo do motor", "#5A5A5A", "caixa", driver_pos, driver, 0, "livre"],
  ["bateria", "bateria 501530", "#B9BEC3", "caixa", bateria_pos, bateria, z_a, "livre"],
  ["bateria", "fios da bateria", "#C0392B", "caixa", [bateria_pos[0], bateria_pos[1] + bateria[1] / 2 + 1.5],
   [8, 3, 2.5], z_a, "livre"],
  ["carregador", "placa TP4056", "#1F3A93", "caixa", tp4056_centro, tp4056, z_a, "encosta"],
  ["carregador", "USB-C do carregador", "#C9CDD1", "caixa", [tp4056_x, -iy - usbc[2] + 3.65],
   [usbc[0], 7.3, usbc[1]], z_a + tp4056[2], "entra"],
  ["carregador", "peças e resistor R3", "#28479F", "caixa", [tp4056_x, tp4056_centro[1] + 4],
   [tp4056[0] - 3, 14, tp4056_pecas], z_a + tp4056[2], "livre"],
  ["carregador", "fios do carregador", "#E67E22", "caixa", [tp4056_x, -iy + tp4056[1] - 1.5],
   [tp4056[0] - 3, 3, 3], z_a + tp4056[2], "livre"],
  ["chave", "chave liga/desliga", "#222222", "caixa", [chave_x, iy - chave[1] / 2], chave, z_a, "encosta"],
  ["chave", "alavanca da chave", "#EEEEEE", "caixa", [chave_x, iy + chave_alavanca[2] / 2],
   [chave_alavanca[0], chave_alavanca[2], chave_alavanca[0]], z_a + (chave[2] - chave_alavanca[0]) / 2, "entra"],
  ["energia", "diodo 1N5819 e divisor 2×100k", "#7D3C98", "caixa", [-7.5, 12.4], [9, 4.6, 3.5], z_a, "livre"],
  ["esp", "ESP32-C3 SuperMini", "#2B2B2B", "caixa", esp_pos, esp, z_b, "livre"],
  ["acelerometro", "GY-291 (ADXL345)", "#6C3483", "caixa", gy291_pos, gy291, z_b, "livre"],
  ["acelerometro", "fios do acelerômetro", "#D9A441", "caixa", [gy291_pos[0], gy291_pos[1] + gy291[1] / 2 - 1.2],
   [gy291[0] - 2, 2.4, 3.2], z_b + 1.3, "livre"],
  ["capacitor", "capacitor 100 µF", "#1C2833", "cil", capacitor_pos, capacitor, z_b, "livre"],
  ["capacitor", "cerâmico 103", "#E2B33C", "caixa", [capacitor_pos[0], capacitor_pos[1] + 5.2], [4, 2.5, 4], z_b, "livre"],
  ["toque", "TTP223 (botão de toque)", "#B03A2E", "caixa", ttp223_pos, ttp223, ttp_z0, "livre"],
];

module forma(p) translate([p[4][0], p[4][1], p[6]])
  if (p[3] == "cil") cylinder(d = p[5][0], h = p[5][1]);
  else translate([-p[5][0] / 2, -p[5][1] / 2, 0]) cube(p[5]);

function no_grupo(p, grupos) = [for (g = grupos) if (g == p[0]) 1] != [];

// a cor vem depois do corte, para a face cortada ficar com a cor da peça
module componentes_de(grupos, subir = 0, corte = false)
  for (p = pecas()) if (no_grupo(p, grupos)) color(p[2]) meia(corte) translate([0, 0, subir]) forma(p);

// ---------------------------------------------------------------- formas básicas
module ret_arred(tam, r) {
  r2 = min(r, tam[0] / 2 - 0.01, tam[1] / 2 - 0.01);
  if (r2 <= 0) square(tam, center = true);
  else offset(r = r2) square([tam[0] - 2 * r2, tam[1] - 2 * r2], center = true);
}
module contorno_externo(recuo = 0) ret_arred([caixa[0] - 2 * recuo, caixa[1] - 2 * recuo], max(raio_canto - recuo, 0.5));
module contorno_interno(recuo = 0) ret_arred([2 * ix - 2 * recuo, 2 * iy - 2 * recuo], max(raio_interno - recuo, 0.5));
module furo_ret(r) translate([(r[0] + r[2]) / 2, (r[1] + r[3]) / 2]) ret_arred([r[2] - r[0], r[3] - r[1]], 1);

// ---------------------------------------------------------------- base
module base() {
  difference() {
    union() {
      hull() {
        translate([0, 0, -fundo]) linear_extrude(0.01) contorno_externo(chanfro_pele);
        translate([0, 0, -fundo + chanfro_pele]) linear_extrude(fundo + altura_interna - chanfro_pele) contorno_externo();
      }
      alcas();
    }
    linear_extrude(altura_interna + 1) contorno_interno();
    encaixe_sensor();
    translate([motor_pos[0], motor_pos[1], -motor_fundo]) cylinder(d = motor[0] + 2 * folga, h = motor_fundo + 1);
    translate([motor_pos[0] + motor[0] / 2 + folga - 0.5, motor_pos[1] - motor_rasgo[0] / 2, -motor_fundo])
      cube([motor_rasgo[1] + 0.5, motor_rasgo[0], motor_fundo + 1]);
    porta_usb();
    fenda_chave();
    furos_parafusos();
  }
  ressalto(z_deck_a);
  // o do deck B só nas paredes ±Y: o deck A, mais curto em Y, desce entre eles e as travas dele passam pelos vãos
  difference() {
    ressalto(z_deck_b, iy - ressalto_l);
    translate([0, 0, z_deck_b - ressalto_l - 1]) linear_extrude(ressalto_l + 2) offset(delta = folga) travas_a();
  }
  cerca_driver();
}

module encaixe_sensor() {
  assert(fundo + z_placa_max - alivio_smd >= 0.4, "o rebaixo do sensor deixa o fundo fino demais (menos de 0,4 mm)");
  // rebaixo onde a placa assenta, na altura que deixa o chip sensor_saliente para fora
  translate([max_centro[0], max_centro[1], z_placa_max])
    linear_extrude(fundo + 1) ret_arred([max_placa[0] + 2 * folga, max_placa[1] + 2 * folga], 0.6);
  // alívio por dentro para as pecinhas e as soldas, sem furar até a pele; a placa apoia na borda em volta
  y0 = max_centro[1] - max_placa[1] / 2 + max_aba;
  y1 = max_centro[1] + max_placa[1] / 2 + folga;
  translate([max_centro[0], (y0 + y1) / 2, z_placa_max - alivio_smd])
    linear_extrude(alivio_smd + 0.01) ret_arred([max_placa[0] - 2 * max_aba, y1 - y0], 0.6);
  janela_sensor();
}

module janela_sensor() {
  // chanfro de 0,5 na borda do lado da pele, para a janela não marcar a pele
  hull() {
    translate([0, 0, -fundo - 0.01]) linear_extrude(0.01) offset(r = 0.5) forma_janela();
    translate([0, 0, -fundo + 0.5]) linear_extrude(fundo) forma_janela();
  }
}

module forma_janela() {
  translate(sensor) ret_arred(janela, 1.2);
  for (r = recortes_smd) translate([sensor[0] + r[0], sensor[1] + r[1]]) ret_arred([r[2], r[3]], 0.3);
}

module porta_usb() {
  cz = z_a + tp4056[2] + usbc[1] / 2;
  translate([tp4056_x, -iy - parede / 2, cz]) rotate([90, 0, 0])
    linear_extrude(parede + 2, center = true) ret_arred([usbc[0] + 0.6, usbc[1] + 0.6], (usbc[1] + 0.6) / 2);
  // o plugue tem uma capa maior que o metal (até 12,35 × 6,5 pela norma USB-C): o rebaixo deixa ele entrar até o fim
  translate([tp4056_x, -caixa[1] / 2 - 0.01, cz]) rotate([-90, 0, 0])
    linear_extrude(rebaixo_plugue + 0.01) ret_arred([13.5, 8.0], 2.0);
}

module fenda_chave() {
  cz = z_a + chave[2] / 2;
  vao = [chave_alavanca[0] + chave_alavanca[1] + 0.6, chave_alavanca[0] + 0.6];
  translate([chave_x, iy + parede / 2, cz]) rotate([90, 0, 0]) linear_extrude(parede + 2, center = true) ret_arred(vao, 0.5);
  translate([chave_x, caixa[1] / 2 + 0.01, cz]) rotate([90, 0, 0])
    linear_extrude(rebaixo_chave + 0.01) ret_arred([vao[0] + 3, vao[1] + 3], 1.2);
}

// perfil de 45° nas paredes retas (uns 53° nos cantos), sem suporte na impressão: largura zero embaixo, ressalto_l em cima.
// Só fica onde |y| >= y_min (0 = a volta toda).
module ressalto(z_topo, y_min = 0) intersection() {
  difference() {
    translate([0, 0, z_topo - ressalto_l]) linear_extrude(ressalto_l) contorno_interno();
    translate([0, 0, z_topo - ressalto_l - 0.01])
      linear_extrude(ressalto_l + 0.02, scale = [(2 * ix - 2 * ressalto_l) / (2 * ix), (2 * iy - 2 * ressalto_l) / (2 * iy)])
        contorno_interno();
  }
  for (m = [0, 1]) mirror([0, m, 0]) translate([-caixa[0] / 2, y_min, z_topo - ressalto_l - 1]) cube([caixa[0], caixa[1], ressalto_l + 2]);
}

// parafusos laterais: atravessam as paredes ±X acima das alças e prendem nas abas da tampa
module furos_parafusos() for (m = [0, 1]) mirror([m, 0, 0]) {
  translate([ix - 1, parafusos_y, z_parafuso]) rotate([0, 90, 0]) cylinder(d = furo_passante, h = parede + 2);
  escareado = (cabeca_d - furo_passante) / 2;
  translate([caixa[0] / 2 - escareado, parafusos_y, z_parafuso]) rotate([0, 90, 0])
    cylinder(d1 = furo_passante, d2 = cabeca_d + 0.02, h = escareado + 0.01);
}

// a face de fora fica 0,01 para dentro da aba da tampa: faces coincidentes deixam a malha com defeito
module abas_parafuso() for (m = [0, 1]) mirror([m, 0, 0])
  translate([ix - folga_tampa - aba_parafuso[1], parafusos_y - aba_parafuso[0] / 2, altura_interna - aba_parafuso[2]])
    cube([aba_parafuso[1] - 0.01, aba_parafuso[0], aba_parafuso[2] + 0.01]);

// furo-piloto: atravessa a aba do parafuso e a aba da tampa, que passa por cima dele junto da parede
module furos_piloto() for (m = [0, 1]) mirror([m, 0, 0])
  translate([ix - folga_tampa - aba_parafuso[1] - 0.5, parafusos_y, z_parafuso]) rotate([0, 90, 0])
    cylinder(d = furo_piloto, h = aba_parafuso[1] + 1);

module cerca_driver() {
  externo = [driver[0] + 2 * folga + 2 * cerca_esp, driver[1] + 2 * folga + 2 * cerca_esp];
  translate([driver_pos[0], driver_pos[1], 0]) linear_extrude(2.0) difference() {
    ret_arred(externo, 1);
    ret_arred([driver[0] + 2 * folga, driver[1] + 2 * folga], 0.5);
    // saída dos fios para o lado −X (rumo ao poço) e entrada dos fios do motor
    translate([-externo[0] / 2, 0]) square([3, 3.5], center = true);
  }
}

module alcas() for (s = [-1, 1])
  translate([s * (caixa[0] / 2 - 0.5), 0, -fundo]) linear_extrude(alca_alt) difference() {
    translate([s * (alca_vao + alca_barra) / 2, 0]) ret_arred([alca_vao + alca_barra + 1, alca_y], 1.5);
    translate([s * (alca_vao / 2 + 0.5), 0]) ret_arred([alca_vao, alca_y - 2 * alca_braco], 0.8);
  }

// ---------------------------------------------------------------- decks
// contorno de um deck: a cavidade menos a folga, e curto_y mais curto em cada ponta de Y
module contorno_deck(curto_y = 0) ret_arred([2 * (ix - folga), 2 * (iy - folga - curto_y)], max(raio_interno - folga, 0.5));

module placa_deck(z0, poco, curto_y = 0) {
  sobra = min(poco[0] + ix, ix - poco[2], poco[1] + iy - curto_y, iy - curto_y - poco[3]) - folga;
  assert(sobra >= borda_furo, str("o furo dos fios fica a ", sobra, " mm da borda do deck (mínimo ", borda_furo, ")"));
  difference() {
    translate([0, 0, z0]) linear_extrude(deck) union() {
      contorno_deck(curto_y);
      children();
    }
    translate([0, 0, z0 - 1]) linear_extrude(deck + 2) furo_ret(poco);
  }
}

// as duas travas do deck A, em planta: vão da borda dele até folga das paredes ±Y
module travas_a() for (t = [[travas_a[0], -1], [travas_a[1], 1]])
  translate([t[0], t[1] * (iy - folga - (ressalto_l + 0.5) / 2)]) square([trava_l, ressalto_l + 0.5], center = true);

module ret_entre(a, b) translate([min(a[0], b[0]), min(a[1], b[1])]) square([abs(b[0] - a[0]), abs(b[1] - a[1])]);

// quatro cantoneiras em L em volta de uma peça; perna = comprimento das pernas ao longo de X e de Y
module cantoneiras(centro, tam, perna = [3, 3]) translate(centro) {
  mx = tam[0] / 2 + folga;
  my = tam[1] / 2 + folga;
  for (sx = [-1, 1], sy = [-1, 1]) {
    ret_entre([sx * (mx + cerca_esp), sy * my], [sx * (mx - perna[0]), sy * (my + cerca_esp)]);
    ret_entre([sx * mx, sy * (my + cerca_esp)], [sx * (mx + cerca_esp), sy * (my - perna[1])]);
  }
}

module anel_capacitor() translate(capacitor_pos) difference() {
  circle(d = capacitor[0] + 2 * folga + 2 * cerca_esp);
  circle(d = capacitor[0] + 2 * folga);
}

function altura_peca(p) = p[3] == "cil" ? p[5][1] : p[5][2];

// pegada, com a folga, de toda peça que ocupa a faixa de altura z0 .. z0 + altura
module pecas_na_faixa(z0, altura) for (p = pecas())
  if (p[6] < z0 + altura && p[6] + altura_peca(p) > z0) offset(delta = folga) projection() forma(p);

// As cercas são aparadas onde ficariam sobre o furo dos fios ou no lugar de outra peça: num vão estreito
// entre duas placas não cabe cerca, e a placa vizinha segura aquele lado.
// O segundo recorte no contorno tira o fio que a limpeza das sobras faz crescer para fora do deck nos cantos.
// As cercas ficam 0,01 para dentro da borda e entram 0,01 no deck: faces coincidentes deixam a malha com defeito.
module cercas(z0, poco, altura = cerca_alt, curto_y = 0) translate([0, 0, z0 - 0.01]) linear_extrude(altura + 0.01) intersection() {
  offset(delta = -0.01) contorno_deck(curto_y);
  offset(delta = cerca_min / 2) offset(delta = -cerca_min / 2) difference() {
    intersection() {
      contorno_deck(curto_y);
      children();
    }
    offset(r = margem_furo) furo_ret(poco);
    pecas_na_faixa(z0, altura);
  }
}

// mais curto em Y para descer entre os ressaltos do deck B; apoia nos ressaltos ±X e as travas o seguram em Y
module deck_a() {
  placa_deck(z_deck_a, poco_a, ressalto_l) travas_a();
  cercas(z_a, poco_a, cerca_alt, ressalto_l) {
    cantoneiras(bateria_pos, bateria);
    cantoneiras(tp4056_centro, tp4056);
    // só as paredes dos lados: a chave entra deslizando para +Y, com a alavanca na fenda
    cantoneiras([chave_x, iy - chave[1] / 2], chave, [0, 3]);
  }
}

module deck_b() {
  placa_deck(z_deck_b, poco_b);
  // tudo na altura do anel do capacitor: cercas de alturas diferentes encostadas deixam a malha com defeito
  cercas(z_b, poco_b, cerca_alt + 0.8) {
    cantoneiras(esp_pos, esp);
    cantoneiras(gy291_pos, gy291);
    anel_capacitor();
  }
}

// ---------------------------------------------------------------- tampa
module tampa() difference() {
  union() {
    hull() {
      translate([0, 0, altura_interna]) linear_extrude(tampa_esp - chanfro_tampa) contorno_externo();
      translate([0, 0, altura_interna + tampa_esp - 0.01]) linear_extrude(0.01) contorno_externo(chanfro_tampa);
    }
    translate([0, 0, altura_interna - aba_alt]) linear_extrude(aba_alt + 0.01) difference() {
      contorno_interno(folga_tampa);
      contorno_interno(folga_tampa + aba_esp);
    }
    abas_parafuso();
  }
  furos_piloto();
  // encaixe do TTP223, com a placa encostada na tampa: sem ar entre o botão e o plástico
  translate([ttp223_pos[0], ttp223_pos[1], altura_interna - 0.01])
    linear_extrude(ttp_bolso + 0.01) ret_arred([ttp223[0] + 2 * folga, ttp223[1] + 2 * folga], 0.5);
  translate([ttp223_pos[0], ttp223_pos[1], altura_interna + tampa_esp - anel[2]])
    linear_extrude(anel[2] + 0.01) difference() { circle(d = anel[0]); circle(d = anel[1]); }
}

// ---------------------------------------------------------------- teste rápido do encaixe do sensor
module teste_sensor() difference() {
  translate([max_centro[0], max_centro[1], -fundo])
    linear_extrude(fundo + max(z_placa_max + max_placa[2], 0) + 1)
      ret_arred([max_placa[0] + 6, max_placa[1] + 6], 2);
  encaixe_sensor();
}

// ---------------------------------------------------------------- visualização
// corta no plano Y = 0 e fica com a metade lado_corte
module meia(ativo) if (ativo) intersection() {
  children();
  translate([-100, lado_corte > 0 ? 0 : -100, -50]) cube([200, 100, 120]);
} else children();

module montagem(afastar = 0) {
  color(COR_BASE) meia(cortar) base();
  color(COR_DECK) meia(cortar) translate([0, 0, afastar]) deck_a();
  color(COR_DECK) meia(cortar) translate([0, 0, 2 * afastar]) deck_b();
  color(COR_TAMPA) meia(cortar) translate([0, 0, 3 * afastar]) tampa();
  if (mostrar_pecas) {
    componentes_de(["sensor", "motor", "driver"], 0, cortar);
    componentes_de(["bateria", "carregador", "chave", "energia"], afastar, cortar);
    componentes_de(["esp", "acelerometro", "capacitor"], 2 * afastar, cortar);
    componentes_de(["toque"], 3 * afastar, cortar);
  }
}

module rotulo(texto, pos, tam = 1.6) color("#000000") translate([pos[0], pos[1], 40])
  linear_extrude(0.2) text(texto, size = tam, halign = "center", valign = "center", font = "Liberation Sans:style=Bold");

module mapa(andar) {
  if (andar == 1) {
    color(COR_BASE) intersection() { base(); translate([-50, -50, -5]) cube([100, 100, z_deck_a + 4.99]); }
    componentes_de(["sensor", "motor", "driver"]);
    rotulo("SENSOR MAX30102", [max_centro[0], max_centro[1] - 3]);
    rotulo("chip na janela", [sensor[0], sensor[1] + 0.2], 1.2);
    rotulo("MOTOR", motor_pos);
    rotulo("2N2222A + 1k + 1N4148", driver_pos, 1.2);
    rotulo("fios do sensor", [max_centro[0], max_centro[1] + max_placa[1] / 2 + 1.6], 1.2);
  } else if (andar == 2) {
    color(COR_DECK) deck_a();
    componentes_de(["bateria", "carregador", "chave", "energia"]);
    rotulo("BATERIA 501530", bateria_pos);
    rotulo("TP4056", [tp4056_x, tp4056_centro[1] - 2]);
    rotulo("USB-C", [tp4056_x, -iy + 3], 1.3);
    rotulo("CHAVE", [chave_x, iy - 1.8], 1.2);
    rotulo("1N5819 + 2×100k", [-6.5, 12.4], 1.1);
    rotulo("poço dos fios", [(poco_a[0] + poco_a[2]) / 2 + 1.5, poco_a[1] - 1.6], 1.0);
  } else if (andar == 3) {
    color(COR_DECK) deck_b();
    componentes_de(["esp", "acelerometro", "capacitor"]);
    rotulo("ESP32-C3", [esp_pos[0] - 2, esp_pos[1]]);
    rotulo("USB-C ->", [esp_pos[0] + 8, esp_pos[1] - 5], 1.1);
    rotulo("GY-291", gy291_pos);
    rotulo("100uF", capacitor_pos, 1.1);
    rotulo("poço dos fios", [(poco_b[0] + poco_b[2]) / 2, (poco_b[1] + poco_b[3]) / 2], 1.0);
  } else {
    color(COR_TAMPA) translate([0, 0, 2 * altura_interna + tampa_esp]) mirror([0, 0, 1]) tampa();
    translate([0, 0, 2 * altura_interna + tampa_esp]) mirror([0, 0, 1]) componentes_de(["toque"]);
    rotulo("TTP223 (por baixo da tampa)", ttp223_pos, 1.2);
  }
}

// cada peça na posição de imprimir, apoiada em Z = 0: base em pé, tampa de cabeça para baixo (topo na mesa),
// decks deitados com as cercas para cima; nenhuma precisa de suporte
module para_impressao(nome) {
  if (nome == "base") color(COR_BASE) translate([0, 0, fundo]) base();
  else if (nome == "tampa") color(COR_TAMPA) translate([0, 0, altura_interna + tampa_esp]) mirror([0, 0, 1]) tampa();
  else if (nome == "deck_a") color(COR_DECK) translate([0, 0, -z_deck_a]) deck_a();
  else if (nome == "deck_b") color(COR_DECK) translate([0, 0, -z_deck_b]) deck_b();
  else if (nome == "teste_sensor") color(COR_BASE) translate([0, 0, fundo]) teste_sensor();
}

module impressao() {
  para_impressao("base");
  translate([caixa[0] + 14, 0, 0]) para_impressao("tampa");
  translate([0, -caixa[1] - 6, 0]) para_impressao("deck_a");
  translate([caixa[0] + 14, -caixa[1] - 6, 0]) para_impressao("deck_b");
}

// ---------------------------------------------------------------- checagem de encaixe (lida pelo checar_encaixe.py)
module checar() {
  echo(str("CAVIDADE|", ix, "|", iy, "|", raio_interno, "|", altura_interna, "|", folga, "|", fundo));
  for (p = pecas()) {
    if (p[3] == "cil")
      echo(str("CIL|", p[0], "|", p[1], "|", p[2], "|", p[4][0], "|", p[4][1], "|", p[5][0] / 2, "|", p[6], "|", p[6] + p[5][1], "|", p[7]));
    else
      echo(str("BOX|", p[0], "|", p[1], "|", p[2], "|", p[4][0] - p[5][0] / 2, "|", p[4][1] - p[5][1] / 2, "|", p[6], "|",
               p[4][0] + p[5][0] / 2, "|", p[4][1] + p[5][1] / 2, "|", p[6] + p[5][2], "|", p[7]));
  }
  for (s = [-1, 1]) {
    x_parede = s * (ix - folga_tampa);
    x_ponta = s * (ix - folga_tampa - aba_parafuso[1]);
    echo(str("ABA|aba do parafuso|", min(x_parede, x_ponta), "|", parafusos_y - aba_parafuso[0] / 2, "|",
             altura_interna - aba_parafuso[2], "|", max(x_parede, x_ponta), "|", parafusos_y + aba_parafuso[0] / 2, "|", altura_interna));
  }
  echo(str("LAJE|deck A|", z_deck_a, "|", z_a));
  echo(str("LAJE|deck B|", z_deck_b, "|", z_b));
  echo(str("FAIXA|ressalto do deck A|", z_deck_a - ressalto_l, "|", z_deck_a, "|", ressalto_l));
  echo(str("FAIXA|ressalto do deck B|", z_deck_b - ressalto_l, "|", z_deck_b, "|", ressalto_l));
  echo(str("FAIXA|aba da tampa|", altura_interna - aba_alt, "|", altura_interna, "|", folga_tampa + aba_esp));
  echo(str("TETO|", altura_interna, "|", ttp_bolso));
  echo(str("ALTURA_TOTAL|", fundo + altura_interna + tampa_esp));
  echo(str("CORES|", COR_BASE, "|", COR_DECK, "|", COR_TAMPA));
}

// ---------------------------------------------------------------- o que desenhar
if (mostrar == "montagem") montagem();
else if (mostrar == "explodida") montagem(24);
else if (para_imprimir && [for (n = PECAS_IMPRESSAS) if (n == mostrar) 1] != []) para_impressao(mostrar);
else if (mostrar == "base") color(COR_BASE) base();
else if (mostrar == "deck_a") color(COR_DECK) deck_a();
else if (mostrar == "deck_b") color(COR_DECK) deck_b();
else if (mostrar == "tampa") color(COR_TAMPA) tampa();
else if (mostrar == "impressao") impressao();
else if (mostrar == "teste_sensor") color(COR_BASE) teste_sensor();
else if (mostrar == "mapa_1") mapa(1);
else if (mostrar == "mapa_2") mapa(2);
else if (mostrar == "mapa_3") mapa(3);
else if (mostrar == "mapa_4") mapa(4);
else if (mostrar == "checar") checar();
