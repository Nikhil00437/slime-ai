// Port of src/api/search/contentCacheIndexedDB.ts — persistent
// implementation of ContentCache.
//
// PLATFORM MAPPING (IndexedDB -> slime::storage::LocalStorage):
//   - TS database `slime-ai-content-cache` (version 1) -> one
//     LocalStorage scope (a JSON file <SLIME_DATA_DIR or APPDATA>/storage/
//     <dbName>.json). The `dbName` constructor argument selects the
//     scope, mirroring per-test databases in the TS suite.
//   - Object store `entries` (keyPath `url`) -> the scope's key/value
//     object; each key is a URL, each value a JSON row
//     {url, body, contentType, fetchedAt, expiresAt}.
//   - Index `by_fetchedAt` / `by_expiresAt` -> in-memory scans over the
//     rows (the row counts are small; no separate index structures).
//   - IndexedDB async transactions -> synchronous LocalStorage calls.
//     The TS "db open failed" fallbacks (return null / 0) therefore never
//     trigger; they are gone.
//
// Semantics preserved exactly: lazy expiry on `get()`, LRU eviction on
// `set()` evicting (count - maxEntries) oldest rows by fetchedAt,
// in-memory hit/miss/eviction counters, and `cleanup()` sweeping rows
// with expiresAt <= now.
#pragma once

#include <memory>
#include <string>

#include "ContentCache.h"
#include "LocalStorage.h"

namespace slime::search {

class IndexedDBContentCache : public ContentCache {
public:
    explicit IndexedDBContentCache(ContentCacheOptions options = {},
                                   std::string dbName = DB_NAME);

    std::optional<CachedContent> get(const std::string& url) override;
    void set(const std::string& url, const std::string& body,
             std::optional<std::string> contentType = std::nullopt,
             std::optional<int64_t> ttlMs = std::nullopt) override;
    void remove(const std::string& url) override;
    void clear() override;
    int64_t size() override;
    CacheMetrics metrics() const override;
    int64_t cleanup() override;

    static constexpr const char* DB_NAME = "slime-ai-content-cache";

private:
    // Raw row shape stored per URL. Mirrors CachedContent / TS ContentRow.
    struct ContentRow {
        std::string url;
        std::string body;
        std::optional<std::string> contentType;
        int64_t fetchedAt = 0;
        int64_t expiresAt = 0;
    };

    std::optional<ContentRow> readRow(const std::string& url);
    void writeRow(const ContentRow& row);
    void evictIfFull();

    storage::LocalStorage store_;
    int64_t ttlMs_;
    int64_t maxEntries_;
    NowFn now_;
    int64_t hitsCount_ = 0;
    int64_t missesCount_ = 0;
    int64_t evictionsCount_ = 0;
};

} // namespace slime::search
