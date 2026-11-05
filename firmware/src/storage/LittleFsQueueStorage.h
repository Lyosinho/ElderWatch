#pragma once
// Armazenamento da fila de eventos no LittleFS: um arquivo por evento em /q.
// Gravação atômica: escreve em /q/tmp e renomeia (o LittleFS garante que, numa queda de energia,
// o arquivo final ou existe completo ou não existe).
#include "EventQueue.h"

namespace ew {

class LittleFsQueueStorage : public QueueStorage {
public:
    /// Monta o sistema de arquivos (formata se estiver corrompido) e limpa sobras de gravações.
    bool begin();
    bool write(uint32_t seq, EventPriority prio, const std::string& data) override;
    bool read(uint32_t seq, EventPriority prio, std::string& out) override;
    bool remove(uint32_t seq, EventPriority prio) override;
    void list(std::vector<QueueEntry>& out) override;
    /// Apaga todos os eventos (factory reset).
    void clear();

private:
    static void pathFor(uint32_t seq, EventPriority prio, char* buf, size_t len);
};

}  // namespace ew
