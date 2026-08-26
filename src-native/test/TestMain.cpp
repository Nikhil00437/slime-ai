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
#include <cassert>
#include <thread>
#include <vector>
#include <filesystem>
#include <memory>
#include <algorithm>
#include <nlohmann/json.hpp>

using namespace SlimeAI::Utils;
using namespace SlimeAI::Vault;
using namespace SlimeAI::Bridge;
using namespace SlimeAI::LLM;
using namespace SlimeAI::Sidecar;

static int g_passCount = 0;
static int g_failCount = 0;
static bool g_verbose = false;

#define TEST_CASE(name) \
    std::cout << "  [RUN] " << name << "...\n"; \
    try

#define TEST_PASS(name) \
    do { \
        std::cout << "  [PASS] " << name << "\n"; \
        g_passCount++; \
    } while (0)

#define TEST_FAIL(name, msg) \
    do { \
        std::cerr << "  [FAIL] " << name << ": " << msg << " (line " << __LINE__ << ")\n"; \
        g_failCount++; \
    } while (0)

#define ASSERT_TRUE(cond) \
    if (!(cond)) { \
        throw std::runtime_error("Assertion failed: " #cond); \
    }

#define ASSERT_FALSE(cond) \
    if (cond) { \
        throw std::runtime_error("Assertion failed: NOT " #cond); \
    }

#define ASSERT_EQ(a, b) \
    if ((a) != (b)) { \
        throw std::runtime_error("Assertion failed: " #a " == " #b); \
    }

// -------------------------------------------------------------
// 1. StringUtils Test Suite
// -------------------------------------------------------------
void runStringUtilsTests() {
    std::cout << "[TEST SUITE] StringUtils\n";

    TEST_CASE("UTF-8 <-> UTF-16 Conversion") {
        std::string ascii = "Hello, Slime-AI Native C++ Host!";
        std::wstring wideAscii = StringUtils::toWide(ascii);
        ASSERT_EQ(StringUtils::toUtf8(wideAscii), ascii);

        // International Unicode characters (German, Japanese, Emojis, Math)
        std::string unicodeSample = "Grüße! こんにちは世界 🚀🔥 ∑(x^2) = 42";
        std::wstring wideUnicode = StringUtils::toWide(unicodeSample);
        ASSERT_EQ(StringUtils::toUtf8(wideUnicode), unicodeSample);

        // Empty string handling
        ASSERT_EQ(StringUtils::toWide(""), L"");
        ASSERT_EQ(StringUtils::toUtf8(L""), "");
        TEST_PASS("UTF-8 <-> UTF-16 Conversion");
    } catch (const std::exception& e) {
        TEST_FAIL("UTF-8 <-> UTF-16 Conversion", e.what());
    }

    TEST_CASE("URL Encoding & Decoding") {
        std::string raw = "https://api.openai.com/v1/models?filter=deep seek&tag=#1";
        std::string encoded = StringUtils::urlEncode(raw, false);
        ASSERT_TRUE(encoded.find("%20") != std::string::npos || encoded.find("deep%20seek") != std::string::npos);
        std::string decoded = StringUtils::urlDecode(encoded);
        ASSERT_EQ(decoded, raw);

        // Space with plus
        ASSERT_EQ(StringUtils::urlDecode("hello+world"), "hello world");
        TEST_PASS("URL Encoding & Decoding");
    } catch (const std::exception& e) {
        TEST_FAIL("URL Encoding & Decoding", e.what());
    }

    TEST_CASE("Trim, Case, and Split Helpers") {
        ASSERT_EQ(StringUtils::trim("  \t slime ai \r\n "), "slime ai");
        ASSERT_EQ(StringUtils::trimLeft("   abc"), "abc");
        ASSERT_EQ(StringUtils::trimRight("abc   "), "abc");

        ASSERT_EQ(StringUtils::toLower("Slime-AI"), "slime-ai");
        ASSERT_EQ(StringUtils::toUpper("Slime-AI"), "SLIME-AI");
        ASSERT_TRUE(StringUtils::equalsIgnoreCase("SLIME-AI", "slime-ai"));

        auto tokens = StringUtils::split("apple,banana,,orange", ',', true);
        ASSERT_EQ(tokens.size(), static_cast<size_t>(3));
        ASSERT_EQ(tokens[0], "apple");
        ASSERT_EQ(tokens[1], "banana");
        ASSERT_EQ(tokens[2], "orange");

        ASSERT_EQ(StringUtils::join(tokens, " | "), "apple | banana | orange");
        TEST_PASS("Trim, Case, and Split Helpers");
    } catch (const std::exception& e) {
        TEST_FAIL("Trim, Case, and Split Helpers", e.what());
    }

    TEST_CASE("JSON Helpers & Filename Sanitizer") {
        std::string unescaped = "Hello \"World\"\nNew line\tTab";
        std::string escaped = StringUtils::escapeJsonString(unescaped);
        ASSERT_TRUE(StringUtils::contains(escaped, "\\\"World\\\""));
        ASSERT_TRUE(StringUtils::contains(escaped, "\\n"));

        ASSERT_TRUE(StringUtils::isValidJson("{\"key\": 123, \"valid\": true}"));
        ASSERT_FALSE(StringUtils::isValidJson("{\"key\": invalid_json}"));

        std::string badFilename = "2026-08-15:Chat?with*AI<test>|.md";
        std::string clean = StringUtils::sanitizeFilename(badFilename, '_');
        ASSERT_EQ(clean, "2026-08-15_Chat_with_AI_test__.md");
        TEST_PASS("JSON Helpers & Filename Sanitizer");
    } catch (const std::exception& e) {
        TEST_FAIL("JSON Helpers & Filename Sanitizer", e.what());
    }

    TEST_CASE("Reasoning Tag Extraction") {
        std::string fullMsg = "<think>Let me calculate 2+2.\nResult is 4.</think>The answer is 4.";
        auto [thinking, mainContent] = StringUtils::extractThinkingTag(fullMsg);
        ASSERT_EQ(thinking, "Let me calculate 2+2.\nResult is 4.");
        ASSERT_EQ(mainContent, "The answer is 4.");

        // Streaming in-progress thinking
        std::string streaming = "<think>Thinking about life...";
        auto [streamThink, streamMain] = StringUtils::extractThinkingTag(streaming);
        ASSERT_EQ(streamThink, "Thinking about life...");
        ASSERT_EQ(streamMain, "");
        TEST_PASS("Reasoning Tag Extraction");
    } catch (const std::exception& e) {
        TEST_FAIL("Reasoning Tag Extraction", e.what());
    }
}

// -------------------------------------------------------------
// 2. AppPaths Test Suite
// -------------------------------------------------------------
void runAppPathsTests() {
    std::cout << "\n[TEST SUITE] AppPaths\n";

    TEST_CASE("Standard Directory Resolution") {
        auto exePath = AppPaths::getExecutablePath();
        ASSERT_FALSE(exePath.empty());

        auto appData = AppPaths::getAppDataDir();
        ASSERT_FALSE(appData.empty());

        auto vaultDir = AppPaths::getVaultDir();
        ASSERT_EQ(vaultDir.filename().string(), "vault");

        auto chatsDir = AppPaths::getChatsDir();
        ASSERT_EQ(chatsDir.filename().string(), "chats");

        auto logsDir = AppPaths::getLogsDir();
        ASSERT_EQ(logsDir.filename().string(), "logs");

        auto webviewDir = AppPaths::getWebViewUserDataDir();
        ASSERT_EQ(webviewDir.filename().string(), "webview2_data");
        TEST_PASS("Standard Directory Resolution");
    } catch (const std::exception& e) {
        TEST_FAIL("Standard Directory Resolution", e.what());
    }

    TEST_CASE("Portable Mode & Custom Override") {
        auto tempDir = std::filesystem::temp_directory_path() / "slime_ai_test_override";
        AppPaths::setOverrideUserDataDir(tempDir);
        ASSERT_EQ(AppPaths::getAppDataDir(), tempDir);
        ASSERT_EQ(AppPaths::getVaultDir(), tempDir / "vault");

        // Ensure directories creation
        AppPaths::ensureDirectoryExists(tempDir / "vault" / "chats");
        ASSERT_TRUE(AppPaths::directoryExists(tempDir / "vault" / "chats"));

        // Clean up temp
        std::error_code ec;
        std::filesystem::remove_all(tempDir, ec);

        // Reset override
        AppPaths::setOverrideUserDataDir(AppPaths::getAppDataDir());
        TEST_PASS("Portable Mode & Custom Override");
    } catch (const std::exception& e) {
        TEST_FAIL("Portable Mode & Custom Override", e.what());
    }

    TEST_CASE("Asset & Scraper Path Resolution") {
        auto assetsPath = AppPaths::resolveAssetsPath("dist/index.html");
        ASSERT_FALSE(assetsPath.empty());

        auto scraperDir = AppPaths::resolveScraperDir();
        ASSERT_FALSE(scraperDir.empty());

        auto scriptPath = AppPaths::resolveScraperScript();
        ASSERT_EQ(scriptPath.filename().string(), "api_server.py");

        auto pyCandidates = AppPaths::getPythonCandidates();
        ASSERT_TRUE(!pyCandidates.empty());
        TEST_PASS("Asset & Scraper Path Resolution");
    } catch (const std::exception& e) {
        TEST_FAIL("Asset & Scraper Path Resolution", e.what());
    }
}

// -------------------------------------------------------------
// 3. Logger Test Suite
// -------------------------------------------------------------
void runLoggerTests() {
    std::cout << "\n[TEST SUITE] Logger\n";

    TEST_CASE("Initialization & Leveled Logging") {
        auto tempLog = std::filesystem::temp_directory_path() / "slime_ai_test.log";
        std::error_code ec;
        std::filesystem::remove(tempLog, ec);

        Logger::getInstance().init(LogLevel::Debug, tempLog, true, g_verbose);
        ASSERT_EQ(Logger::getInstance().getLevel(), LogLevel::Debug);

        SLIME_LOG_DEBUG("Test", "This is a debug message");
        SLIME_LOG_INFO("Test", "This is an info message");
        SLIME_LOG_WARN("Test", "This is a warning message");
        SLIME_LOG_ERROR("Test", "This is an error message");
        SLIME_LOGF_INFO("Test", "Formatted message: number={}", 42);

        Logger::getInstance().flush();
        ASSERT_TRUE(std::filesystem::exists(tempLog));
        ASSERT_TRUE(std::filesystem::file_size(tempLog) > 0);

        Logger::getInstance().shutdown();
        std::filesystem::remove(tempLog, ec);
        TEST_PASS("Initialization & Leveled Logging");
    } catch (const std::exception& e) {
        TEST_FAIL("Initialization & Leveled Logging", e.what());
    }

    TEST_CASE("Multi-threaded Concurrency Stress Test") {
        auto tempLog = std::filesystem::temp_directory_path() / "slime_ai_concurrency.log";
        std::error_code ec;
        std::filesystem::remove(tempLog, ec);

        Logger::getInstance().init(LogLevel::Info, tempLog, false, false);

        constexpr int THREAD_COUNT = 8;
        constexpr int LOGS_PER_THREAD = 100;
        std::vector<std::thread> threads;

        for (int t = 0; t < THREAD_COUNT; ++t) {
            threads.emplace_back([t]() {
                for (int i = 0; i < LOGS_PER_THREAD; ++i) {
                    SLIME_LOGF_INFO("ThreadTest", "Thread {} logging entry {}", t, i);
                }
            });
        }

        for (auto& th : threads) {
            th.join();
        }

        Logger::getInstance().flush();
        Logger::getInstance().shutdown();

        ASSERT_TRUE(std::filesystem::exists(tempLog));
        std::filesystem::remove(tempLog, ec);
        TEST_PASS("Multi-threaded Concurrency Stress Test");
    } catch (const std::exception& e) {
        TEST_FAIL("Multi-threaded Concurrency Stress Test", e.what());
    }
}

// -------------------------------------------------------------
// 4. DomainTypes & IPC Channels Test Suite
// -------------------------------------------------------------
void runDomainTypesTests() {
    std::cout << "\n[TEST SUITE] DomainTypes & IPC Channels\n";

    TEST_CASE("IPC Channels Constants Integrity") {
        ASSERT_EQ(SlimeAI::Bridge::Channels::VAULT_STATUS, "vault:status");
        ASSERT_EQ(SlimeAI::Bridge::Channels::CHAT_SEND, "chat:send");
        ASSERT_EQ(SlimeAI::Bridge::Channels::CHAT_CHUNK, "chat:chunk");
        ASSERT_EQ(SlimeAI::Bridge::Channels::CHAT_CANCEL, "chat:cancel");
        ASSERT_EQ(SlimeAI::Bridge::Channels::SCRAPER_STATUS, "scraper:status");
        ASSERT_EQ(SlimeAI::Bridge::Channels::WINDOW_MINIMIZE, "window:minimize");
        ASSERT_EQ(SlimeAI::Bridge::Channels::WINDOW_MAXIMIZE_TOGGLE, "window:maximize-toggle");
        ASSERT_EQ(SlimeAI::Bridge::Channels::WINDOW_CLOSE, "window:close");
        ASSERT_EQ(SlimeAI::Bridge::Channels::WINDOW_IS_MAXIMIZED, "window:is-maximized");
        ASSERT_EQ(SlimeAI::Bridge::Channels::MENU_NEW_CHAT, "menu:new-chat");
        TEST_PASS("IPC Channels Constants Integrity");
    } catch (const std::exception& e) {
        TEST_FAIL("IPC Channels Constants Integrity", e.what());
    }

    TEST_CASE("Conversation & ChatMessage JSON Serialization") {
        ChatMessage msg;
        msg.id = "msg-001";
        msg.role = "assistant";
        msg.content = "Hello from Slime-AI C++ native host!";
        msg.model = "llama-3.3-70b";
        msg.provider = "ollama";
        msg.timestamp = 1723700000000;
        msg.responseTime = 124.5;

        ThinkingBlock tb;
        tb.content = "Analyzing user query...";
        tb.timestamp = 1723700000000;
        msg.assistantSidebar = AssistantSidebarContent{
            .activeBlock = "thinking",
            .thinking = tb,
            .processing = std::nullopt,
            .coding = std::nullopt
        };

        nlohmann::json j = msg;
        ASSERT_EQ(j["id"], "msg-001");
        ASSERT_EQ(j["role"], "assistant");
        ASSERT_EQ(j["assistantSidebar"]["activeBlock"], "thinking");
        ASSERT_EQ(j["assistantSidebar"]["thinking"]["content"], "Analyzing user query...");

        ChatMessage deserialized = j.get<ChatMessage>();
        ASSERT_EQ(deserialized.id, msg.id);
        ASSERT_EQ(deserialized.role, msg.role);
        ASSERT_EQ(deserialized.content, msg.content);
        ASSERT_TRUE(deserialized.assistantSidebar.has_value());
        ASSERT_EQ(*deserialized.assistantSidebar->activeBlock, "thinking");
        TEST_PASS("Conversation & ChatMessage JSON Serialization");
    } catch (const std::exception& e) {
        TEST_FAIL("Conversation & ChatMessage JSON Serialization", e.what());
    }

    TEST_CASE("ProviderConfig & SidecarStatus JSON Serialization") {
        ProviderConfig provider;
        provider.id = "ollama";
        provider.name = "Ollama Local";
        provider.baseUrl = "http://localhost:11434";
        provider.enabled = true;
        provider.status = "connected";

        ModelInfo model;
        model.id = "llama3:latest";
        model.name = "Llama 3";
        model.provider = "ollama";
        model.capabilities = ModelCapabilities{
            .text = true,
            .image = false,
            .audio = false,
            .video = false,
            .fileUpload = false,
            .maxContextTokens = 128000,
            .maxOutputTokens = 4096
        };
        provider.models.push_back(model);

        nlohmann::json pj = provider;
        ASSERT_EQ(pj["id"], "ollama");
        ASSERT_EQ(pj["models"][0]["id"], "llama3:latest");
        ASSERT_EQ(pj["models"][0]["capabilities"]["maxContextTokens"], 128000);

        SidecarStatus sidecar;
        sidecar.running = true;
        sidecar.port = 11235;
        sidecar.pid = 12345;
        sidecar.url = "http://127.0.0.1:11235";

        nlohmann::json sj = sidecar;
        ASSERT_EQ(sj["running"], true);
        ASSERT_EQ(sj["port"], 11235);
        ASSERT_EQ(sj["pid"], 12345);

        SidecarStatus sidecarDeserialized = sj.get<SidecarStatus>();
        ASSERT_EQ(sidecarDeserialized.running, true);
        ASSERT_EQ(sidecarDeserialized.pid, static_cast<uint32_t>(12345));
        TEST_PASS("ProviderConfig & SidecarStatus JSON Serialization");
    } catch (const std::exception& e) {
        TEST_FAIL("ProviderConfig & SidecarStatus JSON Serialization", e.what());
    }
}

// -------------------------------------------------------------
// 5. Vault Subsystem Test Suite
// -------------------------------------------------------------
void runVaultTests() {
    std::cout << "\n[TEST SUITE] Vault Subsystem (Serializer & VaultStore)\n";

    TEST_CASE("Serializer Markdown & Frontmatter Generation") {
        Conversation conv;
        conv.id = "conv-unit-101";
        conv.title = "Unit Test Conversation";
        conv.modelId = "llama-3.3-70b";
        conv.provider = "ollama";
        conv.createdAt = 1723700000000;
        conv.updatedAt = 1723700005000;
        conv.parentId = "conv-parent";
        conv.forkPointMessageId = "msg-000";
        conv.branchDepth = 1;
        conv.memoryEnabled = true;

        ChatMessage uMsg;
        uMsg.id = "msg-001";
        uMsg.role = "user";
        uMsg.content = "What is the capital of France?";
        uMsg.timestamp = 1723700000000;
        conv.messages.push_back(uMsg);

        ChatMessage aMsg;
        aMsg.id = "msg-002";
        aMsg.role = "assistant";
        aMsg.model = "llama-3.3-70b";
        aMsg.provider = "ollama";
        aMsg.content = "The capital of France is Paris.";
        aMsg.timestamp = 1723700005000;

        ToolCall tc;
        tc.id = "call_abc123";
        tc.type = "function";
        tc.function.name = "web_search";
        tc.function.arguments = "{\"query\":\"capital of France\"}";
        aMsg.toolCalls.push_back(tc);

        ThinkingBlock tb;
        tb.content = "User asks for capital of France. Known fact: Paris.";
        tb.timestamp = 1723700004000;
        AssistantSidebarContent sb;
        sb.activeBlock = "thinking";
        sb.thinking = tb;
        aMsg.assistantSidebar = sb;
        conv.messages.push_back(aMsg);

        std::string markdown = Serializer::serialize(conv);

        ASSERT_TRUE(markdown.find("---") == 0);
        ASSERT_TRUE(markdown.find("id: \"conv-unit-101\"") != std::string::npos);
        ASSERT_TRUE(markdown.find("title: \"Unit Test Conversation\"") != std::string::npos);
        ASSERT_TRUE(markdown.find("memoryEnabled: true") != std::string::npos);
        ASSERT_TRUE(markdown.find("## User (") != std::string::npos);
        ASSERT_TRUE(markdown.find("## Assistant: llama-3.3-70b (") != std::string::npos);
        ASSERT_TRUE(markdown.find("[toolCalls:") != std::string::npos);
        ASSERT_TRUE(markdown.find("[sidebar: thinking]") != std::string::npos);
        ASSERT_TRUE(markdown.find("[thinking:") != std::string::npos);
        ASSERT_TRUE(markdown.find("The capital of France is Paris.") != std::string::npos);

        TEST_PASS("Serializer Markdown & Frontmatter Generation");
    } catch (const std::exception& e) {
        TEST_FAIL("Serializer Markdown & Frontmatter Generation", e.what());
    }

    TEST_CASE("Serializer Deserialization & Round-Trip") {
        Conversation originalConv;
        originalConv.id = "conv-roundtrip-202";
        originalConv.title = "Roundtrip Test";
        originalConv.modelId = "gpt-4o";
        originalConv.provider = "openai";
        originalConv.createdAt = 1723710000000;
        originalConv.updatedAt = 1723710005000;

        ChatMessage msg1;
        msg1.id = "msg-r1";
        msg1.role = "user";
        msg1.content = "Calculate 15 * 15";
        msg1.timestamp = 1723710000000;
        originalConv.messages.push_back(msg1);

        ChatMessage msg2;
        msg2.id = "msg-r2";
        msg2.role = "assistant";
        msg2.content = "15 * 15 = 225";
        msg2.model = "gpt-4o";
        msg2.provider = "openai";
        msg2.timestamp = 1723710005000;
        originalConv.messages.push_back(msg2);

        std::string serialized = Serializer::serialize(originalConv);
        Conversation parsed = Serializer::deserialize(serialized, "fallback-id");

        ASSERT_EQ(parsed.id, originalConv.id);
        ASSERT_EQ(parsed.title, originalConv.title);
        ASSERT_EQ(parsed.modelId, originalConv.modelId);
        ASSERT_EQ(parsed.provider, originalConv.provider);
        ASSERT_EQ(parsed.messages.size(), static_cast<size_t>(2));
        ASSERT_EQ(parsed.messages[0].role, "user");
        ASSERT_EQ(parsed.messages[0].content, "Calculate 15 * 15");
        ASSERT_EQ(parsed.messages[1].role, "assistant");
        ASSERT_EQ(parsed.messages[1].content, "15 * 15 = 225");

        TEST_PASS("Serializer Deserialization & Round-Trip");
    } catch (const std::exception& e) {
        TEST_FAIL("Serializer Deserialization & Round-Trip", e.what());
    }

    TEST_CASE("VaultStore Directory Initialization & Status") {
        auto tempVaultDir = std::filesystem::temp_directory_path() / "slime_test_vault_init";
        std::error_code ec;
        std::filesystem::remove_all(tempVaultDir, ec);

        VaultStore vault(tempVaultDir);
        ASSERT_TRUE(vault.init());

        auto st = vault.status();
        ASSERT_TRUE(st.initialized);
        ASSERT_EQ(st.path, tempVaultDir.string());
        ASSERT_EQ(st.storageType, "native-fs");
        ASSERT_TRUE(std::filesystem::exists(tempVaultDir / "chats"));

        std::filesystem::remove_all(tempVaultDir, ec);
        TEST_PASS("VaultStore Directory Initialization & Status");
    } catch (const std::exception& e) {
        TEST_FAIL("VaultStore Directory Initialization & Status", e.what());
    }

    TEST_CASE("VaultStore CRUD & Sorting Operations") {
        auto tempVaultDir = std::filesystem::temp_directory_path() / "slime_test_vault_crud";
        std::error_code ec;
        std::filesystem::remove_all(tempVaultDir, ec);

        VaultStore vault(tempVaultDir);
        ASSERT_TRUE(vault.init());

        // Save 3 conversations with differing update times
        Conversation c1;
        c1.id = "conv-alpha";
        c1.title = "Alpha Chat";
        c1.modelId = "llama3";
        c1.provider = "ollama";
        c1.createdAt = 1000;
        c1.updatedAt = 1000;

        Conversation c2;
        c2.id = "conv-beta";
        c2.title = "Beta Chat";
        c2.modelId = "gpt-4o";
        c2.provider = "openai";
        c2.createdAt = 2000;
        c2.updatedAt = 3000; // Most recently updated

        Conversation c3;
        c3.id = "conv-gamma";
        c3.title = "Gamma Chat";
        c3.modelId = "claude-3";
        c3.provider = "anthropic";
        c3.createdAt = 1500;
        c3.updatedAt = 2000;

        ASSERT_TRUE(vault.saveConversation(c1));
        ASSERT_TRUE(vault.saveConversation(c2));
        ASSERT_TRUE(vault.saveConversation(c3));

        // Verify list returns 3 conversations sorted by updatedAt descending
        auto list = vault.listConversations();
        ASSERT_EQ(list.size(), static_cast<size_t>(3));
        ASSERT_EQ(list[0].id, "conv-beta");   // updatedAt 3000
        ASSERT_EQ(list[1].id, "conv-gamma");  // updatedAt 2000
        ASSERT_EQ(list[2].id, "conv-alpha");  // updatedAt 1000

        // Load specific conversation
        auto loadedBeta = vault.loadConversation("conv-beta");
        ASSERT_TRUE(loadedBeta.has_value());
        ASSERT_EQ(loadedBeta->title, "Beta Chat");

        // Load non-existent conversation
        auto notFound = vault.loadConversation("non-existent-conv");
        ASSERT_FALSE(notFound.has_value());

        // Delete conversation
        ASSERT_TRUE(vault.deleteConversation("conv-alpha"));
        auto listAfterDel = vault.listConversations();
        ASSERT_EQ(listAfterDel.size(), static_cast<size_t>(2));
        ASSERT_FALSE(vault.loadConversation("conv-alpha").has_value());

        std::filesystem::remove_all(tempVaultDir, ec);
        TEST_PASS("VaultStore CRUD & Sorting Operations");
    } catch (const std::exception& e) {
        TEST_FAIL("VaultStore CRUD & Sorting Operations", e.what());
    }
}

// -------------------------------------------------------------
// 6. IPC Dispatcher Test Suite
// -------------------------------------------------------------
void runIpcTests() {
    std::cout << "\n[TEST SUITE] IPC Dispatcher\n";

    auto tempVaultDir = std::filesystem::temp_directory_path() / "slime_test_ipc_vault";
    std::error_code ec;
    std::filesystem::remove_all(tempVaultDir, ec);

    auto vault = std::make_shared<VaultStore>(tempVaultDir);
    vault->init();

    auto chatService = std::make_shared<ChatService>();
    auto supervisor = std::make_shared<ScraperSupervisor>(AppPaths::getAppDataDir(), 11235);

    std::vector<std::string> lastResponses;
    auto postCb = [&](const std::string& msg) {
        lastResponses.push_back(msg);
    };

    std::vector<std::string> lastWindowActions;
    auto windowCb = [&](const std::string& act) {
        lastWindowActions.push_back(act);
    };

    IpcDispatcher dispatcher(vault, chatService, supervisor, postCb, windowCb);

    TEST_CASE("IPC Dispatcher Vault Status Request") {
        lastResponses.clear();
        nlohmann::json req;
        req["id"] = 101;
        req["channel"] = Channels::VAULT_STATUS;
        req["args"] = nlohmann::json::array();

        dispatcher.handleMessage(req.dump());

        ASSERT_FALSE(lastResponses.empty());
        auto resp = nlohmann::json::parse(lastResponses.back());
        ASSERT_EQ(resp["id"], 101);
        ASSERT_EQ(resp["success"], true);
        ASSERT_EQ(resp["result"]["storageType"], "native-fs");
        ASSERT_EQ(resp["result"]["initialized"], true);

        TEST_PASS("IPC Dispatcher Vault Status Request");
    } catch (const std::exception& e) {
        TEST_FAIL("IPC Dispatcher Vault Status Request", e.what());
    }

    TEST_CASE("IPC Vault CRUD Message Roundtrips") {
        lastResponses.clear();

        // 1. Save conversation via IPC
        Conversation c;
        c.id = "ipc-conv-1";
        c.title = "IPC Saved Chat";
        c.modelId = "llama3";
        c.provider = "ollama";
        c.createdAt = 1723700000000;
        c.updatedAt = 1723700000000;

        nlohmann::json saveReq;
        saveReq["id"] = 102;
        saveReq["channel"] = Channels::VAULT_SAVE_CONVERSATION;
        saveReq["args"] = nlohmann::json::array({ c });

        dispatcher.handleMessage(saveReq.dump());
        ASSERT_FALSE(lastResponses.empty());
        auto saveResp = nlohmann::json::parse(lastResponses.back());
        ASSERT_EQ(saveResp["id"], 102);
        ASSERT_EQ(saveResp["success"], true);
        ASSERT_EQ(saveResp["result"], true);

        // 2. List conversations via IPC
        lastResponses.clear();
        nlohmann::json listReq;
        listReq["id"] = 103;
        listReq["channel"] = Channels::VAULT_LIST_CONVERSATIONS;
        listReq["args"] = nlohmann::json::array();

        dispatcher.handleMessage(listReq.dump());
        ASSERT_FALSE(lastResponses.empty());
        auto listResp = nlohmann::json::parse(lastResponses.back());
        ASSERT_EQ(listResp["id"], 103);
        ASSERT_TRUE(listResp["result"].is_array());
        ASSERT_EQ(listResp["result"].size(), static_cast<size_t>(1));
        ASSERT_EQ(listResp["result"][0]["id"], "ipc-conv-1");

        // 3. Load conversation via IPC
        lastResponses.clear();
        nlohmann::json loadReq;
        loadReq["id"] = 104;
        loadReq["channel"] = Channels::VAULT_LOAD_CONVERSATION;
        loadReq["args"] = nlohmann::json::array({ "ipc-conv-1" });

        dispatcher.handleMessage(loadReq.dump());
        ASSERT_FALSE(lastResponses.empty());
        auto loadResp = nlohmann::json::parse(lastResponses.back());
        ASSERT_EQ(loadResp["id"], 104);
        ASSERT_EQ(loadResp["result"]["title"], "IPC Saved Chat");

        // 4. Delete conversation via IPC
        lastResponses.clear();
        nlohmann::json delReq;
        delReq["id"] = 105;
        delReq["channel"] = Channels::VAULT_DELETE_CONVERSATION;
        delReq["args"] = nlohmann::json::array({ "ipc-conv-1" });

        dispatcher.handleMessage(delReq.dump());
        ASSERT_FALSE(lastResponses.empty());
        auto delResp = nlohmann::json::parse(lastResponses.back());
        ASSERT_EQ(delResp["id"], 105);
        ASSERT_EQ(delResp["result"], true);

        TEST_PASS("IPC Vault CRUD Message Roundtrips");
    } catch (const std::exception& e) {
        TEST_FAIL("IPC Vault CRUD Message Roundtrips", e.what());
    }

    TEST_CASE("IPC Window Controls Routing") {
        lastWindowActions.clear();

        dispatcher.handleMessage(nlohmann::json({{"id", 201}, {"channel", Channels::WINDOW_MINIMIZE}}).dump());
        ASSERT_EQ(lastWindowActions.back(), "minimize");

        dispatcher.handleMessage(nlohmann::json({{"id", 202}, {"channel", Channels::WINDOW_MAXIMIZE_TOGGLE}}).dump());
        ASSERT_EQ(lastWindowActions.back(), "maximize_toggle");

        dispatcher.handleMessage(nlohmann::json({{"id", 203}, {"channel", Channels::WINDOW_CLOSE}}).dump());
        ASSERT_EQ(lastWindowActions.back(), "close");

        dispatcher.handleMessage(nlohmann::json({{"id", 204}, {"channel", Channels::WINDOW_IS_MAXIMIZED}}).dump());
        ASSERT_EQ(lastWindowActions.back(), "is_maximized");

        TEST_PASS("IPC Window Controls Routing");
    } catch (const std::exception& e) {
        TEST_FAIL("IPC Window Controls Routing", e.what());
    }

    TEST_CASE("IPC Malformed Message & Error Handling") {
        // Invalid JSON must not crash
        dispatcher.handleMessage("This is not valid JSON string");

        // Missing fields must not crash
        dispatcher.handleMessage("{}");

        // Unknown channel must not crash
        dispatcher.handleMessage(nlohmann::json({{"id", 999}, {"channel", "unsupported:channel"}}).dump());

        TEST_PASS("IPC Malformed Message & Error Handling");
    } catch (const std::exception& e) {
        TEST_FAIL("IPC Malformed Message & Error Handling", e.what());
    }

    std::filesystem::remove_all(tempVaultDir, ec);
}

// -------------------------------------------------------------
// 7. LLM Stream & Provider Test Suite
// -------------------------------------------------------------
void runLlmStreamTests() {
    std::cout << "\n[TEST SUITE] LLM Stream & Provider Detect\n";

    TEST_CASE("Provider Detect Fallback Models") {
        auto ollamaModels = ProviderDetect::detectProviderModels("ollama", "http://127.0.0.1:99999");
        ASSERT_FALSE(ollamaModels.empty());
        ASSERT_TRUE(std::any_of(ollamaModels.begin(), ollamaModels.end(), [](const ModelInfo& m) {
            return m.id == "llama3.2:latest" || m.id == "llama3:latest";
        }));

        auto openaiModels = ProviderDetect::detectProviderModels("openai", "http://127.0.0.1:99999");
        ASSERT_FALSE(openaiModels.empty());
        ASSERT_TRUE(std::any_of(openaiModels.begin(), openaiModels.end(), [](const ModelInfo& m) {
            return m.id == "gpt-4o";
        }));

        auto anthropicModels = ProviderDetect::detectProviderModels("anthropic", "http://127.0.0.1:99999");
        ASSERT_FALSE(anthropicModels.empty());
        ASSERT_TRUE(std::any_of(anthropicModels.begin(), anthropicModels.end(), [](const ModelInfo& m) {
            return m.id == "claude-3-5-sonnet-20241022";
        }));

        auto customModels = ProviderDetect::detectProviderModels("custom_provider", "http://127.0.0.1:99999");
        ASSERT_FALSE(customModels.empty());
        ASSERT_EQ(customModels[0].id, "default");

        TEST_PASS("Provider Detect Fallback Models");
    } catch (const std::exception& e) {
        TEST_FAIL("Provider Detect Fallback Models", e.what());
    }

    TEST_CASE("ChatService Session Management & Safe Abort") {
        ChatService chatService;

        // Verify inactive query
        ASSERT_FALSE(chatService.isChatActive(12345));

        // Safe cancellation of non-existent chat
        chatService.cancelChat(12345);
        ASSERT_FALSE(chatService.isChatActive(12345));

        TEST_PASS("ChatService Session Management & Safe Abort");
    } catch (const std::exception& e) {
        TEST_FAIL("ChatService Session Management & Safe Abort", e.what());
    }

    TEST_CASE("StreamClient Lifecycle & Abort Safety") {
        StreamClient client;
        // Test calling cancel without active session
        client.cancel();

        StreamOptions opt;
        opt.method = "GET";
        opt.url = "http://127.0.0.1:11434/nonexistent";
        opt.connectTimeoutMs = 100;
        opt.sendTimeoutMs = 100;
        opt.receiveTimeoutMs = 100;

        // Calling cancel during / after
        client.cancel();

        TEST_PASS("StreamClient Lifecycle & Abort Safety");
    } catch (const std::exception& e) {
        TEST_FAIL("StreamClient Lifecycle & Abort Safety", e.what());
    }
}

// -------------------------------------------------------------
// 8. Sidecar Subsystem Test Suite
// -------------------------------------------------------------
void runSidecarTests() {
    std::cout << "\n[TEST SUITE] Sidecar Subsystem\n";

    TEST_CASE("ScraperSupervisor Lifecycle & Initial Status") {
        auto projectRoot = AppPaths::getAppDataDir();
        ScraperSupervisor supervisor(projectRoot, 11235);

        ASSERT_EQ(supervisor.getPort(), 11235);
        ASSERT_FALSE(supervisor.isRunning());

        auto status = supervisor.getStatus();
        ASSERT_FALSE(status.running);
        ASSERT_EQ(status.port, 11235);

        // Safe teardown check
        supervisor.stop();
        ASSERT_FALSE(supervisor.isRunning());

        TEST_PASS("ScraperSupervisor Lifecycle & Initial Status");
    } catch (const std::exception& e) {
        TEST_FAIL("ScraperSupervisor Lifecycle & Initial Status", e.what());
    }

    TEST_CASE("ScraperSupervisor Port Reconfiguration") {
        ScraperSupervisor supervisor2(AppPaths::getAppDataDir(), 11236);
        ASSERT_EQ(supervisor2.getPort(), 11236);
        ASSERT_EQ(supervisor2.getStatus().port, 11236);
        supervisor2.stop();

        TEST_PASS("ScraperSupervisor Port Reconfiguration");
    } catch (const std::exception& e) {
        TEST_FAIL("ScraperSupervisor Port Reconfiguration", e.what());
    }
}

// -------------------------------------------------------------
// Main Test Entry Point & CLI Dispatcher
// -------------------------------------------------------------
int main(int argc, char* argv[]) {
    std::cout << "========================================\n";
    std::cout << " Slime-AI Native C++ Test Runner        \n";
    std::cout << "========================================\n\n";

    AppPaths::initialize(argc, argv);

    std::string targetSuite = "";
    bool listSuites = false;

    for (int i = 1; i < argc; ++i) {
        std::string arg = argv[i];
        if (arg == "--verbose" || arg == "-v") {
            g_verbose = true;
        } else if (arg == "--list" || arg == "-l") {
            listSuites = true;
        } else if ((arg == "--suite" || arg == "-s") && i + 1 < argc) {
            targetSuite = argv[++i];
        } else if (arg == "--help" || arg == "-h") {
            std::cout << "Usage: slime-ai-tests [options]\n";
            std::cout << "Options:\n";
            std::cout << "  --suite, -s <name>   Run specific test suite (StringUtils, AppPaths, Logger, DomainTypes, Vault, IPC, LLM, Sidecar)\n";
            std::cout << "  --list, -l           List all available test suites\n";
            std::cout << "  --verbose, -v        Enable verbose logging output\n";
            std::cout << "  --help, -h           Show this help message\n";
            return 0;
        }
    }

    if (listSuites) {
        std::cout << "Available Test Suites:\n";
        std::cout << "  1. StringUtils\n";
        std::cout << "  2. AppPaths\n";
        std::cout << "  3. Logger\n";
        std::cout << "  4. DomainTypes\n";
        std::cout << "  5. Vault\n";
        std::cout << "  6. IPC\n";
        std::cout << "  7. LLM\n";
        std::cout << "  8. Sidecar\n";
        return 0;
    }

    auto shouldRun = [&](const std::string& suiteName) {
        if (targetSuite.empty()) return true;
        return StringUtils::equalsIgnoreCase(suiteName, targetSuite) ||
               StringUtils::toLower(suiteName).find(StringUtils::toLower(targetSuite)) != std::string::npos;
    };

    if (shouldRun("StringUtils")) runStringUtilsTests();
    if (shouldRun("AppPaths")) runAppPathsTests();
    if (shouldRun("Logger")) runLoggerTests();
    if (shouldRun("DomainTypes")) runDomainTypesTests();
    if (shouldRun("Vault")) runVaultTests();
    if (shouldRun("IPC")) runIpcTests();
    if (shouldRun("LLM")) runLlmStreamTests();
    if (shouldRun("Sidecar")) runSidecarTests();

    std::cout << "\n========================================\n";
    std::cout << " Test Summary: " << g_passCount << " passed, " << g_failCount << " failed.\n";
    std::cout << "========================================\n";

    return (g_failCount == 0) ? 0 : 1;
}
