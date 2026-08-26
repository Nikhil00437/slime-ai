#include "ContentCache.h"

#include <limits>
#include <stdexcept>

#include "ContentCacheIndexedDB.h"

namespace slime::search {

namespace {
int64_t defaultNow() { return slime::time::nowMs(); }
} // namespace

InMemoryContentCache::InMemoryContentCache(ContentCacheOptions options)
    : ttlMs_(options.ttlMs.value_or(DEFAULT_TTL_MS)),
      maxEntries_(options.maxEntries.value_or(DEFAULT_MAX_ENTRIES)),
      now_(options.now ? options.now : &defaultNow) {
    if (ttlMs_ < 1) {
        throw std::invalid_argument(
            "InMemoryContentCache: ttlMs must be >= 1, got " +
            std::to_string(ttlMs_));
    }
    if (maxEntries_ < 1) {
        throw std::invalid_argument(
            "InMemoryContentCache: maxEntries must be >= 1, got " +
            std::to_string(maxEntries_));
    }
}

std::optional<CachedContent> InMemoryContentCache::get(const std::string& url) {
    auto it = store_.find(url);
    if (it == store_.end()) {
        missesCount_ += 1;
        return std::nullopt;
    }
    if (now_() >= it->second.expiresAt) {
        // Lazy eviction: drop the expired entry now so future calls
        // don't see it.
        store_.erase(it);
        missesCount_ += 1;
        return std::nullopt;
    }
    hitsCount_ += 1;
    return it->second;
}

void InMemoryContentCache::set(const std::string& url, const std::string& body,
                               std::optional<std::string> contentType,
                               std::optional<int64_t> ttlMs) {
    const int64_t fetchedAt = now_();
    const int64_t effectiveTtl = ttlMs.value_or(ttlMs_);
    if (effectiveTtl < 1) {
        throw std::invalid_argument(
            "InMemoryContentCache: set() ttlMs must be >= 1, got " +
            std::to_string(effectiveTtl));
    }
    CachedContent entry;
    entry.url = url;
    entry.body = body;
    entry.contentType = std::move(contentType);
    entry.fetchedAt = fetchedAt;
    entry.expiresAt = fetchedAt + effectiveTtl;
    store_[url] = std::move(entry);
    evictIfFull();
}

void InMemoryContentCache::remove(const std::string& url) {
    store_.erase(url);
}

void InMemoryContentCache::clear() { store_.clear(); }

int64_t InMemoryContentCache::size() {
    return static_cast<int64_t>(store_.size());
}

CacheMetrics InMemoryContentCache::metrics() const {
    return CacheMetrics{hitsCount_, missesCount_, evictionsCount_};
}

int64_t InMemoryContentCache::cleanup() {
    const int64_t current = now_();
    int64_t removed = 0;
    for (auto it = store_.begin(); it != store_.end();) {
        if (current >= it->second.expiresAt) {
            it = store_.erase(it);
            removed += 1;
        } else {
            ++it;
        }
    }
    evictionsCount_ += removed;
    return removed;
}

void InMemoryContentCache::evictIfFull() {
    if (static_cast<int64_t>(store_.size()) <= maxEntries_) return;
    // Find the oldest entry by fetchedAt (absolute oldest, so we scan).
    std::string oldestKey;
    int64_t oldestAt = std::numeric_limits<int64_t>::max();
    for (const auto& [key, entry] : store_) {
        if (entry.fetchedAt < oldestAt) {
            oldestAt = entry.fetchedAt;
            oldestKey = key;
        }
    }
    if (!oldestKey.empty()) {
        store_.erase(oldestKey);
        evictionsCount_ += 1;
    }
}

std::unique_ptr<ContentCache> createContentCache(const std::string& backend) {
    if (backend == "memory") {
        return std::make_unique<InMemoryContentCache>();
    }
    // "indexeddb": the C++ environment always has LocalStorage (the
    // IndexedDB stand-in), so no fallback to the in-memory cache is
    // needed here.
    return std::make_unique<IndexedDBContentCache>();
}

} // namespace slime::search
