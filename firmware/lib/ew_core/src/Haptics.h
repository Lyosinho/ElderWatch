#pragma once
// Padrões de vibração (DECISOES.md, D09) e o tocador não bloqueante que os executa.
#include <cstdint>

namespace ew {

enum class Haptic : uint8_t {
    None,
    Trigger,     ///< acionamento (queda ou SOS): 1 longa (600 ms) — abre a janela de 15 s
    Reminder,    ///< lembrete durante a janela: 1 curta (120 ms)
    Cancelled,   ///< cancelado pelo idoso: 2 curtas (UC01 3a)
    Registered,  ///< alerta registrado no servidor: 1 longa + 1 curta
    NotSent,     ///< alerta não enviado (sem rede), ficou na fila: 3 curtas
    Offline,     ///< sem conexão há mais de 2 min: 3 curtas, repete a cada offlineVibrateMin (RF08)
    OtaDone,     ///< atualização concluída: 2 longas
    Test,        ///< comando "test vibrate"
    LowBattery,  ///< bateria crítica (antes do sono profundo protetor): 2 curtíssimas
    ProvOpen,    ///< dois toques abriram a janela de troca de Wi-Fi: 2 curtas + 1 longa
    ProvDone,    ///< rede nova salva pelo app: 2 longas
    ProvFail,    ///< senha errada, rede não encontrada ou janela fechou sem troca: 1 bem longa
};

struct HapticStep {
    uint16_t onMs;
    uint16_t offMs;
};

const char* hapticName(Haptic h);

/// Executa um padrão por vez. Um padrão de prioridade maior ou igual interrompe o atual; um
/// de prioridade menor espera numa vaga única (o mais recente prevalece).
class HapticPlayer {
public:
    void play(Haptic h, uint32_t now);
    /// Avança o padrão e retorna a intensidade do motor (0–255).
    uint8_t update(uint32_t now);
    bool busy() const { return current_ != Haptic::None; }
    Haptic current() const { return current_; }
    static uint8_t priority(Haptic h);
    static const HapticStep* steps(Haptic h, uint8_t& count);

private:
    void start(Haptic h, uint32_t now);

    Haptic current_ = Haptic::None;
    Haptic queued_ = Haptic::None;
    const HapticStep* steps_ = nullptr;
    uint8_t count_ = 0;
    uint8_t index_ = 0;
    bool on_ = false;
    uint32_t phaseStart_ = 0;
};

}  // namespace ew
