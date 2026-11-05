// Testes do detector de quedas com cenários sintéticos (quedas reais × atividades do dia a dia).
#include <unity.h>

#include <vector>

#include "../synthetic.h"
#include "FallDetector.h"

using ew::FallConfig;
using ew::FallDetector;
using ew::FallFeatures;
using ew::Vec3;
using synth::Trace;

namespace {
const Vec3 kUp{0, 0, 1};        // pulso na horizontal, de pé
const Vec3 kSide{1, 0, 0};      // braço caído de lado (deitado no chão)
const Vec3 kTilt60{0.866f, 0, 0.5f};
const Vec3 kTilt15{0.259f, 0, 0.966f};

struct Run {
    int detections = 0;
    FallFeatures last{};
};

Run run(const Trace& tr, FallDetector& d) {
    Run r;
    for (const auto& s : tr.samples) {
        if (d.update(s.t, s.x, s.y, s.z)) {
            r.detections++;
            r.last = d.lastFeatures();
        }
    }
    return r;
}

Run runDefault(const Trace& tr) {
    FallDetector d;
    return run(tr, d);
}

// Reproduz o carimbo de tempo do App::sensorTask: o FIFO do ADXL345 é lido a cada 16 amostras
// (+ atraso de agendamento) e cada amostra recebe now - (n-1-i) * 20 ms. Com o relógio do ADXL345
// um pouco mais rápido que 50 Hz, o tempo da primeira amostra de um lote pode ficar ANTES da última
// do lote anterior.
std::vector<synth::Sample> asBatches(const Trace& tr, float adxlHz, uint32_t maxLatencyMs, uint32_t seed) {
    std::vector<synth::Sample> out;
    const double period = 1000.0 / adxlHz;
    const size_t total = tr.samples.size();
    size_t next = 0;
    while (next < total) {
        const size_t mark = next + 16 <= total ? next + 15 : total - 1;
        seed = seed * 1664525u + 1013904223u;
        const uint32_t now = static_cast<uint32_t>(1000.0 + mark * period + static_cast<double>((seed >> 8) % (maxLatencyMs + 1)));
        size_t last = mark;
        while (last + 1 < total && 1000.0 + (last + 1) * period <= now) last++;
        const int n = static_cast<int>(last - next + 1);
        for (int i = 0; i < n; ++i) {
            synth::Sample s = tr.samples[next + i];
            s.t = now - static_cast<uint32_t>(n - 1 - i) * 20u;
            out.push_back(s);
        }
        next = last + 1;
    }
    return out;
}
}  // namespace

void setUp() {}
void tearDown() {}

// ---------------------------------------------------------------- quedas (devem disparar) ----

void test_queda_com_queda_livre() {
    Trace tr;
    tr.still(3, kUp);
    tr.walk(2, kUp);
    tr.freeFall(0.36f);
    tr.impact(5.0f, 0.08f, kSide);
    tr.bounce(0.5f, kSide);
    tr.still(8, kSide);
    const Run r = runDefault(tr);
    TEST_ASSERT_EQUAL_INT(1, r.detections);
    TEST_ASSERT_FLOAT_WITHIN(0.5f, 5.0f, r.last.impactG);
    TEST_ASSERT_UINT32_WITHIN(60, 360, r.last.freeFallMs);
    TEST_ASSERT_FLOAT_WITHIN(12.0f, 90.0f, r.last.orientationDeg);
    TEST_ASSERT_FLOAT_WITHIN(0.01f, 2.5f, r.last.thresholdG);
    TEST_ASSERT_TRUE(r.last.stillS >= 3.9f);
}

void test_queda_sem_queda_livre_desmaio() {
    Trace tr;
    tr.still(3, kUp);
    tr.walk(2, kUp);
    tr.dip(0.25f, 0.7f, kUp);  // não chega a queda livre
    tr.impact(4.2f, 0.08f, kTilt60);
    tr.bounce(0.4f, kTilt60, 0.5f);
    tr.still(8, kTilt60);
    const Run r = runDefault(tr);
    TEST_ASSERT_EQUAL_INT(1, r.detections);
    TEST_ASSERT_EQUAL_UINT32(0, r.last.freeFallMs);
    TEST_ASSERT_FLOAT_WITHIN(0.01f, 3.5f, r.last.thresholdG);
    TEST_ASSERT_FLOAT_WITHIN(12.0f, 60.0f, r.last.orientationDeg);
}

void test_queda_suave_em_superficie_acolchoada() {
    Trace tr;
    tr.still(3, kUp);
    tr.freeFall(0.3f, 0.35f);
    tr.impact(2.8f, 0.1f, kSide);
    tr.bounce(0.3f, kSide, 0.3f);
    tr.still(8, kSide);
    TEST_ASSERT_EQUAL_INT(1, runDefault(tr).detections);
}

void test_queda_atravessando_estouro_do_millis() {
    Trace tr(7, 0xFFFFF000u);  // ~4 s antes de millis() voltar a zero
    tr.still(3, kUp);
    tr.freeFall(0.36f);
    tr.impact(5.0f, 0.08f, kSide);
    tr.bounce(0.5f, kSide);
    tr.still(8, kSide);
    TEST_ASSERT_EQUAL_INT(1, runDefault(tr).detections);
}

void test_tres_quedas_seguidas_geram_tres_deteccoes() {
    Trace tr;
    for (int i = 0; i < 3; ++i) {
        tr.still(4, kUp);
        tr.freeFall(0.36f);
        tr.impact(4.5f, 0.08f, kSide);
        tr.bounce(0.5f, kSide);
        tr.still(8, kSide);
        tr.rotate(2, kSide, kUp);
    }
    TEST_ASSERT_EQUAL_INT(3, runDefault(tr).detections);
}

// ---------------------------------------------------- atividades do dia a dia (não disparam) ----

void test_sentar_com_forca_sem_queda_livre() {
    Trace tr;
    tr.still(3, kUp);
    tr.dip(0.2f, 0.6f, kUp);
    tr.impact(2.3f, 0.1f, kTilt15);
    tr.still(10, kTilt15);
    TEST_ASSERT_EQUAL_INT(0, runDefault(tr).detections);
}

void test_sentar_com_mergulho_curto_e_impacto_medio() {
    Trace tr;
    tr.still(3, kUp);
    tr.dip(0.04f, 0.4f, kUp);  // 40 ms < freeFallMinMs
    tr.impact(2.9f, 0.1f, kTilt15);
    tr.still(10, kTilt15);
    TEST_ASSERT_EQUAL_INT(0, runDefault(tr).detections);
}

void test_caminhada_longa() {
    Trace tr;
    tr.walk(60, kUp, 0.4f, 1.8f, 0.06f);
    TEST_ASSERT_EQUAL_INT(0, runDefault(tr).detections);
}

void test_balanco_vigoroso_do_braco() {
    Trace tr;
    tr.oscillate(30, kUp, 1.3f, 1.0f, 1.0f, 0.05f);  // 0,3 g a 2,3 g
    TEST_ASSERT_EQUAL_INT(0, runDefault(tr).detections);
}

void test_balanco_com_picos_acima_do_limite() {
    Trace tr;
    tr.oscillate(30, kUp, 1.5f, 1.2f, 1.0f, 0.05f);  // 0,3 g a 2,7 g: candidatos, mas sem imobilidade
    FallDetector d;
    const Run r = run(tr, d);
    TEST_ASSERT_EQUAL_INT(0, r.detections);
    TEST_ASSERT_TRUE(d.candidates() > 0);
    // o último candidato pode estar em análise quando o sinal termina
    TEST_ASSERT_TRUE(d.rejected() + 1 >= d.candidates());
}

void test_palmas_continuas() {
    Trace tr;
    tr.still(2, kUp);
    for (int i = 0; i < 20; ++i) {
        tr.impact(5.0f, 0.06f, kTilt60);
        tr.oscillate(0.44f, kTilt60, 1.0f, 0.5f, 3.0f, 0.08f);
    }
    tr.walk(5, kUp);
    TEST_ASSERT_EQUAL_INT(0, runDefault(tr).detections);
}

void test_deitar_devagar() {
    Trace tr;
    tr.still(3, kUp);
    tr.rotate(3, kUp, kSide);
    tr.still(15, kSide);
    TEST_ASSERT_EQUAL_INT(0, runDefault(tr).detections);
}

void test_corrida_leve() {
    Trace tr;
    for (int i = 0; i < 40; ++i) {
        tr.freeFall(0.15f, 0.3f);  // fase de voo
        tr.impact(2.8f, 0.06f, kUp);
        tr.oscillate(0.3f, kUp, 1.0f, 0.5f, 3.0f, 0.08f);
    }
    TEST_ASSERT_EQUAL_INT(0, runDefault(tr).detections);
}

void test_queda_e_levanta_logo_nao_dispara() {
    Trace tr;
    tr.still(3, kUp);
    tr.freeFall(0.36f);
    tr.impact(5.0f, 0.08f, kSide);
    tr.bounce(0.5f, kSide);
    tr.still(1.0f, kSide);
    tr.walk(8, kUp);  // levantou e saiu andando: o idoso está bem
    TEST_ASSERT_EQUAL_INT(0, runDefault(tr).detections);
}

void test_queda_livre_sem_impacto() {
    Trace tr;
    tr.still(3, kUp);
    tr.freeFall(0.3f);
    tr.oscillate(2, kUp, 1.0f, 0.3f, 2.0f, 0.03f);  // amparado, sem impacto
    tr.still(8, kUp);
    FallDetector d;
    TEST_ASSERT_EQUAL_INT(0, run(tr, d).detections);
    TEST_ASSERT_EQUAL_UINT32(0, d.candidates());
}

// ---------------------------------------------------------------- configuração ----

void test_mudanca_minima_de_orientacao() {
    Trace tr;
    tr.still(3, kUp);
    tr.freeFall(0.36f);
    tr.impact(5.0f, 0.08f, kTilt15);
    tr.bounce(0.4f, kTilt15);
    tr.still(8, kTilt15);  // só 15° de mudança
    FallConfig strict;
    strict.minOrientationDeg = 45.0f;
    FallDetector s(strict);
    TEST_ASSERT_EQUAL_INT(0, run(tr, s).detections);
    TEST_ASSERT_FLOAT_WITHIN(6.0f, 15.0f, s.lastRejected().orientationDeg);
    FallDetector d;  // padrão: orientação desligada
    TEST_ASSERT_EQUAL_INT(1, run(tr, d).detections);
}

void test_limite_de_impacto_configuravel() {
    Trace tr;
    tr.still(3, kUp);
    tr.freeFall(0.3f, 0.35f);
    tr.impact(2.8f, 0.1f, kSide);
    tr.bounce(0.3f, kSide, 0.3f);
    tr.still(8, kSide);
    FallConfig high;
    high.impactG = 3.0f;
    FallDetector d(high);
    TEST_ASSERT_EQUAL_INT(0, run(tr, d).detections);
    TEST_ASSERT_TRUE(d.lastRejected().impactG > 2.5f && d.lastRejected().impactG < 3.0f);
}

void test_set_config_reinicia_analise() {
    FallDetector d;
    Trace tr;
    tr.still(3, kUp);
    tr.freeFall(0.36f);
    for (const auto& s : tr.samples) d.update(s.t, s.x, s.y, s.z);
    TEST_ASSERT_TRUE(d.state() != FallDetector::State::Monitor);
    d.setConfig(FallConfig());
    TEST_ASSERT_TRUE(d.state() == FallDetector::State::Monitor);
}

// Revisão: amostras com carimbo de tempo voltando alguns ms (lotes do FIFO) faziam elapsed()
// estourar no início de uma fase (assentamento/imobilidade), descartando quedas reais ou
// registrando queda livre de ~49 dias. O detector agora trata o tempo como monotônico.
void test_carimbo_de_tempo_dos_lotes_do_fifo_nao_perde_quedas() {
    const Vec3 up{0, 0, 1};
    const Vec3 side{1, 0, 0};
    int detected = 0;
    int backwardSteps = 0;
    for (int k = 0; k < 200; ++k) {
        Trace tr(1000 + k);
        tr.still(3, up);
        tr.walk(2, up);
        tr.freeFall(0.36f);
        tr.impact(5.0f, 0.08f, side);
        tr.bounce(0.5f, side);
        tr.still(8, side);
        const auto samples = asBatches(tr, 53.0f, 30, 77 + k * 13);
        for (size_t i = 1; i < samples.size(); ++i) {
            if (static_cast<int32_t>(samples[i].t - samples[i - 1].t) < 0) backwardSteps++;
        }
        FallDetector d;
        int found = 0;
        for (const auto& s : samples) {
            if (d.update(s.t, s.x, s.y, s.z)) {
                found++;
                TEST_ASSERT_TRUE(d.lastFeatures().freeFallMs <= 2000);
            }
        }
        if (found == 1) detected++;
    }
    TEST_ASSERT_TRUE(backwardSteps > 0);  // o cenário realmente tem tempo voltando
    TEST_ASSERT_EQUAL_INT(200, detected);
}

int main() {
    UNITY_BEGIN();
    RUN_TEST(test_queda_com_queda_livre);
    RUN_TEST(test_queda_sem_queda_livre_desmaio);
    RUN_TEST(test_queda_suave_em_superficie_acolchoada);
    RUN_TEST(test_queda_atravessando_estouro_do_millis);
    RUN_TEST(test_tres_quedas_seguidas_geram_tres_deteccoes);
    RUN_TEST(test_sentar_com_forca_sem_queda_livre);
    RUN_TEST(test_sentar_com_mergulho_curto_e_impacto_medio);
    RUN_TEST(test_caminhada_longa);
    RUN_TEST(test_balanco_vigoroso_do_braco);
    RUN_TEST(test_balanco_com_picos_acima_do_limite);
    RUN_TEST(test_palmas_continuas);
    RUN_TEST(test_deitar_devagar);
    RUN_TEST(test_corrida_leve);
    RUN_TEST(test_queda_e_levanta_logo_nao_dispara);
    RUN_TEST(test_queda_livre_sem_impacto);
    RUN_TEST(test_mudanca_minima_de_orientacao);
    RUN_TEST(test_limite_de_impacto_configuravel);
    RUN_TEST(test_set_config_reinicia_analise);
    RUN_TEST(test_carimbo_de_tempo_dos_lotes_do_fifo_nao_perde_quedas);
    return UNITY_END();
}
