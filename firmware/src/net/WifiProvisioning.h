#pragma once
// Troca de Wi-Fi pelo app, pelo provisionamento padrão da Espressif no modo ponto de acesso: durante
// a janela (aberta com dois toques no botão) a pulseira cria a rede "<serial>" e atende o app
// (biblioteca esp-idf-provisioning-android) com sessão cifrada (segurança 1: Curve25519 + AES-CTR,
// com prova de posse). A pulseira só confirma a rede ao app depois de conectar nela; senha errada ou
// rede fora do alcance deixam tentar de novo na mesma janela. Usa o rádio Wi-Fi que já existe: o
// Bluetooth do núcleo do Arduino (Bluedroid) não cabe na partição de 1,75 MB.
#include <Arduino.h>

namespace ew {

class WifiProvisioning {
public:
    enum class Result : uint8_t { None, PhoneJoined, PhoneLeft, Connected, WrongPassword, NotFound, Closed };

    /// Abre a janela com a rede `name` (o serial da pulseira); `pop` é a prova de posse. Quando um
    /// celular entra na rede, a janela passa a durar pelo menos mais `extendMs`.
    bool start(const char* name, const char* pop, uint32_t now, uint32_t windowMs, uint32_t extendMs);
    /// Chamar no laço; devolve um resultado por vez. Em Connected, ssid e pass trazem a rede nova.
    Result poll(uint32_t now, String& ssid, String& pass);
    bool active() const { return active_; }

private:
    bool active_ = false;
    bool closing_ = false;
    uint32_t deadline_ = 0;
    uint32_t extendMs_ = 0;
};

}  // namespace ew
