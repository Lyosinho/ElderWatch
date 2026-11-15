#include "NetworkList.h"

#include <algorithm>

namespace ew {

long NetworkList::indexOf(const std::string& ssid) const {
    for (size_t i = 0; i < items_.size(); ++i) {
        if (items_[i].ssid == ssid) return static_cast<long>(i);
    }
    return -1;
}

void NetworkList::add(const std::string& ssid, const std::string& pass) {
    if (ssid.empty()) return;
    remove(ssid);
    items_.insert(items_.begin(), WifiCredential{ssid, pass});
    if (items_.size() > kMax) items_.resize(kMax);
}

bool NetworkList::promote(const std::string& ssid) {
    const long i = indexOf(ssid);
    if (i <= 0) return false;
    std::rotate(items_.begin(), items_.begin() + i, items_.begin() + i + 1);
    return true;
}

bool NetworkList::remove(const std::string& ssid) {
    const long i = indexOf(ssid);
    if (i < 0) return false;
    items_.erase(items_.begin() + i);
    return true;
}

std::vector<size_t> NetworkList::attemptOrder(const std::vector<std::string>& visible) const {
    std::vector<size_t> order;
    for (size_t i = 0; i < items_.size(); ++i) {
        if (std::find(visible.begin(), visible.end(), items_[i].ssid) != visible.end()) order.push_back(i);
    }
    if (!order.empty()) return order;
    for (size_t i = 0; i < items_.size(); ++i) order.push_back(i);
    return order;
}

}  // namespace ew
