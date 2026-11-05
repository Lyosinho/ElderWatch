#include "LittleFsQueueStorage.h"

#include <LittleFS.h>

#include <cstdio>
#include <cstdlib>
#include <cstring>

#include "../Log.h"

namespace ew {

namespace {
constexpr const char* kDir = "/q";
constexpr const char* kTmp = "/q/tmp";
}  // namespace

void LittleFsQueueStorage::pathFor(uint32_t seq, EventPriority prio, char* buf, size_t len) {
    std::snprintf(buf, len, "/q/%010lu-%u.ev", static_cast<unsigned long>(seq), static_cast<unsigned>(prio));
}

bool LittleFsQueueStorage::begin() {
    if (!LittleFS.begin(true)) {  // formata se não conseguir montar
        LOGE("fila", "LittleFS indisponivel");
        return false;
    }
    if (!LittleFS.exists(kDir)) LittleFS.mkdir(kDir);
    if (LittleFS.exists(kTmp)) LittleFS.remove(kTmp);  // gravação interrompida por queda de energia
    LOGI("fila", "LittleFS: %u de %u bytes usados", static_cast<unsigned>(LittleFS.usedBytes()),
         static_cast<unsigned>(LittleFS.totalBytes()));
    return true;
}

bool LittleFsQueueStorage::write(uint32_t seq, EventPriority prio, const std::string& data) {
    File f = LittleFS.open(kTmp, FILE_WRITE);
    if (!f) return false;
    const size_t n = f.write(reinterpret_cast<const uint8_t*>(data.data()), data.size());
    f.close();
    if (n != data.size()) {
        LittleFS.remove(kTmp);
        return false;
    }
    char path[32];
    pathFor(seq, prio, path, sizeof(path));
    return LittleFS.rename(kTmp, path);
}

bool LittleFsQueueStorage::read(uint32_t seq, EventPriority prio, std::string& out) {
    char path[32];
    pathFor(seq, prio, path, sizeof(path));
    File f = LittleFS.open(path, FILE_READ);
    if (!f) return false;
    const size_t size = f.size();
    if (size == 0 || size > 4096) {  // registro corrompido: ninguém consegue enviá-lo
        f.close();
        LittleFS.remove(path);
        return false;
    }
    out.resize(size);
    const size_t n = f.read(reinterpret_cast<uint8_t*>(&out[0]), size);
    f.close();
    return n == size;
}

bool LittleFsQueueStorage::remove(uint32_t seq, EventPriority prio) {
    char path[32];
    pathFor(seq, prio, path, sizeof(path));
    return LittleFS.remove(path);
}

void LittleFsQueueStorage::list(std::vector<QueueEntry>& out) {
    out.clear();
    File dir = LittleFS.open(kDir);
    if (!dir || !dir.isDirectory()) return;
    File f = dir.openNextFile();
    while (f) {
        const char* name = f.name();  // "0000000012-2.ev" (sem o diretório no LittleFS)
        const char* base = std::strrchr(name, '/');
        base = base ? base + 1 : name;
        unsigned long seq = 0;
        unsigned prio = 0;
        if (std::sscanf(base, "%10lu-%u.ev", &seq, &prio) == 2 && prio <= 2 && seq > 0) {
            out.push_back(QueueEntry{static_cast<uint32_t>(seq), static_cast<EventPriority>(prio)});
        }
        f.close();
        f = dir.openNextFile();
    }
    dir.close();
}

void LittleFsQueueStorage::clear() {
    std::vector<QueueEntry> all;
    list(all);
    for (const auto& e : all) remove(e.seq, e.prio);
}

}  // namespace ew
