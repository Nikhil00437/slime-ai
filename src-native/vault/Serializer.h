#pragma once

#include "ConversationTypes.h"
#include <string>
#include <vector>

namespace SlimeAI::Vault {

class Serializer {
public:
    static std::string serialize(const Conversation& conversation);
    static Conversation deserialize(const std::string& markdown, const std::string& fallbackId = "");
};

} // namespace SlimeAI::Vault
