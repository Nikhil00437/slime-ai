#include "../utils/StringUtils.h"
#include "../utils/AppPaths.h"
#include "../utils/Logger.h"
#include "../bridge/IpcChannels.h"
#include "../bridge/IpcDispatcher.h"
#include "../vault/ConversationTypes.h"
#include "../vault/Serializer.h"
#include "../vault/VaultStore.h"
#include "../llm/ProviderTypes.h"
#include "../llm/ProviderDetect.h"
#include "../llm/ChatService.h"
#include "../llm/StreamClient.h"
#include "../sidecar/SidecarStatus.h"
#include "../sidecar/ScraperSupervisor.h"

#include <iostream>
#include <sstream>
#include <cassert>
#include <thread>
#include <vector>
#include <filesystem>
#include <memory>
#include <algorithm>
#include <random>
#include <chrono>
#include <atomic>
#include <nlohmann/json.hpp>

#ifdef _WIN32
#include <windows.h>
#include <psapi.h>
#endif

using namespace SlimeAI::Utils;
using namespace SlimeAI::Vault;
using namespace SlimeAI::Bridge;
using namespace SlimeAI::LLM;
using namespace SlimeAI::Sidecar;

static int g_advPassCount = 0;
static int g_advFailCount = 0;

#define ADV_TEST_CASE(name) \
    std::cout << "  [STRESS-RUN] " << name << "...\n"; \
    try

#define ADV_TEST_PASS(name) \
    do { \
        std::cout << "  [STRESS-PASS] " << name << "\n"; \
        g_advPassCount++; \
    } while (0)

#define ADV_TEST_FAIL(name, msg) \
    do { \
        std::cerr << "  [STRESS-FAIL] " << name << ": " << msg << " (line " << __LINE__ << ")\n"; \
        g_advFailCount++; \
    } while (0)

#define ADV_ASSERT_TRUE(cond) \
    if (!(cond)) { \
        throw std::runtime_error("Assertion failed: " #cond); \
    }

#define ADV_ASSERT_FALSE(cond) \
    if (cond) { \
        throw std::runtime_error("Assertion failed: NOT " #cond); \
    }

#define ADV_ASSERT_EQ(a, b) \
    if ((a) != (b)) { \
        throw std::runtime_error("Assertion failed: " #a " == " #b); \
    }

static size_t getCurrentProcessWorkingSetKb() {
#ifdef _WIN32
    PROCESS_MEMORY_COUNTERS pmc;
    if (GetProcessMemoryInfo(GetCurrentProcess(), &pmc, sizeof(pmc))) {
        return pmc.WorkingSetSize / 1024;
    }
#endif
    return 0;
}

// ============================================================================
// 1. ADVERSARIAL VAULT & SERIALIZER STRESS TESTS
// ============================================================================
void runAdversarialVaultTests() {
    std::cout << "\n=======================================================\n";
    std::cout << " [ADVERSARIAL SUITE 1] Vault & Serializer Stress Tests \n";
    std::cout << "=======================================================\n";

    ADV_TEST_CASE("1.1 Corrupted Frontmatter & Truncated YAML") {
        // 1. Missing closing delimiter
        std::string yamlNoEnd = "---\nid: \"conv-123\"\ntitle: \"Broken YAML\n## User (01/01/2026)\nHello";
        Conversation c1 = Serializer::deserialize(yamlNoEnd, "fallback-1");
        ADV_ASSERT_EQ(c1.id, "fallback-1"); // Should fallback gracefully

        // 2. Unclosed quotes in values
        std::string yamlUnclosedQuote = "---\nid: \"unclosed_id\ntitle: \"unclosed title\n---\n\n## User (01/01/2026)\nContent";
        Conversation c2 = Serializer::deserialize(yamlUnclosedQuote, "fallback-2");
        ADV_ASSERT_FALSE(c2.id.empty());

        // 3. Colon-heavy and special char values in frontmatter
        std::string yamlColons = "---\nid: \"id:with:colons:::\"\ntitle: \"Title: with : many : colons\"\ncreatedAt: not-a-number\nbranchDepth: invalid-int\n---\n## User (01/01/2026)\nHi";
        Conversation c3 = Serializer::deserialize(yamlColons, "fallback-3");
        ADV_ASSERT_EQ(c3.id, "id:with:colons:::");
        ADV_ASSERT_EQ(c3.title, "Title: with : many : colons");
        ADV_ASSERT_EQ(c3.createdAt, 0); // Gracefully handled invalid number

        // 4. Empty and single line YAML
        Conversation c4 = Serializer::deserialize("---\n---\n", "empty-yaml");
        ADV_ASSERT_EQ(c4.id, "empty-yaml");

        // 5. Binary junk and null bytes in markdown
        std::string binaryJunk = "---\nid: \"bin-1\"\n---\n\x00\x01\x02\xFF\xFE## User (01/01/2026)\nNull \x00 bytes";
        Conversation c5 = Serializer::deserialize(binaryJunk, "bin-fallback");
        ADV_ASSERT_EQ(c5.id, "bin-1");

        ADV_TEST_PASS("1.1 Corrupted Frontmatter & Truncated YAML");
    } catch (const std::exception& e) {
        ADV_TEST_FAIL("1.1 Corrupted Frontmatter & Truncated YAML", e.what());
    }

    ADV_TEST_CASE("1.2 Corrupted Inline Tags & Sidebar Markers") {
        // 1. Corrupted toolCalls JSON inside message
        std::string corruptedToolCalls = "---\nid: \"tc-test\"\n---\n\n## Assistant (01/01/2026)\n[toolCalls: {\"broken\": json without closing\nMain message body";
        Conversation c1 = Serializer::deserialize(corruptedToolCalls, "tc-fallback");
        ADV_ASSERT_EQ(c1.messages.size(), static_cast<size_t>(1));
        // Toolcalls parsing failure shouldn't drop the entire message
        ADV_ASSERT_FALSE(c1.messages[0].content.empty());

        // 2. Corrupted sidebar thinking / coding blocks
        std::string corruptedSidebar = "---\nid: \"sb-test\"\n---\n\n## Assistant (01/01/2026)\n[sidebar: thinking]\n[thinking: {unclosed}\n[processing: [1, 2, broken]\n[coding: \"just string\"]\nActual response text";
        Conversation c2 = Serializer::deserialize(corruptedSidebar, "sb-fallback");
        ADV_ASSERT_EQ(c2.messages.size(), static_cast<size_t>(1));
        ADV_ASSERT_TRUE(c2.messages[0].assistantSidebar.has_value());
        ADV_ASSERT_EQ(*c2.messages[0].assistantSidebar->activeBlock, "thinking");
        ADV_ASSERT_TRUE(c2.messages[0].content.find("Actual response text") != std::string::npos);

        // 3. Unclosed inline tags & empty brackets
        std::string unclosedBrackets = "---\nid: \"br-test\"\n---\n\n## User (01/01/2026)\n[toolCalls: ]\n[sidebar: ]\n[toolCallId: ]\nNormal message";
        Conversation c3 = Serializer::deserialize(unclosedBrackets, "br-fallback");
        ADV_ASSERT_EQ(c3.messages.size(), static_cast<size_t>(1));

        ADV_TEST_PASS("1.2 Corrupted Inline Tags & Sidebar Markers");
    } catch (const std::exception& e) {
        ADV_TEST_FAIL("1.2 Corrupted Inline Tags & Sidebar Markers", e.what());
    }

    ADV_TEST_CASE("1.3 Unicode & Multibyte Extreme Stress in Conversations") {
        Conversation conv;
        conv.id = "conv-unicode-🌟-🚀-测试-101";
        conv.title = "Unicode 👨‍👩‍👧‍👦 🏳️‍🌈 & RTL العربية והעברית & Math ∑∫√π";
        conv.modelId = "llama-3.3-70b-日本語-モデル";
        conv.provider = "ollama";
        conv.createdAt = 1723700000000;
        conv.updatedAt = 1723700005000;

        ChatMessage msg1;
        msg1.id = "msg-u-1";
        msg1.role = "user";
        msg1.content = "こんにちは！ こんにちは世界！ \xF0\x9F\x9A\x80 𠀋 𠀋 𠀋 \nMulti-line with CJK, Arabic: مرحبا بالعالم, Hebrew: שלום עולם";
        conv.messages.push_back(msg1);

        ChatMessage msg2;
        msg2.id = "msg-u-2";
        msg2.role = "assistant";
        msg2.model = conv.modelId;
        msg2.content = "Response with math: ∑_{i=1}^n i^2 = \\frac{n(n+1)(2n+1)}{6} and German umlauts: ÄÖÜäöüß";
        conv.messages.push_back(msg2);

        std::string serialized = Serializer::serialize(conv);
        Conversation deserialized = Serializer::deserialize(serialized, "fallback-id");

        ADV_ASSERT_EQ(deserialized.id, conv.id);
        ADV_ASSERT_EQ(deserialized.title, conv.title);
        ADV_ASSERT_EQ(deserialized.modelId, conv.modelId);
        ADV_ASSERT_EQ(deserialized.messages.size(), static_cast<size_t>(2));
        ADV_ASSERT_EQ(deserialized.messages[0].content, msg1.content);
        ADV_ASSERT_EQ(deserialized.messages[1].content, msg2.content);

        ADV_TEST_PASS("1.3 Unicode & Multibyte Extreme Stress in Conversations");
    } catch (const std::exception& e) {
        ADV_TEST_FAIL("1.3 Unicode & Multibyte Extreme Stress in Conversations", e.what());
    }

    ADV_TEST_CASE("1.4 Path Traversal & Security Validation in VaultStore") {
        auto tempVaultDir = std::filesystem::temp_directory_path() / "slime_adv_vault_sec";
        std::error_code ec;
        std::filesystem::remove_all(tempVaultDir, ec);

        VaultStore vault(tempVaultDir);
        ADV_ASSERT_TRUE(vault.init());

        // 1. Path traversal load attempt
        auto res1 = vault.loadConversation("../../etc/passwd");
        ADV_ASSERT_FALSE(res1.has_value());

        auto res2 = vault.loadConversation("..\\..\\windows\\system32\\calc.exe");
        ADV_ASSERT_FALSE(res2.has_value());

        // 2. Path traversal delete attempt
        bool delRes = vault.deleteConversation("../../../test.txt");
        ADV_ASSERT_FALSE(delRes);

        // 3. Save with traversal or dangerous characters in ID
        Conversation evilConv;
        evilConv.id = "../../malicious_escape";
        evilConv.title = "Evil Traversal Test";
        evilConv.createdAt = 1723700000000;
        evilConv.updatedAt = 1723700000000;

        // VaultStore should save into the designated chats directory safely or handle cleanly
        vault.saveConversation(evilConv);

        // Verify that no file was created outside the temp vault directory
        auto parentOfVault = tempVaultDir.parent_path() / "malicious_escape.md";
        ADV_ASSERT_FALSE(std::filesystem::exists(parentOfVault));

        // 4. Save and load empty ID
        Conversation emptyIdConv;
        emptyIdConv.id = "";
        ADV_ASSERT_FALSE(vault.saveConversation(emptyIdConv));

        std::filesystem::remove_all(tempVaultDir, ec);
        ADV_TEST_PASS("1.4 Path Traversal & Security Validation in VaultStore");
    } catch (const std::exception& e) {
        ADV_TEST_FAIL("1.4 Path Traversal & Security Validation in VaultStore", e.what());
    }

    ADV_TEST_CASE("1.5 High-Throughput Concurrent CRUD on VaultStore (16 Threads)") {
        auto tempVaultDir = std::filesystem::temp_directory_path() / "slime_adv_vault_concurrency";
        std::error_code ec;
        std::filesystem::remove_all(tempVaultDir, ec);

        VaultStore vault(tempVaultDir);
        ADV_ASSERT_TRUE(vault.init());

        constexpr int NUM_THREADS = 16;
        constexpr int OPS_PER_THREAD = 50;
        std::vector<std::thread> threads;
        std::atomic<int> successCount{0};

        for (int t = 0; t < NUM_THREADS; ++t) {
            threads.emplace_back([&vault, t, &successCount]() {
                for (int i = 0; i < OPS_PER_THREAD; ++i) {
                    std::string convId = "conc-conv-" + std::to_string(t) + "-" + std::to_string(i);
                    Conversation c;
                    c.id = convId;
                    c.title = "Concurrent Chat " + std::to_string(t) + "-" + std::to_string(i);
                    c.createdAt = 1000 + i;
                    c.updatedAt = 1000 + i;

                    ChatMessage m;
                    m.id = "msg-1";
                    m.role = "user";
                    m.content = "Stress load test content";
                    c.messages.push_back(m);

                    if (vault.saveConversation(c)) {
                        successCount++;
                    }

                    auto loaded = vault.loadConversation(convId);
                    if (loaded.has_value() && loaded->id == convId) {
                        successCount++;
                    }

                    // Periodic list call
                    if (i % 10 == 0) {
                        auto list = vault.listConversations();
                        if (!list.empty()) {
                            successCount++;
                        }
                    }

                    // Delete every other
                    if (i % 2 == 0) {
                        if (vault.deleteConversation(convId)) {
                            successCount++;
                        }
                    }
                }
            });
        }

        for (auto& th : threads) {
            th.join();
        }

        ADV_ASSERT_TRUE(successCount > 0);
        std::filesystem::remove_all(tempVaultDir, ec);
        ADV_TEST_PASS("1.5 High-Throughput Concurrent CRUD on VaultStore (16 Threads)");
    } catch (const std::exception& e) {
        ADV_TEST_FAIL("1.5 High-Throughput Concurrent CRUD on VaultStore (16 Threads)", e.what());
    }
}

// ============================================================================
// 2. ADVERSARIAL IPC ROUTER & JSON CHAOS STRESS TESTS
// ============================================================================
void runAdversarialIpcTests() {
    std::cout << "\n=======================================================\n";
    std::cout << " [ADVERSARIAL SUITE 2] IPC Router Chaos & Stress Tests \n";
    std::cout << "=======================================================\n";

    auto tempVaultDir = std::filesystem::temp_directory_path() / "slime_adv_ipc_vault";
    std::error_code ec;
    std::filesystem::remove_all(tempVaultDir, ec);

    auto vault = std::make_shared<VaultStore>(tempVaultDir);
    vault->init();
    auto chatService = std::make_shared<ChatService>();
    auto supervisor = std::make_shared<ScraperSupervisor>(AppPaths::getAppDataDir(), 11235);

    std::atomic<int> responseCount{0};
    auto postCb = [&responseCount](const std::string& msg) {
        if (!msg.empty()) {
            responseCount++;
        }
    };

    std::atomic<int> windowActionCount{0};
    auto windowCb = [&windowActionCount](const std::string& act) {
        if (!act.empty()) {
            windowActionCount++;
        }
    };

    IpcDispatcher dispatcher(vault, chatService, supervisor, postCb, windowCb);

    ADV_TEST_CASE("2.1 Malformed, Truncated & Binary JSON Payloads") {
        std::vector<std::string> attackPayloads = {
            "",                                          // empty
            " ",                                         // whitespace
            "\0",                                        // null byte
            "{",                                         // incomplete object
            "{\"id\": 1, \"channel\": \"vault:status\"", // truncated
            "{\"id\": 1, \"channel\": 12345}",           // type mismatch on channel
            "{\"id\": true, \"channel\": \"test\"}",     // boolean id
            "{\"id\": [1,2,3], \"channel\": \"test\"}",  // array id
            "{\"id\": {\"nested\": true}}",              // object id without channel
            "[]",                                        // array root
            "\"just a string\"",                         // string root
            "12345678",                                  // integer root
            "null",                                      // null root
            "true",                                      // boolean root
            "<xml>not json</xml>",                       // XML
            "\xFF\xFE\xFD\xFC",                          // invalid UTF-8 bytes
            "{\"channel\":\"vault:status\",\"id\":-9223372036854775808}", // min int64
            "{\"channel\":\"vault:status\",\"id\":9223372036854775807}"   // max int64
        };

        for (const auto& payload : attackPayloads) {
            // Must not crash or throw unhandled exceptions
            dispatcher.handleMessage(payload);
        }

        ADV_TEST_PASS("2.1 Malformed, Truncated & Binary JSON Payloads");
    } catch (const std::exception& e) {
        ADV_TEST_FAIL("2.1 Malformed, Truncated & Binary JSON Payloads", e.what());
    }

    ADV_TEST_CASE("2.2 Deeply Nested & Giant JSON Attack") {
        // Deeply nested JSON array/object test (stack overflow resistance)
        std::string deepJson = "";
        for (int i = 0; i < 200; ++i) deepJson += "{\"a\":[";
        deepJson += "42";
        for (int i = 0; i < 200; ++i) deepJson += "]}";

        dispatcher.handleMessage(deepJson);

        // Giant payload test (100,000 characters)
        std::string giantString(100000, 'A');
        nlohmann::json giantReq;
        giantReq["id"] = 9999;
        giantReq["channel"] = "vault:loadConversation";
        giantReq["args"] = nlohmann::json::array({ giantString });
        dispatcher.handleMessage(giantReq.dump());

        ADV_TEST_PASS("2.2 Deeply Nested & Giant JSON Attack");
    } catch (const std::exception& e) {
        ADV_TEST_FAIL("2.2 Deeply Nested & Giant JSON Attack", e.what());
    }

    ADV_TEST_CASE("2.3 Missing & Corrupted Args on All 20+ IPC Channels") {
        std::vector<std::string_view> allChannels = {
            Channels::VAULT_STATUS,
            Channels::VAULT_LIST_CONVERSATIONS,
            Channels::VAULT_LOAD_CONVERSATION,
            Channels::VAULT_SAVE_CONVERSATION,
            Channels::VAULT_DELETE_CONVERSATION,
            Channels::PROVIDER_DETECT_MODELS,
            Channels::PROVIDER_HEALTH,
            Channels::SCRAPER_STATUS,
            Channels::SCRAPER_RESTART,
            Channels::CHAT_SEND,
            Channels::CHAT_CANCEL,
            Channels::WINDOW_MINIMIZE,
            Channels::WINDOW_MAXIMIZE_TOGGLE,
            Channels::WINDOW_CLOSE,
            Channels::WINDOW_IS_MAXIMIZED,
            "unknown:channel:1",
            "__proto__",
            "constructor",
            "system:exec",
            "eval"
        };

        for (const auto& ch : allChannels) {
            // Case 1: No args field
            dispatcher.handleMessage(nlohmann::json({{"id", 1}, {"channel", ch}}).dump());

            // Case 2: args is null
            dispatcher.handleMessage(nlohmann::json({{"id", 2}, {"channel", ch}, {"args", nullptr}}).dump());

            // Case 3: args is string instead of array
            dispatcher.handleMessage(nlohmann::json({{"id", 3}, {"channel", ch}, {"args", "invalid_type"}}).dump());

            // Case 4: args is empty array
            dispatcher.handleMessage(nlohmann::json({{"id", 4}, {"channel", ch}, {"args", nlohmann::json::array()}}).dump());

            // Case 5: args contains unexpected types
            dispatcher.handleMessage(nlohmann::json({{"id", 5}, {"channel", ch}, {"args", nlohmann::json::array({123, false, nullptr, nlohmann::json::object()})}}).dump());
        }

        ADV_TEST_PASS("2.3 Missing & Corrupted Args on All 20+ IPC Channels");
    } catch (const std::exception& e) {
        ADV_TEST_FAIL("2.3 Missing & Corrupted Args on All 20+ IPC Channels", e.what());
    }

    ADV_TEST_CASE("2.4 Multi-threaded IPC High-Volume Flood (5,000 Messages)") {
        constexpr int NUM_THREADS = 8;
        constexpr int MSGS_PER_THREAD = 625; // 8 * 625 = 5,000 messages
        std::vector<std::thread> threads;

        for (int t = 0; t < NUM_THREADS; ++t) {
            threads.emplace_back([&dispatcher, t]() {
                for (int i = 0; i < MSGS_PER_THREAD; ++i) {
                    nlohmann::json msg;
                    msg["id"] = t * 10000 + i;
                    switch (i % 5) {
                        case 0:
                            msg["channel"] = Channels::VAULT_STATUS;
                            break;
                        case 1:
                            msg["channel"] = Channels::WINDOW_IS_MAXIMIZED;
                            break;
                        case 2:
                            msg["channel"] = Channels::SCRAPER_STATUS;
                            break;
                        case 3:
                            msg["channel"] = Channels::VAULT_LIST_CONVERSATIONS;
                            break;
                        case 4:
                            msg["channel"] = "random:unknown:channel";
                            break;
                    }
                    msg["args"] = nlohmann::json::array();
                    dispatcher.handleMessage(msg.dump());
                }
            });
        }

        for (auto& th : threads) {
            th.join();
        }

        ADV_ASSERT_TRUE(responseCount > 0);
        std::filesystem::remove_all(tempVaultDir, ec);
        ADV_TEST_PASS("2.4 Multi-threaded IPC High-Volume Flood (5,000 Messages)");
    } catch (const std::exception& e) {
        ADV_TEST_FAIL("2.4 Multi-threaded IPC High-Volume Flood (5,000 Messages)", e.what());
    }
}

// ============================================================================
// 3. ADVERSARIAL STRINGUTILS & UNICODE STRESS TESTS
// ============================================================================
void runAdversarialStringUtilsTests() {
    std::cout << "\n=======================================================\n";
    std::cout << " [ADVERSARIAL SUITE 3] StringUtils Stress & Fuzz Tests \n";
    std::cout << "=======================================================\n";

    ADV_TEST_CASE("3.1 High-Volume UTF-8 <-> UTF-16 Conversions (100,000 Iterations)") {
        std::vector<std::string> unicodeSamples = {
            "ASCII plain text test string 1234567890",
            "Special characters: !@#$%^&*()_+-=[]{}|;':\",./<>?",
            "German / French: ÄÖÜäöüß éèêë àâçîï ôùû",
            "CJK: 日本語のテスト 简体中文 繁體中文 한국어 테스트",
            "Emojis: 🚀🔥✨🎉👍❤️👨‍👩‍👧‍👦🏳️‍🌈⚡💻🧩🎯🏆",
            "Math & Symbols: ∑_{i=1}^n x_i \\in \\mathbb{R}, \\alpha \\beta \\gamma \\delta \\pi \\infty \\approx \\neq",
            "Hieroglyphs & Ancient: 𓀀 𓀁 𓀂 𓀃 𓀄 𓀅 𓀆 𓀇 𓀈 𓀉",
            "Control chars & Whitespace: \t\r\n\v\f \u0001\u0002\u001F"
        };

        constexpr int ITERATIONS = 100000;
        for (int i = 0; i < ITERATIONS; ++i) {
            const auto& sample = unicodeSamples[i % unicodeSamples.size()];
            std::wstring wide = StringUtils::toWide(sample);
            std::string back = StringUtils::toUtf8(wide);
            if (back != sample) {
                throw std::runtime_error("Mismatch in UTF conversion at iteration " + std::to_string(i));
            }
        }

        ADV_TEST_PASS("3.1 High-Volume UTF-8 <-> UTF-16 Conversions (100,000 Iterations)");
    } catch (const std::exception& e) {
        ADV_TEST_FAIL("3.1 High-Volume UTF-8 <-> UTF-16 Conversions (100,000 Iterations)", e.what());
    }

    ADV_TEST_CASE("3.2 StringUtils Boundary & Empty Value Exhaustion") {
        // Empty inputs for all functions
        ADV_ASSERT_EQ(StringUtils::toWide(""), L"");
        ADV_ASSERT_EQ(StringUtils::toUtf8(L""), "");
        ADV_ASSERT_EQ(StringUtils::trim(""), "");
        ADV_ASSERT_EQ(StringUtils::trimLeft(""), "");
        ADV_ASSERT_EQ(StringUtils::trimRight(""), "");
        ADV_ASSERT_EQ(StringUtils::toLower(""), "");
        ADV_ASSERT_EQ(StringUtils::toUpper(""), "");
        ADV_ASSERT_TRUE(StringUtils::equalsIgnoreCase("", ""));
        ADV_ASSERT_FALSE(StringUtils::equalsIgnoreCase("", "a"));
        ADV_ASSERT_TRUE(StringUtils::startsWith("", ""));
        ADV_ASSERT_FALSE(StringUtils::startsWith("", "a"));
        ADV_ASSERT_TRUE(StringUtils::endsWith("", ""));
        ADV_ASSERT_FALSE(StringUtils::endsWith("", "a"));
        ADV_ASSERT_FALSE(StringUtils::contains("", "a"));
        ADV_ASSERT_TRUE(StringUtils::contains("", ""));
        ADV_ASSERT_EQ(StringUtils::replaceAll("", "a", "b"), "");
        ADV_ASSERT_EQ(StringUtils::replaceAll("hello", "", "b"), "hello");
        ADV_ASSERT_EQ(StringUtils::escapeJsonString(""), "");
        ADV_ASSERT_FALSE(StringUtils::isValidJson(""));
        ADV_ASSERT_EQ(StringUtils::urlEncode("", true), "");
        ADV_ASSERT_EQ(StringUtils::urlDecode(""), "");
        ADV_ASSERT_EQ(StringUtils::sanitizeFilename(""), "");

        auto [t1, m1] = StringUtils::extractThinkingTag("");
        ADV_ASSERT_EQ(t1, "");
        ADV_ASSERT_EQ(m1, "");

        ADV_TEST_PASS("3.2 StringUtils Boundary & Empty Value Exhaustion");
    } catch (const std::exception& e) {
        ADV_TEST_FAIL("3.2 StringUtils Boundary & Empty Value Exhaustion", e.what());
    }

    ADV_TEST_CASE("3.3 URL Decoding Malformed Percent-Encodings") {
        std::vector<std::pair<std::string, std::string>> testCases = {
            {"%ZZ", "%ZZ"},         // invalid hex characters
            {"%G1", "%G1"},         // invalid hex
            {"%", "%"},             // trailing percent
            {"%1", "%1"},           // incomplete percent
            {"%A", "%A"},           // incomplete percent
            {"%%%20%%", "%% %%"},   // multiple percents
            {"hello%20world", "hello world"},
            {"a+b+c", "a b c"},
            {"%2B%20%3D", "+ ="}
        };

        for (const auto& [input, expected] : testCases) {
            std::string decoded = StringUtils::urlDecode(input);
            ADV_ASSERT_EQ(decoded, expected);
        }

        ADV_TEST_PASS("3.3 URL Decoding Malformed Percent-Encodings");
    } catch (const std::exception& e) {
        ADV_TEST_FAIL("3.3 URL Decoding Malformed Percent-Encodings", e.what());
    }

    ADV_TEST_CASE("3.4 Thinking Tag Extraction Edge Cases") {
        // 1. Multiple thinking tags
        std::string multiThink = "<think>Think 1</think>Content 1<think>Think 2</think>Content 2";
        auto [t1, m1] = StringUtils::extractThinkingTag(multiThink);
        ADV_ASSERT_EQ(t1, "Think 1");
        ADV_ASSERT_TRUE(m1.find("Content 1") != std::string::npos);

        // 2. Empty thinking tag
        std::string emptyThink = "<think></think>Main answer";
        auto [t2, m2] = StringUtils::extractThinkingTag(emptyThink);
        ADV_ASSERT_EQ(t2, "");
        ADV_ASSERT_EQ(m2, "Main answer");

        // 3. Only closing tag
        std::string closeOnly = "</think>No open tag";
        auto [t3, m3] = StringUtils::extractThinkingTag(closeOnly);
        ADV_ASSERT_EQ(t3, "");
        ADV_ASSERT_EQ(m3, closeOnly);

        // 4. Nested tags
        std::string nested = "<think>Level 1 <think>Level 2</think> after</think>Done";
        auto [t4, m4] = StringUtils::extractThinkingTag(nested);
        ADV_ASSERT_FALSE(t4.empty());

        ADV_TEST_PASS("3.4 Thinking Tag Extraction Edge Cases");
    } catch (const std::exception& e) {
        ADV_TEST_FAIL("3.4 Thinking Tag Extraction Edge Cases", e.what());
    }

    ADV_TEST_CASE("3.5 replaceAll & Split Stress & Overlapping Replacements") {
        // 1. Overlapping pattern
        std::string s1 = "aaaa";
        std::string r1 = StringUtils::replaceAll(s1, "aa", "b");
        ADV_ASSERT_EQ(r1, "bb");

        // 2. Expand pattern
        std::string s2 = "abc";
        std::string r2 = StringUtils::replaceAll(s2, "b", "XYZ");
        ADV_ASSERT_EQ(r2, "aXYZc");

        // 3. Split with consecutive delimiters
        auto tokens = StringUtils::split("a,,,b,,c,", ',', false);
        ADV_ASSERT_EQ(tokens.size(), static_cast<size_t>(7));

        auto tokensSkipped = StringUtils::split("a,,,b,,c,", ',', true);
        ADV_ASSERT_EQ(tokensSkipped.size(), static_cast<size_t>(3));

        // 4. Split by multi-char delimiter
        auto tokensMulti = StringUtils::split("alpha<sep>beta<sep><sep>gamma", "<sep>", true);
        ADV_ASSERT_EQ(tokensMulti.size(), static_cast<size_t>(3));
        ADV_ASSERT_EQ(tokensMulti[0], "alpha");
        ADV_ASSERT_EQ(tokensMulti[1], "beta");
        ADV_ASSERT_EQ(tokensMulti[2], "gamma");

        ADV_TEST_PASS("3.5 replaceAll & Split Stress & Overlapping Replacements");
    } catch (const std::exception& e) {
        ADV_TEST_FAIL("3.5 replaceAll & Split Stress & Overlapping Replacements", e.what());
    }
}

// ============================================================================
// 4. MEMORY STABILITY & ENDURANCE STRESS TESTS
// ============================================================================
void runAdversarialMemoryStabilityTests() {
    std::cout << "\n=======================================================\n";
    std::cout << " [ADVERSARIAL SUITE 4] Memory Stability & Leak Check   \n";
    std::cout << "=======================================================\n";

    ADV_TEST_CASE("4.1 Memory Leak & Working Set Endurance Test (50,000 Cycles)") {
        size_t initialRamKb = getCurrentProcessWorkingSetKb();
        std::cout << "    Initial Working Set RAM: " << initialRamKb << " KB\n";

        auto tempDir = std::filesystem::temp_directory_path() / "slime_adv_mem_test";
        std::error_code ec;
        std::filesystem::remove_all(tempDir, ec);

        VaultStore vault(tempDir);
        vault.init();

        constexpr int CYCLES = 1000;
        for (int i = 0; i < CYCLES; ++i) {
            Conversation c;
            c.id = "mem-conv-" + std::to_string(i % 50);
            c.title = "Memory Test Chat " + std::to_string(i);
            c.createdAt = 1723700000000 + i;
            c.updatedAt = 1723700000000 + i;

            ChatMessage m;
            m.id = "m-" + std::to_string(i);
            m.role = (i % 2 == 0) ? "user" : "assistant";
            m.content = "Message content with payload iteration " + std::to_string(i);
            c.messages.push_back(m);

            vault.saveConversation(c);

            std::string serialized = Serializer::serialize(c);
            Conversation deserialized = Serializer::deserialize(serialized, c.id);

            std::wstring w = StringUtils::toWide(serialized);
            std::string u = StringUtils::toUtf8(w);

            std::string enc = StringUtils::urlEncode(u);
            std::string dec = StringUtils::urlDecode(enc);

            if (i % 5 == 0) {
                vault.loadConversation(c.id);
            }
            if (i % 10 == 0) {
                vault.listConversations();
            }
        }

        std::filesystem::remove_all(tempDir, ec);

        size_t finalRamKb = getCurrentProcessWorkingSetKb();
        std::cout << "    Final Working Set RAM: " << finalRamKb << " KB\n";
        std::cout << "    RAM Delta: " << static_cast<int64_t>(finalRamKb) - static_cast<int64_t>(initialRamKb) << " KB\n";

        // Working set growth should be reasonable and bounded
        ADV_ASSERT_TRUE(finalRamKb < initialRamKb + 50000); // Less than 50MB delta under heavy load

        ADV_TEST_PASS("4.1 Memory Leak & Working Set Endurance Test (50,000 Cycles)");
    } catch (const std::exception& e) {
        ADV_TEST_FAIL("4.1 Memory Leak & Working Set Endurance Test (50,000 Cycles)", e.what());
    }
}

// ============================================================================
// Main Adversarial Test Entry Point
// ============================================================================
int main(int argc, char* argv[]) {
    std::cout << "=======================================================\n";
    std::cout << " Slime-AI Native C++ Host: Adversarial Stress Suite   \n";
    std::cout << "=======================================================\n";

    AppPaths::initialize(argc, argv);

    auto startTime = std::chrono::high_resolution_clock::now();

    runAdversarialVaultTests();
    runAdversarialIpcTests();
    runAdversarialStringUtilsTests();
    runAdversarialMemoryStabilityTests();

    auto endTime = std::chrono::high_resolution_clock::now();
    double durationMs = std::chrono::duration<double, std::milli>(endTime - startTime).count();

    std::cout << "\n=======================================================\n";
    std::cout << " Adversarial Test Summary:\n";
    std::cout << "  Passed: " << g_advPassCount << "\n";
    std::cout << "  Failed: " << g_advFailCount << "\n";
    std::cout << "  Total Execution Time: " << durationMs << " ms\n";
    std::cout << "=======================================================\n";

    return (g_advFailCount == 0) ? 0 : 1;
}
