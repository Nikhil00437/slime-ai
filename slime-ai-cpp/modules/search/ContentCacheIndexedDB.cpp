#include "ContentCacheIndexedDB.h"

#include <algorithm>
#include <stdexcept>
#include <utility>
#include <vector>

#include "JsonUtils.h"

namespace slime::search {

namespace {
int64_t defaultNow() { return slime::time::nowMs(); }
} // namespace

IndexedDBContentCache::IndexedDBContentCache(ContentCacheOptions options,
                                             std::string dbName)
    : store_(std::move(dbName)),
      ttlMs_(options.ttlMs.value_or(DEFAULT_TTL_MS)),
      maxEntries_(options.maxEntries.value_or(DEFAULT_MAX_ENTRIES)),
      now_(options.now ? options.now : &defaultNow) {
    if (ttlMs_ < 1) {
        throw std::invalid_argument(
            "IndexedDBContentCache: ttlMs must be >= 1, got " +
            std::to_string(ttlMs_));
    }
    if (maxEntries_ < 1) {
        throw std::invalid_argument(
            "IndexedDBContentCache: maxEntries must be >= 1, got " +
            std::to_string(maxEntries_));
    }
}

std::optional<IndexedDBContentCache::ContentRow>
IndexedDBContentCache::readRow(const std::string& url) {
    auto j = store_.getJson(url);
    if (!j || !j->is_object()) return std::nullopt;
    ContentRow row;
    row.url = json::getOr<std::string>(*j, "url", "");
    row.body = json::getOr<std::string>(*j, "body", "");
    row.contentType = json::getOpt<std::string>(*j, "contentType");
    row.fetchedAt = json::getOr<int64_t>(*j, "fetchedAt", 0);
    row.expiresAt = json::getOr<int64_t>(*j, "expiresAt", 0);
    return row;
}

void IndexedDBContentCache::writeRow(const ContentRow& row) {
    Json j;
    j["url"] = row.url;
    j["body"] = row.body;
    if (row.contentType) j["contentType"] = *row.contentType;
    j["fetchedAt"] = row.fetchedAt;
    j["expiresAt"] = row.expiresAt;
    store_.setJson(row.url, j);
}

std::optional<CachedContent> IndexedDBContentCache::get(const std::string& url) {
    auto row = readRow(url);
    if (!row) {
        missesCount_ += 1;
        return std::nullopt;
    }
    if (now_() >= row->expiresAt) {
        // Lazy eviction: remove the stale row (best-effort follow-up tx).
        remove(url);
        missesCount_ += 1;
        return std::nullopt;
    }
    hitsCount_ += 1;
    CachedContent out;
    out.url = row->url;
    out.body = row->body;
    out.contentType = row->contentType;
    out.fetchedAt = row->fetchedAt;
    out.expiresAt = row->expiresAt;
    return out;
}

void IndexedDBContentCache::set(const std::string& url, const std::string& body,
                                std::optional<std::string> contentType,
                                std::optional<int64_t> ttlMs) {
    const int64_t effectiveTtl = ttlMs.value_or(ttlMs_);
    if (effectiveTtl < 1) {
        throw std::invalid_argument(
            "IndexedDBContentCache: set() ttlMs must be >= 1, got " +
            std::to_string(effectiveTtl));
    }
    const int64_t fetchedAt = now_();
    ContentRow row;
    row.url = url;
    row.body = body;
    row.contentType = std::move(contentType);
    row.fetchedAt = fetchedAt;
    row.expiresAt = fetchedAt + effectiveTtl;
    writeRow(row);
    // LRU eviction: best-effort, run after the put. Failures never fail
    // the set() call.
    evictIfFull();
}

void IndexedDBContentCache::remove(const std::string& url) {
    store_.removeItem(url);
}

void IndexedDBContentCache::clear() { store_.clear(); }

int64_t IndexedDBContentCache::size() { return (int64_t)store_.length(); }

CacheMetrics IndexedDBContentCache::metrics() const {
    return CacheMetrics{hitsCount_, missesCount_, evictionsCount_};
}

int64_t IndexedDBContentCache::cleanup() {
    const int64_t current = now_();
    std::vector<std::string> toDelete;
    for (const auto& key : store_.keys()) {
        auto row = readRow(key);
        if (row && current >= row->expiresAt) toDelete.push_back(key);
    }
    if (toDelete.empty()) return 0;
    for (const auto& url : toDelete) store_.removeItem(url);
    evictionsCount_ += (int64_t)toDelete.size();
    return (int64_t)toDelete.size();
}

void IndexedDBContentCache::evictIfFull() {
    const int64_t count = (int64_t)store_.length();
    if (count <= maxEntries_) return;
    // Find the oldest by fetchedAt; delete (count - maxEntries) rows to
    // get back to the cap.
    const int64_t excess = count - maxEntries_;
    std::vector<std::pair<int64_t, std::string>> byFetchedAt; // (fetchedAt, url)
    for (const auto& key : store_.keys()) {
        auto row = readRow(key);
        if (row) byFetchedAt.emplace_back(row->fetchedAt, key);
    }
    std::sort(byFetchedAt.begin(), byFetchedAt.end());
    std::vector<std::string> oldest;
    for (size_t i = 0; i < byFetchedAt.size() &&
                       (int64_t)oldest.size() < excess; ++i) {
        oldest.push_back(byFetchedAt[i].second);
    }
    if (oldest.empty()) return;
    for (const auto& url : oldest) store_.removeItem(url);
    evictionsCount_ += (int64_t)oldest.size();
}

} // namespace slime::search
