#pragma once
// Redes Wi-Fi conhecidas (até 5), da mais recente para a mais antiga: a última que conectou vem
// primeiro e é a primeira a ser tentada.
#include <cstddef>
#include <string>
#include <vector>

namespace ew {

struct WifiCredential {
    std::string ssid;
    std::string pass;
};

class NetworkList {
public:
    static constexpr size_t kMax = 5;

    /// Rede nova, ou conhecida com senha nova: vai para o começo; a mais antiga sai se passar de kMax.
    void add(const std::string& ssid, const std::string& pass);
    /// A rede conectou: vai para o começo. Retorna true se a ordem mudou.
    bool promote(const std::string& ssid);
    bool remove(const std::string& ssid);
    void clear() { items_.clear(); }

    size_t size() const { return items_.size(); }
    bool empty() const { return items_.empty(); }
    const WifiCredential& at(size_t i) const { return items_[i]; }

    /// Ordem de tentativa: as conhecidas que apareceram na busca, na ordem da lista. Se nenhuma
    /// apareceu (rede oculta ou busca que falhou), todas, na ordem da lista.
    std::vector<size_t> attemptOrder(const std::vector<std::string>& visible) const;

private:
    long indexOf(const std::string& ssid) const;

    std::vector<WifiCredential> items_;
};

}  // namespace ew
