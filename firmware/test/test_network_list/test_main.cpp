// Testes da lista de redes Wi-Fi conhecidas (ordem, limite de 5 e ordem de tentativa).
#include <unity.h>

#include <string>
#include <vector>

#include "NetworkList.h"

using ew::NetworkList;

void setUp() {}
void tearDown() {}

void test_rede_nova_vai_para_o_comeco() {
    NetworkList l;
    l.add("casa", "a");
    l.add("celular", "b");
    TEST_ASSERT_EQUAL_UINT(2, l.size());
    TEST_ASSERT_EQUAL_STRING("celular", l.at(0).ssid.c_str());
    TEST_ASSERT_EQUAL_STRING("casa", l.at(1).ssid.c_str());
}

void test_rede_conhecida_com_senha_nova_nao_duplica() {
    NetworkList l;
    l.add("casa", "velha");
    l.add("celular", "b");
    l.add("casa", "nova");
    TEST_ASSERT_EQUAL_UINT(2, l.size());
    TEST_ASSERT_EQUAL_STRING("casa", l.at(0).ssid.c_str());
    TEST_ASSERT_EQUAL_STRING("nova", l.at(0).pass.c_str());
}

void test_limite_de_cinco_descarta_a_mais_antiga() {
    NetworkList l;
    for (const char* s : {"r1", "r2", "r3", "r4", "r5", "r6"}) l.add(s, "x");
    TEST_ASSERT_EQUAL_UINT(NetworkList::kMax, l.size());
    TEST_ASSERT_EQUAL_STRING("r6", l.at(0).ssid.c_str());
    TEST_ASSERT_EQUAL_STRING("r2", l.at(4).ssid.c_str());
}

void test_promover_leva_ao_comeco_e_mantem_o_resto() {
    NetworkList l;
    for (const char* s : {"a", "b", "c"}) l.add(s, "x");  // c, b, a
    TEST_ASSERT_TRUE(l.promote("a"));
    TEST_ASSERT_EQUAL_STRING("a", l.at(0).ssid.c_str());
    TEST_ASSERT_EQUAL_STRING("c", l.at(1).ssid.c_str());
    TEST_ASSERT_EQUAL_STRING("b", l.at(2).ssid.c_str());
    TEST_ASSERT_FALSE(l.promote("a"));       // já é a primeira
    TEST_ASSERT_FALSE(l.promote("outra"));   // desconhecida
}

void test_esquecer_rede() {
    NetworkList l;
    l.add("a", "x");
    l.add("b", "y");
    TEST_ASSERT_TRUE(l.remove("a"));
    TEST_ASSERT_FALSE(l.remove("a"));
    TEST_ASSERT_EQUAL_UINT(1, l.size());
}

void test_ordem_de_tentativa_so_com_as_visiveis() {
    NetworkList l;
    for (const char* s : {"faculdade", "celular", "casa"}) l.add(s, "x");  // casa, celular, faculdade
    const std::vector<size_t> ordem = l.attemptOrder({"vizinho", "faculdade", "casa"});
    TEST_ASSERT_EQUAL_UINT(2, ordem.size());
    TEST_ASSERT_EQUAL_STRING("casa", l.at(ordem[0]).ssid.c_str());
    TEST_ASSERT_EQUAL_STRING("faculdade", l.at(ordem[1]).ssid.c_str());
}

void test_nenhuma_visivel_tenta_todas() {
    NetworkList l;
    l.add("oculta", "x");
    l.add("casa", "y");
    const std::vector<size_t> ordem = l.attemptOrder({"vizinho"});
    TEST_ASSERT_EQUAL_UINT(2, ordem.size());
    TEST_ASSERT_EQUAL_UINT(0, ordem[0]);
    TEST_ASSERT_EQUAL_UINT(1, ordem[1]);
}

int main() {
    UNITY_BEGIN();
    RUN_TEST(test_rede_nova_vai_para_o_comeco);
    RUN_TEST(test_rede_conhecida_com_senha_nova_nao_duplica);
    RUN_TEST(test_limite_de_cinco_descarta_a_mais_antiga);
    RUN_TEST(test_promover_leva_ao_comeco_e_mantem_o_resto);
    RUN_TEST(test_esquecer_rede);
    RUN_TEST(test_ordem_de_tentativa_so_com_as_visiveis);
    RUN_TEST(test_nenhuma_visivel_tenta_todas);
    return UNITY_END();
}
