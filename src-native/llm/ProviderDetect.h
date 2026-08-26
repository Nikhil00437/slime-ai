#pragma once

#include "ProviderTypes.h"
#include <string>
#include <vector>

namespace SlimeAI::LLM {

class ProviderDetect {
public:
    static std::vector<ModelInfo> detectProviderModels(
        const std::string& provider,
        const std::string& baseUrl,
        const std::string& apiKey = ""
    );

    static bool checkProviderHealth(
        const std::string& provider,
        const std::string& baseUrl,
        const std::string& apiKey = ""
    );
};

} // namespace SlimeAI::LLM
