#pragma once

#include "ProviderTypes.h"
#include "StreamClient.h"
#include <string>
#include <map>
#include <memory>
#include <mutex>
#include <functional>
#include <atomic>
#include <thread>

namespace SlimeAI::LLM {

class ChatService {
public:
    using ChunkCallback = std::function<void(int64_t id, const std::string& text)>;
    using DoneCallback = std::function<void(int64_t id, const ChatUsage& usage)>;
    using ErrorCallback = std::function<void(int64_t id, const std::string& error)>;

    ChatService();
    ~ChatService();

    void sendChat(
        const ChatRequest& req,
        ChunkCallback onChunk,
        DoneCallback onDone,
        ErrorCallback onError
    );

    void cancelChat(int64_t id);
    bool isChatActive(int64_t id) const;

private:
    struct ChatSession {
        int64_t id{0};
        std::shared_ptr<StreamClient> client;
        std::atomic<bool> cancelled{false};
        std::thread workerThread;
    };

    mutable std::mutex m_mutex;
    std::map<int64_t, std::shared_ptr<ChatSession>> m_activeChats;
};

} // namespace SlimeAI::LLM
