#pragma once
// Fila persistente de eventos (RF07): guarda o que ainda não foi aceito pelo servidor e
// sobrevive a reinicializações e quedas de energia. A lógica é pura; o armazenamento real
// (LittleFS, um arquivo por evento, gravação atômica por renomeação) fica em src/storage.
//
// Política de espaço: quando cheia, descarta primeiro o evento mais antigo de menor prioridade.
// Alertas (prioridade alta) nunca saem para dar lugar a eventos menos importantes; só em último
// caso, com a fila inteira ocupada por alertas e acima da folga extra, o alerta mais antigo cede.
#include <cstddef>
#include <cstdint>
#include <string>
#include <vector>

namespace ew {

enum class EventPriority : uint8_t {
    Low = 0,     ///< boot, ota
    Medium = 1,  ///< alert_cancelled
    High = 2,    ///< alert
};

struct QueueEntry {
    uint32_t seq;
    EventPriority prio;
};

/// Armazenamento de registros da fila (implementações: memória para testes, LittleFS no aparelho).
class QueueStorage {
public:
    virtual ~QueueStorage() = default;
    virtual bool write(uint32_t seq, EventPriority prio, const std::string& data) = 0;
    virtual bool read(uint32_t seq, EventPriority prio, std::string& out) = 0;
    virtual bool remove(uint32_t seq, EventPriority prio) = 0;
    /// Lista os registros existentes (em qualquer ordem).
    virtual void list(std::vector<QueueEntry>& out) = 0;
};

class MemoryQueueStorage : public QueueStorage {
public:
    bool write(uint32_t seq, EventPriority prio, const std::string& data) override;
    bool read(uint32_t seq, EventPriority prio, std::string& out) override;
    bool remove(uint32_t seq, EventPriority prio) override;
    void list(std::vector<QueueEntry>& out) override;
    bool failWrites = false;  ///< simula falha de gravação nos testes

private:
    struct Item {
        QueueEntry e;
        std::string data;
    };
    std::vector<Item> items_;
};

class EventQueue {
public:
    /// `maxEntries` vale para eventos comuns; alertas podem ocupar até 50% a mais.
    bool begin(QueueStorage* storage, size_t maxEntries);

    /// Grava um evento. Retorna false se não couber (evento de baixa prioridade com a fila
    /// cheia de alertas) ou se a gravação falhar.
    bool push(EventPriority prio, const std::string& json);

    /// Próximos registros a enviar: alertas primeiro, depois os demais em ordem de chegada.
    void peek(size_t maxCount, std::vector<QueueEntry>& out) const;
    bool read(const QueueEntry& e, std::string& out) const;
    bool remove(uint32_t seq);

    size_t size() const { return entries_.size(); }
    size_t count(EventPriority p) const;
    uint32_t dropped() const { return dropped_; }

private:
    bool evictOne(EventPriority incoming);

    QueueStorage* storage_ = nullptr;
    std::vector<QueueEntry> entries_;  // ordenado por seq
    size_t max_ = 0;
    uint32_t nextSeq_ = 1;
    uint32_t dropped_ = 0;
};

}  // namespace ew
