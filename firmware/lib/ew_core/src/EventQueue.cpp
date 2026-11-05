#include "EventQueue.h"

#include <algorithm>

namespace ew {

bool MemoryQueueStorage::write(uint32_t seq, EventPriority prio, const std::string& data) {
    if (failWrites) return false;
    items_.push_back(Item{QueueEntry{seq, prio}, data});
    return true;
}

bool MemoryQueueStorage::read(uint32_t seq, EventPriority, std::string& out) {
    for (const auto& it : items_) {
        if (it.e.seq == seq) {
            out = it.data;
            return true;
        }
    }
    return false;
}

bool MemoryQueueStorage::remove(uint32_t seq, EventPriority) {
    const auto before = items_.size();
    items_.erase(std::remove_if(items_.begin(), items_.end(), [seq](const Item& it) { return it.e.seq == seq; }),
                 items_.end());
    return items_.size() != before;
}

void MemoryQueueStorage::list(std::vector<QueueEntry>& out) {
    out.clear();
    for (const auto& it : items_) out.push_back(it.e);
}

bool EventQueue::begin(QueueStorage* storage, size_t maxEntries) {
    storage_ = storage;
    max_ = maxEntries;
    entries_.clear();
    if (!storage_) return false;
    storage_->list(entries_);
    std::sort(entries_.begin(), entries_.end(), [](const QueueEntry& a, const QueueEntry& b) { return a.seq < b.seq; });
    nextSeq_ = entries_.empty() ? 1 : entries_.back().seq + 1;
    return true;
}

size_t EventQueue::count(EventPriority p) const {
    return static_cast<size_t>(std::count_if(entries_.begin(), entries_.end(), [p](const QueueEntry& e) { return e.prio == p; }));
}

bool EventQueue::evictOne(EventPriority incoming) {
    // menor prioridade primeiro; dentro dela, o mais antigo
    for (int p = 0; p <= 2; ++p) {
        const auto prio = static_cast<EventPriority>(p);
        if (prio > incoming) break;  // não remove algo mais importante que o que está chegando
        if (prio == EventPriority::High && incoming == EventPriority::High &&
            entries_.size() < max_ + max_ / 2) {
            return true;  // alertas têm folga extra antes de começar a ceder
        }
        for (auto it = entries_.begin(); it != entries_.end(); ++it) {
            if (it->prio == prio) {
                storage_->remove(it->seq, it->prio);
                entries_.erase(it);
                dropped_++;
                return true;
            }
        }
    }
    return false;
}

bool EventQueue::push(EventPriority prio, const std::string& json) {
    if (!storage_) return false;
    if (entries_.size() >= max_ && !evictOne(prio)) {
        dropped_++;
        return false;
    }
    const uint32_t seq = nextSeq_++;
    if (!storage_->write(seq, prio, json)) return false;
    entries_.push_back(QueueEntry{seq, prio});
    return true;
}

void EventQueue::peek(size_t maxCount, std::vector<QueueEntry>& out) const {
    out.clear();
    for (const auto& e : entries_) {
        if (out.size() >= maxCount) return;
        if (e.prio == EventPriority::High) out.push_back(e);
    }
    for (const auto& e : entries_) {
        if (out.size() >= maxCount) return;
        if (e.prio != EventPriority::High) out.push_back(e);
    }
}

bool EventQueue::read(const QueueEntry& e, std::string& out) const {
    return storage_ && storage_->read(e.seq, e.prio, out);
}

bool EventQueue::remove(uint32_t seq) {
    for (auto it = entries_.begin(); it != entries_.end(); ++it) {
        if (it->seq == seq) {
            storage_->remove(seq, it->prio);
            entries_.erase(it);
            return true;
        }
    }
    return false;
}

}  // namespace ew
