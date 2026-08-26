#pragma once

#include <string>
#include <optional>
#include <cstdint>
#include <nlohmann/json.hpp>

namespace SlimeAI::Sidecar {

struct SidecarStatus {
    bool running{false};
    int port{11235};
    std::string url{"http://127.0.0.1:11235"};
    std::optional<uint32_t> pid{std::nullopt};
    std::string error;
};

inline void to_json(nlohmann::json& j, const SidecarStatus& s) {
    j = nlohmann::json{
        {"running", s.running},
        {"port", s.port},
        {"url", s.url},
        {"error", s.error}
    };
    if (s.pid.has_value()) {
        j["pid"] = *s.pid;
    }
}

inline void from_json(const nlohmann::json& j, SidecarStatus& s) {
    s.running = j.value("running", false);
    s.port = j.value("port", 11235);
    s.url = j.value("url", "http://127.0.0.1:11235");
    s.error = j.value("error", "");
    if (j.contains("pid") && !j["pid"].is_null()) {
        s.pid = j["pid"].get<uint32_t>();
    }
}

struct HealthResponse {
    bool ok{false};
    std::string status{"stopped"};
    std::string version;
    int port{11235};
};
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE_WITH_DEFAULT(HealthResponse, ok, status, version, port)

struct RestartResponse {
    bool success{false};
    SidecarStatus status;
};
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE_WITH_DEFAULT(RestartResponse, success, status)

} // namespace SlimeAI::Sidecar
