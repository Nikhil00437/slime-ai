#define SLIME_TEST_MAIN
#include "TestFramework.h"

#include <nlohmann/json.hpp>

#include "CryptoUtils.h"
#include "AppPaths.h"
#include "FileSystem.h"
#include "JsonUtils.h"
#include "LocalStorage.h"
#include "StringUtils.h"
#include "TimeUtils.h"
#include "Types.h"
#include "Uuid.h"

using namespace slime;

SLIME_TEST("core.string", "utf8/wide roundtrip") {
    std::string s = "slime \xE2\x9C\x93 caf\xC3\xA9";
    EXPECT_EQ(util::toUtf8(util::toWide(s)), s);
}

SLIME_TEST("core.string", "split/join/trim") {
    auto parts = util::split("a,b,c", ',');
    EXPECT_EQ(parts.size(), (size_t)3);
    EXPECT_EQ(util::join(parts, "-"), "a-b-c");
    EXPECT_EQ(util::trim("  hi  "), "hi");
    EXPECT_TRUE(util::startsWith("slime-ai", "slime"));
    EXPECT_TRUE(util::endsWith("slime-ai", "ai"));
}

SLIME_TEST("core.time", "iso8601 roundtrip") {
    int64_t now = slime::time::nowMs();
    int64_t parsed = slime::time::fromIso8601(slime::time::toIso8601(now));
    EXPECT_NEAR((double)parsed, (double)now, 2.0);
}

SLIME_TEST("core.uuid", "uuid4 shape") {
    auto id = util::uuid4();
    EXPECT_EQ(id.size(), (size_t)36);
    EXPECT_EQ(id[14], '4');
}

SLIME_TEST("core.crypto", "base64 roundtrip + sha256") {
    std::string data = "hello slime";
    EXPECT_EQ(crypto::base64Encode(data), "aGVsbG8gc2xpbWU=");
    EXPECT_EQ(crypto::base64Decode("aGVsbG8gc2xpbWU="), data);
    EXPECT_EQ(crypto::sha256Hex("abc"),
              "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
}

SLIME_TEST("core.types", "conversation json roundtrip") {
    ChatMessage m;
    m.id = "m1";
    m.role = "user";
    m.content = "hi";
    m.model = "llama3";
    m.provider = "ollama";
    m.timestamp = 1234;
    m.isStreaming = false;
    Conversation c;
    c.id = "c1";
    c.title = "test";
    c.messages.push_back(m);
    c.createdAt = 1000;
    c.updatedAt = 2000;
    c.modelId = "llama3";
    c.provider = "ollama";
    c.isPinned = true;
    Json j = c;
    Conversation c2 = j.get<Conversation>();
    EXPECT_EQ(c2.id, "c1");
    EXPECT_EQ(c2.messages.size(), (size_t)1);
    EXPECT_EQ(c2.messages[0].content, "hi");
    EXPECT_TRUE(c2.isPinned.value_or(false));
}

SLIME_TEST("core.types", "defaults + tool ranks") {
    AppSettings s = defaultSettings();
    EXPECT_NEAR(s.temperature, 0.7, 1e-9);
    EXPECT_EQ(s.loopConfig.maxIterations, (int64_t)10);
    EXPECT_EQ(getToolRankFromLevel(9), "legendary");
    EXPECT_EQ(getToolRankFromLevel(5), "expert");
    EXPECT_EQ(getToolRankFromLevel(1), "basic");
    EXPECT_EQ(getToolNextLevelThreshold(0), (int64_t)0);
    EXPECT_EQ(getToolNextLevelThreshold(3), (int64_t)50);
    EXPECT_EQ(toolSettingsTable().size(), (size_t)21);
    EXPECT_EQ(personalityPresets().size(), (size_t)8);
    EXPECT_EQ(defaultProviders().size(), (size_t)9);
    EXPECT_EQ(autoModel().id, "auto");
}

SLIME_TEST("core.storage", "localStorage persists to file") {
    storage::LocalStorage store("core-smoke-test");
    store.clear();
    store.setItem("k", "v");
    store.setJson("j", Json{{"n", 42}});
    storage::LocalStorage reloaded("core-smoke-test");
    reloaded.reload();
    EXPECT_EQ(reloaded.getItem("k"), "v");
    auto jv = reloaded.getJson("j");
    EXPECT_TRUE(jv.has_value());
    EXPECT_EQ((*jv)["n"], 42);
    reloaded.clear();
}

SLIME_TEST("core.fs", "write/read/list roundtrip") {
    std::string dir =
        paths::join(paths::appDataDir(), "core-smoke-fs/nested");
    EXPECT_TRUE(fs::makeDirs(dir));
    std::string file = fs::joinPath(dir, "a.txt");
    EXPECT_TRUE(fs::writeFile(file, "data"));
    EXPECT_EQ(fs::readFile(file).value_or(""), "data");
    auto entries = fs::listDir(fs::dirName(file));
    EXPECT_EQ(entries.size(), (size_t)1);
    EXPECT_EQ(entries[0].name, "a.txt");
    fs::removePath(fs::joinPath(paths::appDataDir(), "core-smoke-fs"));
}

SLIME_TEST("core.json", "tolerant accessors") {
    Json j = Json::parse(R"({"a":1,"b":null,"c":"x"})");
    EXPECT_EQ(json::getOr(j, "a", 0), 1);
    EXPECT_EQ(json::getOr(j, "missing", 7), 7);
    EXPECT_FALSE(json::getOpt<std::string>(j, "b").has_value());
    EXPECT_EQ(json::getOpt<std::string>(j, "c").value(), "x");
    EXPECT_TRUE(json::parse("not json") == std::nullopt);
}
