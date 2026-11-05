// Testes da máquina de estados do alerta (janela de 15 s, cancelamento, envio, confirmação).
#include <unity.h>

#include <cstdio>
#include <cstring>
#include <vector>

#include "AlertStateMachine.h"

using ew::AlertAction;
using ew::AlertStateMachine;
using ew::FallFeatures;
using ew::Haptic;
using State = AlertStateMachine::State;
using Type = AlertAction::Type;

namespace {
int gCounter = 0;
void fakeId(char out[33], void*) { std::snprintf(out, 33, "%032d", ++gCounter); }

std::vector<AlertAction> drain(AlertStateMachine& sm) {
    std::vector<AlertAction> v;
    AlertAction a;
    while (sm.poll(a)) v.push_back(a);
    return v;
}
int countHaptic(const std::vector<AlertAction>& v, Haptic h) {
    int n = 0;
    for (const auto& a : v) n += (a.type == Type::Vibrate && a.haptic == h) ? 1 : 0;
    return n;
}
const AlertAction* find(const std::vector<AlertAction>& v, Type t) {
    for (const auto& a : v)
        if (a.type == t) return &a;
    return nullptr;
}
FallFeatures fall() { return FallFeatures{3.8f, 180, 4.0f, 72.0f, 2.5f}; }
}  // namespace

void setUp() { gCounter = 0; }
void tearDown() {}

void test_queda_abre_janela_vibra_e_envia_apos_15s() {
    AlertStateMachine sm(fakeId, nullptr);
    sm.onFall(1000, fall());
    auto a = drain(sm);
    TEST_ASSERT_TRUE(sm.state() == State::Window);
    TEST_ASSERT_EQUAL_INT(1, countHaptic(a, Haptic::Trigger));
    TEST_ASSERT_NOT_NULL(find(a, Type::AlertSensingOn));
    TEST_ASSERT_TRUE(sm.flowActive());

    // lembretes aos 10 s e aos 5 s restantes
    for (uint32_t t = 1000; t <= 15000; t += 20) sm.tick(t);
    a = drain(sm);
    TEST_ASSERT_EQUAL_INT(2, countHaptic(a, Haptic::Reminder));
    TEST_ASSERT_NULL(find(a, Type::SendAlert));

    sm.tick(16000);
    a = drain(sm);
    const AlertAction* send = find(a, Type::SendAlert);
    TEST_ASSERT_NOT_NULL(send);
    TEST_ASSERT_TRUE(send->record.trigger == ew::Trigger::Fall);
    TEST_ASSERT_EQUAL_UINT32(1000, send->record.triggeredMs);
    TEST_ASSERT_EQUAL_UINT32(16000, send->record.endedMs);  // exatamente 15 s depois
    TEST_ASSERT_TRUE(send->record.hasFall);
    TEST_ASSERT_FLOAT_WITHIN(0.01f, 3.8f, send->record.fall.impactG);
    TEST_ASSERT_EQUAL_UINT(32, std::strlen(send->record.eventId));
    TEST_ASSERT_TRUE(sm.state() == State::PendingAck);
}

void test_toque_dentro_da_janela_cancela_com_duas_vibracoes() {
    AlertStateMachine sm(fakeId, nullptr);
    sm.onFall(1000, fall());
    drain(sm);
    sm.tick(5000);
    sm.onTouchRelease(5200, 5000);
    auto a = drain(sm);
    const AlertAction* c = find(a, Type::SendCancelled);
    TEST_ASSERT_NOT_NULL(c);
    TEST_ASSERT_EQUAL_UINT32(5200, c->record.endedMs);
    TEST_ASSERT_EQUAL_INT(1, countHaptic(a, Haptic::Cancelled));
    TEST_ASSERT_NOT_NULL(find(a, Type::AlertSensingOff));
    TEST_ASSERT_TRUE(sm.state() == State::Idle);
    // nada é enviado como alerta depois
    for (uint32_t t = 5200; t < 30000; t += 100) sm.tick(t);
    TEST_ASSERT_NULL(find(drain(sm), Type::SendAlert));
}

void test_sos_exige_segurar_e_o_proprio_toque_nao_cancela() {
    AlertStateMachine sm(fakeId, nullptr);
    // segurou de 1000 a 2000 (hold disparou em 2000) e soltou em 2600
    sm.onSosHold(2000);
    auto a = drain(sm);
    TEST_ASSERT_TRUE(sm.state() == State::Window);
    TEST_ASSERT_EQUAL_INT(1, countHaptic(a, Haptic::Trigger));
    sm.onTouchRelease(2600, 1000);  // toque começou antes da janela: não cancela
    TEST_ASSERT_TRUE(sm.state() == State::Window);
    // um novo toque cancela
    sm.onTouchRelease(9000, 8800);
    TEST_ASSERT_TRUE(sm.state() == State::Idle);
    a = drain(sm);
    const AlertAction* c = find(a, Type::SendCancelled);
    TEST_ASSERT_NOT_NULL(c);
    TEST_ASSERT_TRUE(c->record.trigger == ew::Trigger::Sos);
    TEST_ASSERT_FALSE(c->record.hasFall);
}

void test_segundo_gatilho_nao_duplica() {
    AlertStateMachine sm(fakeId, nullptr);
    sm.onFall(0, fall());
    drain(sm);
    sm.onFall(3000, fall());  // na janela
    TEST_ASSERT_EQUAL_UINT32(1, sm.ignoredTriggers());
    sm.tick(15000);
    auto a = drain(sm);
    TEST_ASSERT_NOT_NULL(find(a, Type::SendAlert));
    sm.onFall(20000, fall());  // aguardando confirmação
    sm.onSosHold(21000);       // tranquiliza sem novo alerta
    a = drain(sm);
    TEST_ASSERT_NULL(find(a, Type::SendAlert));
    TEST_ASSERT_EQUAL_INT(1, countHaptic(a, Haptic::Registered));
    TEST_ASSERT_TRUE(sm.state() == State::PendingAck);
    TEST_ASSERT_EQUAL_INT(1, gCounter);  // um único identificador gerado
}

void test_confirmacao_do_servidor_e_acompanhamento() {
    AlertStateMachine sm(fakeId, nullptr);
    sm.onSosHold(0);
    sm.tick(15000);
    auto a = drain(sm);
    const AlertAction* send = find(a, Type::SendAlert);
    TEST_ASSERT_NOT_NULL(send);
    char id[33];
    std::memcpy(id, send->record.eventId, 33);
    TEST_ASSERT_FALSE(sm.onAlertAck("00000000000000000000000000000099"));  // outro alerta
    TEST_ASSERT_TRUE(sm.onAlertAck(id));
    a = drain(sm);
    TEST_ASSERT_EQUAL_INT(1, countHaptic(a, Haptic::Registered));
    TEST_ASSERT_TRUE(sm.state() == State::FollowUp);
    sm.onFollowUp(true);
    TEST_ASSERT_TRUE(sm.state() == State::FollowUp);
    sm.onFollowUp(false);  // quem cuida encerrou o alerta
    TEST_ASSERT_TRUE(sm.state() == State::Idle);
    TEST_ASSERT_NOT_NULL(find(drain(sm), Type::AlertSensingOff));
    TEST_ASSERT_FALSE(sm.flowActive());
}

void test_resposta_sem_followup_antes_da_confirmacao_nao_encerra() {
    AlertStateMachine sm(fakeId, nullptr);
    sm.onSosHold(0);
    sm.tick(15000);
    drain(sm);
    sm.onFollowUp(false);  // telemetria antiga
    TEST_ASSERT_TRUE(sm.state() == State::PendingAck);
}

void test_falha_de_envio_vibra_uma_vez() {
    AlertStateMachine sm(fakeId, nullptr);
    sm.onSosHold(0);
    sm.tick(15000);
    drain(sm);
    sm.onSendFailed();
    sm.onSendFailed();
    TEST_ASSERT_EQUAL_INT(1, countHaptic(drain(sm), Haptic::NotSent));
}

void test_followup_depois_de_reiniciar() {
    AlertStateMachine sm(fakeId, nullptr);
    sm.onFollowUp(true);  // servidor ainda tem alerta aberto desta pulseira
    TEST_ASSERT_TRUE(sm.state() == State::FollowUp);
    TEST_ASSERT_NOT_NULL(find(drain(sm), Type::AlertSensingOn));
}

void test_alerta_da_fila_confirmado_em_ocioso() {
    AlertStateMachine sm(fakeId, nullptr);
    TEST_ASSERT_TRUE(sm.onAlertAck("0123456789abcdef0123456789abcdef"));
    TEST_ASSERT_TRUE(sm.state() == State::FollowUp);
    TEST_ASSERT_EQUAL_INT(1, countHaptic(drain(sm), Haptic::Registered));
}

void test_janela_configuravel_e_estouro_de_millis() {
    AlertStateMachine sm(fakeId, nullptr);
    sm.setCancelWindowS(30);
    const uint32_t start = 0xFFFFFF00u;
    sm.onFall(start, fall());
    drain(sm);
    sm.tick(start + 29000);
    TEST_ASSERT_TRUE(sm.state() == State::Window);
    TEST_ASSERT_EQUAL_UINT32(1000, sm.windowRemainingMs(start + 29000));
    sm.tick(start + 30000);
    TEST_ASSERT_TRUE(sm.state() == State::PendingAck);
}

// Revisão: o servidor respondeu "ignored" (pulseira ainda não ativada) ou "invalid" ao alerta.
// Antes da correção a máquina ficava presa em "aguardando confirmação" até reiniciar: novas
// quedas eram ignoradas e o SOS vibrava "registrado" para um alerta que ninguém recebeu.
void test_alerta_recusado_pelo_servidor_libera_novos_alertas() {
    AlertStateMachine sm(fakeId, nullptr);
    sm.onFall(0, fall());
    sm.tick(15000);
    auto a = drain(sm);
    const AlertAction* send = find(a, Type::SendAlert);
    TEST_ASSERT_NOT_NULL(send);
    char id[33];
    std::memcpy(id, send->record.eventId, 33);
    TEST_ASSERT_FALSE(sm.onAlertRejected("00000000000000000000000000000099"));  // outro evento
    TEST_ASSERT_TRUE(sm.state() == State::PendingAck);
    TEST_ASSERT_TRUE(sm.onAlertRejected(id));
    a = drain(sm);
    TEST_ASSERT_TRUE(sm.state() == State::Idle);
    TEST_ASSERT_FALSE(sm.flowActive());
    TEST_ASSERT_EQUAL_INT(1, countHaptic(a, Haptic::NotSent));
    TEST_ASSERT_NOT_NULL(find(a, Type::AlertSensingOff));
    // uma nova queda volta a abrir a janela
    sm.onFall(30000, fall());
    TEST_ASSERT_TRUE(sm.state() == State::Window);
    TEST_ASSERT_EQUAL_INT(2, gCounter);
}

// Revisão: o toque que começa dentro da janela cancela, mesmo que o dedo saia depois dos 15 s
// (antes o cancelamento só acontecia ao soltar e o alerta saía mesmo com o idoso tocando a tempo).
void test_toque_iniciado_na_janela_cancela_mesmo_soltando_depois() {
    AlertStateMachine sm(fakeId, nullptr);
    sm.onFall(0, fall());
    drain(sm);
    sm.onTouchPress(14920, 14890);  // toque confirmado (debounce) a 80 ms do fim da janela
    TEST_ASSERT_TRUE(sm.state() == State::Idle);
    auto a = drain(sm);
    TEST_ASSERT_NOT_NULL(find(a, Type::SendCancelled));
    TEST_ASSERT_EQUAL_INT(1, countHaptic(a, Haptic::Cancelled));
    sm.tick(15000);
    sm.onTouchRelease(15400, 14890);  // soltou depois: nada muda
    a = drain(sm);
    TEST_ASSERT_NULL(find(a, Type::SendAlert));
    TEST_ASSERT_NULL(find(a, Type::SendCancelled));
}

void test_toque_do_proprio_sos_nao_cancela_ao_pressionar() {
    AlertStateMachine sm(fakeId, nullptr);
    sm.onSosHold(2000);       // toque começou em 1000 e foi segurado até 2000
    sm.onTouchPress(2000, 1000);
    TEST_ASSERT_TRUE(sm.state() == State::Window);
}

// Revisão: com o alerta preso na fila por falta de rede, um novo toque no SOS não pode vibrar
// "registrado" (seria uma falsa garantia de que alguém foi avisado).
void test_sos_com_alerta_na_fila_sem_rede_vibra_nao_enviado() {
    AlertStateMachine sm(fakeId, nullptr);
    sm.onSosHold(0);
    sm.tick(15000);
    sm.onSendFailed();
    drain(sm);
    sm.onSosHold(40000);
    auto a = drain(sm);
    TEST_ASSERT_EQUAL_INT(1, countHaptic(a, Haptic::NotSent));
    TEST_ASSERT_EQUAL_INT(0, countHaptic(a, Haptic::Registered));
    TEST_ASSERT_TRUE(sm.state() == State::PendingAck);
}

// Na janela de uma queda, quem toca e SEGURA pedindo ajuda cancela a queda e abre um SOS (antes,
// com o cancelamento ao soltar, o mesmo gesto terminava sem nenhum alerta).
void test_segurar_o_botao_na_janela_da_queda_vira_sos() {
    AlertStateMachine sm(fakeId, nullptr);
    sm.onFall(0, fall());
    drain(sm);
    sm.onTouchPress(5030, 5000);  // tocou aos 5 s
    TEST_ASSERT_TRUE(sm.state() == State::Idle);
    sm.onSosHold(6000);           // continuou segurando: 1 s
    TEST_ASSERT_TRUE(sm.state() == State::Window);
    sm.onTouchRelease(6500, 5000);  // soltar o mesmo toque não cancela o SOS
    TEST_ASSERT_TRUE(sm.state() == State::Window);
    sm.tick(21000);
    auto a = drain(sm);
    const AlertAction* send = find(a, Type::SendAlert);
    TEST_ASSERT_NOT_NULL(send);
    TEST_ASSERT_TRUE(send->record.trigger == ew::Trigger::Sos);
    TEST_ASSERT_NOT_NULL(find(a, Type::SendCancelled));  // a queda ficou registrada como cancelada
}

int main() {
    UNITY_BEGIN();
    RUN_TEST(test_queda_abre_janela_vibra_e_envia_apos_15s);
    RUN_TEST(test_toque_dentro_da_janela_cancela_com_duas_vibracoes);
    RUN_TEST(test_sos_exige_segurar_e_o_proprio_toque_nao_cancela);
    RUN_TEST(test_segundo_gatilho_nao_duplica);
    RUN_TEST(test_confirmacao_do_servidor_e_acompanhamento);
    RUN_TEST(test_resposta_sem_followup_antes_da_confirmacao_nao_encerra);
    RUN_TEST(test_falha_de_envio_vibra_uma_vez);
    RUN_TEST(test_followup_depois_de_reiniciar);
    RUN_TEST(test_alerta_da_fila_confirmado_em_ocioso);
    RUN_TEST(test_janela_configuravel_e_estouro_de_millis);
    RUN_TEST(test_alerta_recusado_pelo_servidor_libera_novos_alertas);
    RUN_TEST(test_toque_iniciado_na_janela_cancela_mesmo_soltando_depois);
    RUN_TEST(test_toque_do_proprio_sos_nao_cancela_ao_pressionar);
    RUN_TEST(test_sos_com_alerta_na_fila_sem_rede_vibra_nao_enviado);
    RUN_TEST(test_segurar_o_botao_na_janela_da_queda_vira_sos);
    return UNITY_END();
}
