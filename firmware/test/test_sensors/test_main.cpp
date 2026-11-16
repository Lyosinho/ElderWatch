// Testes da bateria (curva LiPo) e da estimativa de batimentos/SpO2 com sinais sintéticos.
#include <unity.h>

#include <cmath>
#include <cstdint>
#include <vector>

#include "BatteryGauge.h"
#include "LedGain.h"
#include "MotionTracker.h"
#include "PpgEstimator.h"

using ew::BatteryGauge;
using ew::PpgEstimator;
using ew::PpgResult;

namespace {
uint32_t gRng = 99;
float noise() {
    gRng = gRng * 1664525u + 1013904223u;
    return static_cast<float>((gRng >> 8) & 0xFFFF) / 32767.5f - 1.0f;
}

// Pulso fotopletismográfico: subida rápida e descida lenta (2 harmônicos).
float pulse(float phase) { return std::sin(phase) + 0.45f * std::sin(2.0f * phase - 1.0f); }

void makePpg(float bpm, float r, std::vector<uint32_t>& ir, std::vector<uint32_t>& red, float fs, float seconds,
             float irDc = 120000.0f, float irAc = 800.0f, float noiseAmp = 40.0f) {
    const size_t n = static_cast<size_t>(fs * seconds);
    const float redDc = 90000.0f;
    const float redAc = r * irAc / irDc * redDc;  // garante a razão das razões R
    ir.resize(n);
    red.resize(n);
    for (size_t i = 0; i < n; ++i) {
        const float t = static_cast<float>(i) / fs;
        const float ph = 2.0f * 3.14159265f * bpm / 60.0f * t;
        const float wander = std::sin(2.0f * 3.14159265f * 0.15f * t);
        // absorção aumenta na sístole: o sinal refletido cai no pulso
        ir[i] = static_cast<uint32_t>(irDc - irAc * pulse(ph) + 3000.0f * wander + noiseAmp * noise());
        red[i] = static_cast<uint32_t>(redDc - redAc * pulse(ph) + 2000.0f * wander + noiseAmp * noise());
    }
}
}  // namespace

void setUp() {}
void tearDown() {}

void test_curva_lipo() {
    TEST_ASSERT_EQUAL_UINT8(100, ew::lipoPercentFromMv(4250));
    TEST_ASSERT_EQUAL_UINT8(100, ew::lipoPercentFromMv(4200));
    TEST_ASSERT_EQUAL_UINT8(60, ew::lipoPercentFromMv(3870));
    TEST_ASSERT_EQUAL_UINT8(40, ew::lipoPercentFromMv(3800));
    TEST_ASSERT_EQUAL_UINT8(20, ew::lipoPercentFromMv(3730));
    TEST_ASSERT_EQUAL_UINT8(0, ew::lipoPercentFromMv(3200));
    // monotônica
    uint8_t prev = 0;
    for (uint16_t mv = 3200; mv <= 4250; mv += 5) {
        const uint8_t p = ew::lipoPercentFromMv(mv);
        TEST_ASSERT_TRUE(p >= prev);
        prev = p;
    }
}

void test_bateria_nao_sobe_sem_carregar_e_suaviza_ruido() {
    BatteryGauge g;
    g.update(3870, false, false);
    TEST_ASSERT_EQUAL_UINT8(60, g.percent());
    g.update(3900, false, false);  // pico isolado (fim de transmissão)
    TEST_ASSERT_EQUAL_UINT8(60, g.percent());
    for (int i = 0; i < 30; ++i) g.update(3800, false, false);
    TEST_ASSERT_UINT8_WITHIN(1, 40, g.percent());
    g.update(1200, false, false);  // leitura impossível é ignorada
    TEST_ASSERT_UINT8_WITHIN(1, 40, g.percent());
}

void test_bateria_carregando_acompanha_subida() {
    BatteryGauge g;
    for (int i = 0; i < 5; ++i) g.update(3750, true, false);
    const uint8_t before = g.percent();
    for (int i = 0; i < 20; ++i) g.update(4000, true, true);
    TEST_ASSERT_TRUE(g.percent() > before + 30);
}

void test_bateria_critica_exige_leituras_seguidas() {
    BatteryGauge g;
    g.update(3390, false, false);
    g.update(3390, false, false);
    TEST_ASSERT_FALSE(g.critical());
    g.update(3390, false, false);
    TEST_ASSERT_TRUE(g.critical());
    g.update(3390, true, true);  // carregando: sai do estado crítico
    TEST_ASSERT_FALSE(g.critical());
}

void test_ppg_72_bpm_e_spo2_97() {
    std::vector<uint32_t> ir, red;
    makePpg(72.0f, 0.6f, ir, red, 50.0f, 12.0f);
    const PpgResult r = PpgEstimator::estimate(ir.data(), red.data(), ir.size(), 50.0f);
    TEST_ASSERT_TRUE(r.contact);
    TEST_ASSERT_TRUE(r.hrValid);
    TEST_ASSERT_INT_WITHIN(2, 72, r.hr);
    TEST_ASSERT_TRUE(r.spo2Valid);
    TEST_ASSERT_INT_WITHIN(1, 97, r.spo2);
    TEST_ASSERT_TRUE(r.quality >= 0.8f);
}

void test_ppg_faixa_de_frequencias() {
    const float rates[] = {48.0f, 60.0f, 95.0f, 120.0f, 150.0f};
    for (float bpm : rates) {
        std::vector<uint32_t> ir, red;
        makePpg(bpm, 0.55f, ir, red, 50.0f, 12.0f);
        const PpgResult r = PpgEstimator::estimate(ir.data(), red.data(), ir.size(), 50.0f);
        TEST_ASSERT_TRUE_MESSAGE(r.hrValid, "frequência não detectada");
        TEST_ASSERT_INT_WITHIN(3, static_cast<int>(bpm), r.hr);
    }
}

void test_ppg_sem_contato_com_a_pele() {
    std::vector<uint32_t> ir, red;
    makePpg(72.0f, 0.6f, ir, red, 50.0f, 12.0f, 8000.0f, 50.0f);
    const PpgResult r = PpgEstimator::estimate(ir.data(), red.data(), ir.size(), 50.0f);
    TEST_ASSERT_FALSE(r.contact);
    TEST_ASSERT_FALSE(r.hrValid);
}

void test_ppg_so_ruido_nao_gera_leitura() {
    std::vector<uint32_t> ir(600), red(600);
    for (size_t i = 0; i < ir.size(); ++i) {
        ir[i] = static_cast<uint32_t>(120000.0f + 900.0f * noise());
        red[i] = static_cast<uint32_t>(90000.0f + 900.0f * noise());
    }
    const PpgResult r = PpgEstimator::estimate(ir.data(), red.data(), ir.size(), 50.0f);
    TEST_ASSERT_TRUE(r.contact);
    TEST_ASSERT_FALSE(r.hrValid);
    TEST_ASSERT_FALSE(r.spo2Valid);
}

void test_ppg_no_pulso_sinal_fraco() {
    // no pulso a perfusão é ~10x menor que no dedo (CA de 90 em 120 mil) e o ruído é o mesmo
    const float rates[] = {52.0f, 64.0f, 78.0f, 96.0f, 120.0f};
    for (float bpm : rates) {
        std::vector<uint32_t> ir, red;
        makePpg(bpm, 0.6f, ir, red, 50.0f, 12.0f, 120000.0f, 90.0f, 40.0f);
        const PpgResult r = PpgEstimator::estimate(ir.data(), red.data(), ir.size(), 50.0f);
        TEST_ASSERT_TRUE_MESSAGE(r.hrValid, "pulso fraco não detectado");
        TEST_ASSERT_INT_WITHIN(3, static_cast<int>(bpm), r.hr);
        // com pulso fraco o ruído puxava a SpO2 para baixo; a regressão vermelho × infravermelho corrige
        if (r.spo2Valid) TEST_ASSERT_INT_WITHIN(3, 97, r.spo2);
    }
}

void test_ppg_ruido_fraco_sem_pulso_nao_gera_leitura() {
    // mesmo nível de ruído e de oscilação lenta do pulso, sem batimento nenhum, em trechos seguidos
    // pelo rastreador (é o que o app usa): nenhum vira leitura
    ew::PpgTracker tracker;
    for (int k = 0; k < 60; ++k) {
        std::vector<uint32_t> ir, red;
        makePpg(72.0f, 0.6f, ir, red, 50.0f, 10.0f, 120000.0f, 0.0f, 40.0f + 20.0f * static_cast<float>(k % 6));
        const PpgResult r = tracker.update(ir.data(), red.data(), ir.size(), 50.0f);
        TEST_ASSERT_TRUE(r.contact);
        TEST_ASSERT_FALSE_MESSAGE(r.hrValid, "ruído virou batimento");
        TEST_ASSERT_FALSE(r.spo2Valid);
    }
}

void test_ppg_rastreador_junta_trechos_do_pulso_fraco() {
    // pulso ~3x mais fraco que o caso anterior (CA de 30), 52 bpm como em repouso: os primeiros
    // trechos esquentam a média, depois todos saem com o batimento certo
    ew::PpgTracker tracker;
    int valid = 0;
    constexpr int kAquece = static_cast<int>(ew::PpgTracker::kWindows) - 1;
    for (int k = 0; k < 12 + kAquece; ++k) {
        std::vector<uint32_t> ir, red;
        makePpg(52.0f, 0.6f, ir, red, 50.0f, 10.0f, 120000.0f, 30.0f, 40.0f);
        const PpgResult r = tracker.update(ir.data(), red.data(), ir.size(), 50.0f);
        if (k < kAquece) {
            TEST_ASSERT_FALSE_MESSAGE(r.hrValid, "leitura antes de juntar os trechos da média");
            continue;
        }
        if (!r.hrValid) continue;
        valid++;
        TEST_ASSERT_INT_WITHIN(3, 52, r.hr);
    }
    TEST_ASSERT_TRUE(valid >= 9);
    std::vector<uint32_t> air(500, 8000), airRed(500, 6000);
    TEST_ASSERT_FALSE(tracker.update(air.data(), airRed.data(), air.size(), 50.0f).contact);  // tirou: recomeça
}

void test_ppg_trecho_curto_demais() {
    std::vector<uint32_t> ir, red;
    makePpg(72.0f, 0.6f, ir, red, 50.0f, 3.0f);
    TEST_ASSERT_FALSE(PpgEstimator::estimate(ir.data(), red.data(), ir.size(), 50.0f).hrValid);
}

void test_imobilidade_medida_pelo_rastreador() {
    ew::MotionTracker m;
    uint32_t t = 0;
    for (int i = 0; i < 100; ++i, t += 20) m.update(t, 0, 0, 1.0f + ((i % 2) ? 0.4f : -0.4f));  // mexendo
    const uint32_t lastMove = t - 20;
    for (int i = 0; i < 500; ++i, t += 20) m.update(t, 0, 0, 1.0f + ((i % 2) ? 0.01f : -0.01f));
    TEST_ASSERT_TRUE(m.isStill(t));
    TEST_ASSERT_UINT32_WITHIN(600, t - lastMove, m.stillForMs(t));
}

void test_tampa_virada_para_o_chao() {
    ew::MotionTracker m;
    uint32_t t = 0;
    for (int i = 0; i < 100; ++i, t += 20) m.update(t, 0, 0, 1.0f);  // tampa para cima
    TEST_ASSERT_FALSE(m.lidDown());
    for (int i = 0; i < 50; ++i, t += 20) m.update(t, 0, 0, -1.0f);  // caiu com a tampa no chão: 1 s
    TEST_ASSERT_TRUE(m.lidDown());
    for (int i = 0; i < 100; ++i, t += 20) m.update(t, 0.87f, 0, -0.5f);  // 60° da vertical: segue virada
    TEST_ASSERT_TRUE(m.lidDown());
    for (int i = 0; i < 100; ++i, t += 20) m.update(t, 1.0f, 0, 0);  // de lado: o botão volta a valer
    TEST_ASSERT_FALSE(m.lidDown());
    for (int i = 0; i < 100; ++i, t += 20) m.update(t, 0.87f, 0, -0.5f);  // vindo de lado, 60° não basta
    TEST_ASSERT_FALSE(m.lidDown());
}

void test_tampa_com_chip_montado_ao_contrario() {
    ew::MotionTracker m;
    m.setLidSign(-1.0f);
    uint32_t t = 0;
    for (int i = 0; i < 100; ++i, t += 20) m.update(t, 0, 0, 1.0f);
    TEST_ASSERT_TRUE(m.lidDown());
}

void test_led_sobe_com_sinal_baixo_e_desce_antes_de_saturar() {
    ew::LedGain g;
    TEST_ASSERT_EQUAL_HEX8(0x24, g.amplitude());
    TEST_ASSERT_TRUE(g.update(107000, 0.0f));  // pulso a 7,2 mA: sobe
    TEST_ASSERT_TRUE(g.update(146000, 0.0f));  // ainda abaixo da faixa: sobe de novo
    TEST_ASSERT_FALSE(g.update(188000, 0.0f)); // na faixa: fica
    TEST_ASSERT_EQUAL_HEX8(0x3F, g.amplitude());
    TEST_ASSERT_TRUE(g.update(240000, 0.0f));  // perto do teto: desce
    TEST_ASSERT_TRUE(g.update(200000, 0.02f)); // saturando: desce mesmo dentro da faixa
    TEST_ASSERT_EQUAL_HEX8(0x24, g.amplitude());
    TEST_ASSERT_FALSE(g.update(250000, 0.0f)); // já na mínima
}

void test_led_nao_sobe_sem_contato_com_a_pele() {
    ew::LedGain g;
    TEST_ASSERT_FALSE(g.update(20000, 0.0f));  // ar: mais luz faria o ar parecer pele
    TEST_ASSERT_EQUAL_HEX8(0x24, g.amplitude());
    for (int i = 0; i < 10; ++i) g.update(60000, 0.0f);
    TEST_ASSERT_EQUAL_HEX8(0x4D, g.amplitude());  // na pele, para no máximo
    g.reset();
    TEST_ASSERT_EQUAL_HEX8(0x24, g.amplitude());
}

int main() {
    UNITY_BEGIN();
    RUN_TEST(test_curva_lipo);
    RUN_TEST(test_bateria_nao_sobe_sem_carregar_e_suaviza_ruido);
    RUN_TEST(test_bateria_carregando_acompanha_subida);
    RUN_TEST(test_bateria_critica_exige_leituras_seguidas);
    RUN_TEST(test_ppg_72_bpm_e_spo2_97);
    RUN_TEST(test_ppg_faixa_de_frequencias);
    RUN_TEST(test_ppg_sem_contato_com_a_pele);
    RUN_TEST(test_ppg_so_ruido_nao_gera_leitura);
    RUN_TEST(test_ppg_no_pulso_sinal_fraco);
    RUN_TEST(test_ppg_ruido_fraco_sem_pulso_nao_gera_leitura);
    RUN_TEST(test_ppg_rastreador_junta_trechos_do_pulso_fraco);
    RUN_TEST(test_ppg_trecho_curto_demais);
    RUN_TEST(test_led_sobe_com_sinal_baixo_e_desce_antes_de_saturar);
    RUN_TEST(test_led_nao_sobe_sem_contato_com_a_pele);
    RUN_TEST(test_imobilidade_medida_pelo_rastreador);
    RUN_TEST(test_tampa_virada_para_o_chao);
    RUN_TEST(test_tampa_com_chip_montado_ao_contrario);
    return UNITY_END();
}
