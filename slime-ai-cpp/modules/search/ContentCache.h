// Port of src/api/search/contentCache.ts — TTL cache for fetched page
// content. Entries carry their own `expiresAt` so eviction is lazy on
// `get()` plus an explicit `cleanup()` sweep; when the cache is full the
// oldest entry by `fetchedAt` is evicted (LRU).
//
// TS mapping notes:
//   - `Promise<T>` returns -> synchronous calls (the IndexedDB backend in
//     TS was async only because IndexedDB is; the logic is identical).
//   - `ContentCache` interface -> abstract class.
//   - `delete(url)` -> `remove(url)` (`delete` is a C++ keyword).
//   - `CachedContent | null` -> std::optional<CachedContent>.
//   - The IndexedDB production adapter lives in ContentCacheIndexedDB.h,
//     backed by slime::storage::LocalStorage.
#pragma once

#include <cstdint>
#include <functional>
#include <memory>
#include <optional>
#include <string>
#include <unordered_map>

#include "TimeUtils.h"

namespace slime::search {

/** Default time-to-live for a cache entry. Matches Odysseus (2 hours). */
inline constexpr int64_t DEFAULT_TTL_MS = 2 * 60 * 60 * 1000;

/** Default maximum number of entries before LRU eviction kicks in. */
inline constexpr int64_t DEFAULT_MAX_ENTRIES = 1000;

/**
 * A single cache entry. `expiresAt` is precomputed at `set()` time
 * so `get()` does not need to know the cache's current TTL to
 * decide freshness.
 */
struct CachedContent {
    std::string url;
    std::string body;
    std::optional<std::string> contentType;
    int64_t fetchedAt = 0;
    int64_t expiresAt = 0;
};

/**
 * Read-only view of cache health. `evictions` counts both LRU and
 * expired-cleanup removals, matching Odysseus's `cache_metrics` shape.
 */
struct CacheMetrics {
    int64_t hits = 0;
    int64_t misses = 0;
    int64_t evictions = 0;
    bool operator==(const CacheMetrics&) const = default;
};

/** Injected clock (`options.now` in TS) so tests advance time without sleeping. */
using NowFn = std::function<int64_t()>;

/** Configuration for the cache; all fields optional (`ContentCacheOptions`). */
struct ContentCacheOptions {
    std::optional<int64_t> ttlMs;
    std::optional<int64_t> maxEntries;
    NowFn now; // empty -> slime::time::nowMs
};

/**
 * The seam between the cache's pure logic and its storage backend.
 * Adapters (InMemory, IndexedDB/LocalStorage, ...) implement this
 * interface.
 */
class ContentCache {
public:
    virtual ~ContentCache() = default;

    /** Returns the entry if it exists and is not expired; nullopt otherwise. */
    virtual std::optional<CachedContent> get(const std::string& url) = 0;

    /** Stores `body` for `url`, overwriting any existing entry. */
    virtual void set(const std::string& url, const std::string& body,
                     std::optional<std::string> contentType = std::nullopt,
                     std::optional<int64_t> ttlMs = std::nullopt) = 0;

    /** Removes the entry for `url`. No-op if it does not exist. (TS: delete) */
    virtual void remove(const std::string& url) = 0;

    /** Removes all entries. */
    virtual void clear() = 0;

    /** Returns the current number of entries (may include expired ones). */
    virtual int64_t size() = 0;

    /** Returns a snapshot of the cache's hit/miss/eviction counters. */
    virtual CacheMetrics metrics() const = 0;

    /** Sweeps expired entries and returns the number of evictions. */
    virtual int64_t cleanup() = 0;
};

/**
 * Pure in-process cache. Used in tests and as a fallback in
 * environments without persistent storage.
 * Throws std::invalid_argument for ttlMs < 1 / maxEntries < 1 (TS throws
 * Error with the same conditions).
 */
class InMemoryContentCache : public ContentCache {
public:
    explicit InMemoryContentCache(ContentCacheOptions options = {});

    std::optional<CachedContent> get(const std::string& url) override;
    void set(const std::string& url, const std::string& body,
             std::optional<std::string> contentType = std::nullopt,
             std::optional<int64_t> ttlMs = std::nullopt) override;
    void remove(const std::string& url) override;
    void clear() override;
    int64_t size() override;
    CacheMetrics metrics() const override;
    int64_t cleanup() override;

private:
    void evictIfFull();

    std::unordered_map<std::string, CachedContent> store_;
    int64_t ttlMs_;
    int64_t maxEntries_;
    NowFn now_;
    int64_t hitsCount_ = 0;
    int64_t missesCount_ = 0;
    int64_t evictionsCount_ = 0;
};

/**
 * Factory: returns a ContentCache backed by the requested storage.
 * `createContentCache("memory")` -> InMemoryContentCache;
 * `createContentCache("indexeddb")` (default) -> IndexedDBContentCache
 * ported onto slime::storage::LocalStorage, which is always available in
 * the native app (the TS fallback to memory only existed for environments
 * without `indexedDB`, e.g. jsdom).
 */
std::unique_ptr<ContentCache> createContentCache(
    const std::string& backend = "indexeddb");

} // namespace slime::search
