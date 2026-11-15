// Testes do botão de toque (filtro, segurar, soltar, dois toques) e do tocador de vibrações.
#include <unity.h>

#include <vector>

#include "Haptics.h"
#include "TouchLogic.h"

using ew::Haptic;
using ew::HapticPlayer;
using ew::TouchEvent;
using ew::TouchLogic;
using T = TouchEvent::Type;

namespace {
std::vector<TouchEvent> drive(TouchLogic& t, uint32_t from, uint32_t to, bool level) {
    std::vector<TouchEvent> out;
    for (uint32_t ms = from; ms < to; ms += 10) {
        t.update(ms, level);
        TouchEvent e;
        while (t.poll(e)) out.push_back(e);
    }
    return out;
}
}  // namespace

void setUp() {}
void tearDown() {}

void test_ruido_curto_e_ignorado() {
    TouchLogic t;
    drive(t, 0, 100, false);
    auto ev = drive(t, 100, 120, true);  // 20 ms < 30 ms de filtro
    auto ev2 = drive(t, 120, 300, false);
    TEST_ASSERT_EQUAL_UINT(0, ev.size() + ev2.size());
}

void test_toque_curto_gera_press_e_release_sem_hold() {
    TouchLogic t;
    t.setHoldMs(1000);
    drive(t, 0, 100, false);
    auto a = drive(t, 100, 400, true);
    auto b = drive(t, 400, 600, false);
    TEST_ASSERT_EQUAL_UINT(1, a.size());
    TEST_ASSERT_TRUE(a[0].type == T::Press);
    TEST_ASSERT_EQUAL_UINT(1, b.size());
    TEST_ASSERT_TRUE(b[0].type == T::Release);
    TEST_ASSERT_UINT32_WITHIN(20, 300, b[0].durationMs);
    TEST_ASSERT_EQUAL_UINT32(a[0].pressStart, b[0].pressStart);
}

void test_segurar_dispara_hold_uma_vez() {
    TouchLogic t;
    t.setHoldMs(1000);
    drive(t, 0, 100, false);
    auto a = drive(t, 100, 3000, true);
    int holds = 0;
    for (const auto& e : a) holds += e.type == T::Hold ? 1 : 0;
    TEST_ASSERT_EQUAL_INT(1, holds);
    TEST_ASSERT_TRUE(a.back().type == T::Hold);
    TEST_ASSERT_UINT32_WITHIN(20, 1000, a.back().durationMs);
}

void test_hold_zero_dispara_no_toque() {
    TouchLogic t;
    t.setHoldMs(0);
    drive(t, 0, 100, false);
    auto a = drive(t, 100, 200, true);
    TEST_ASSERT_EQUAL_UINT(2, a.size());
    TEST_ASSERT_TRUE(a[1].type == T::Hold);
}

void test_toque_presente_ao_ligar_nao_aciona() {
    TouchLogic t;
    auto a = drive(t, 0, 3000, true);  // sensor coberto desde o boot
    TEST_ASSERT_EQUAL_UINT(0, a.size());
    auto b = drive(t, 3000, 3200, false);
    TEST_ASSERT_EQUAL_UINT(1, b.size());  // só o soltar
}

// toque de `duracao` ms seguido de `pausa` ms solto, a partir de `ms` (que avança)
std::vector<TouchEvent> tocar(TouchLogic& t, uint32_t& ms, uint32_t duracao, uint32_t pausa) {
    auto ev = drive(t, ms, ms + duracao, true);
    auto solto = drive(t, ms + duracao, ms + duracao + pausa, false);
    ms += duracao + pausa;
    ev.insert(ev.end(), solto.begin(), solto.end());
    return ev;
}

int contar(const std::vector<TouchEvent>& ev, T tipo) {
    int n = 0;
    for (const auto& e : ev) n += e.type == tipo ? 1 : 0;
    return n;
}

void test_dois_toques_rapidos_geram_double_tap() {
    TouchLogic t;
    drive(t, 0, 100, false);
    uint32_t ms = 100;
    auto primeiro = tocar(t, ms, 150, 200);
    auto segundo = tocar(t, ms, 150, 300);
    TEST_ASSERT_EQUAL_INT(0, contar(primeiro, T::DoubleTap));
    TEST_ASSERT_EQUAL_INT(1, contar(segundo, T::DoubleTap));
    TEST_ASSERT_EQUAL_INT(0, contar(segundo, T::Hold));
}

void test_toques_espacados_nao_geram_double_tap() {
    TouchLogic t;
    drive(t, 0, 100, false);
    uint32_t ms = 100;
    auto ev = tocar(t, ms, 150, 800);
    auto ev2 = tocar(t, ms, 150, 300);
    TEST_ASSERT_EQUAL_INT(0, contar(ev, T::DoubleTap) + contar(ev2, T::DoubleTap));
}

void test_toque_demorado_nao_conta_como_rapido() {
    TouchLogic t;
    t.setHoldMs(1000);
    drive(t, 0, 100, false);
    uint32_t ms = 100;
    auto ev = tocar(t, ms, 600, 200);  // mais que 400 ms, menos que o SOS
    auto ev2 = tocar(t, ms, 150, 300);
    TEST_ASSERT_EQUAL_INT(0, contar(ev, T::DoubleTap) + contar(ev2, T::DoubleTap));
}

void test_sos_segurado_nao_vira_double_tap() {
    TouchLogic t;
    t.setHoldMs(1000);
    drive(t, 0, 100, false);
    uint32_t ms = 100;
    auto sos = tocar(t, ms, 1500, 200);
    auto depois = tocar(t, ms, 150, 300);
    TEST_ASSERT_EQUAL_INT(1, contar(sos, T::Hold));
    TEST_ASSERT_EQUAL_INT(0, contar(sos, T::DoubleTap) + contar(depois, T::DoubleTap));
}

void test_tres_toques_geram_um_double_tap() {
    TouchLogic t;
    drive(t, 0, 100, false);
    uint32_t ms = 100;
    std::vector<TouchEvent> todos;
    for (int i = 0; i < 3; ++i) {
        auto ev = tocar(t, ms, 150, 200);
        todos.insert(todos.end(), ev.begin(), ev.end());
    }
    TEST_ASSERT_EQUAL_INT(1, contar(todos, T::DoubleTap));
}

void test_padroes_da_troca_de_wifi_existem_e_terminam() {
    for (Haptic h : {Haptic::ProvOpen, Haptic::ProvDone, Haptic::ProvFail}) {
        uint8_t n = 0;
        TEST_ASSERT_NOT_NULL(HapticPlayer::steps(h, n));
        TEST_ASSERT_TRUE(n > 0);
        HapticPlayer p;
        p.play(h, 0);
        for (uint32_t ms = 0; ms < 5000; ms += 10) p.update(ms);
        TEST_ASSERT_FALSE(p.busy());
    }
}

void test_vibracao_acionamento_600ms() {
    HapticPlayer p;
    p.play(Haptic::Trigger, 0);
    TEST_ASSERT_EQUAL_UINT8(255, p.update(0));
    TEST_ASSERT_EQUAL_UINT8(255, p.update(599));
    TEST_ASSERT_EQUAL_UINT8(0, p.update(600));
    TEST_ASSERT_FALSE(p.busy());
}

void test_vibracao_cancelado_duas_curtas() {
    HapticPlayer p;
    p.play(Haptic::Cancelled, 0);
    TEST_ASSERT_EQUAL_UINT8(255, p.update(50));
    TEST_ASSERT_EQUAL_UINT8(0, p.update(130));
    TEST_ASSERT_EQUAL_UINT8(255, p.update(280));
    TEST_ASSERT_EQUAL_UINT8(0, p.update(400));
    TEST_ASSERT_FALSE(p.busy());
}

void test_prioridade_e_fila_de_vibracao() {
    HapticPlayer p;
    p.play(Haptic::Offline, 0);           // baixa prioridade
    p.play(Haptic::Trigger, 100);         // interrompe
    TEST_ASSERT_TRUE(p.current() == Haptic::Trigger);
    p.play(Haptic::Reminder, 200);        // menor: espera
    TEST_ASSERT_TRUE(p.current() == Haptic::Trigger);
    p.update(700);                        // acionamento terminou (100 + 600)
    TEST_ASSERT_TRUE(p.current() == Haptic::Reminder);
    TEST_ASSERT_EQUAL_UINT8(0, p.update(900));
    TEST_ASSERT_FALSE(p.busy());
}

void test_tres_curtas_tem_duracao_total_correta() {
    HapticPlayer p;
    p.play(Haptic::NotSent, 1000);
    int on = 0;
    for (uint32_t t = 1000; t < 2000; t += 10) on += p.update(t) ? 1 : 0;
    TEST_ASSERT_INT_WITHIN(2, 45, on);  // 3 × 150 ms ligados
    TEST_ASSERT_FALSE(p.busy());
}

int main() {
    UNITY_BEGIN();
    RUN_TEST(test_ruido_curto_e_ignorado);
    RUN_TEST(test_toque_curto_gera_press_e_release_sem_hold);
    RUN_TEST(test_segurar_dispara_hold_uma_vez);
    RUN_TEST(test_hold_zero_dispara_no_toque);
    RUN_TEST(test_toque_presente_ao_ligar_nao_aciona);
    RUN_TEST(test_dois_toques_rapidos_geram_double_tap);
    RUN_TEST(test_toques_espacados_nao_geram_double_tap);
    RUN_TEST(test_toque_demorado_nao_conta_como_rapido);
    RUN_TEST(test_sos_segurado_nao_vira_double_tap);
    RUN_TEST(test_tres_toques_geram_um_double_tap);
    RUN_TEST(test_padroes_da_troca_de_wifi_existem_e_terminam);
    RUN_TEST(test_vibracao_acionamento_600ms);
    RUN_TEST(test_vibracao_cancelado_duas_curtas);
    RUN_TEST(test_prioridade_e_fila_de_vibracao);
    RUN_TEST(test_tres_curtas_tem_duracao_total_correta);
    return UNITY_END();
}
