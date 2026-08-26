#include "TimeUtils.h"

#include <cstdio>
#include <mutex>

namespace slime::time {

namespace {
std::tm gmtimeSafe(time_t t) {
    std::tm tm{};
    gmtime_s(&tm, &t);
    return tm;
}
} // namespace

std::string toIso8601(int64_t epochMs) {
    time_t secs = (time_t)(epochMs / 1000);
    int ms = (int)(epochMs % 1000);
    if (ms < 0) {
        ms += 1000;
        secs -= 1;
    }
    std::tm tm = gmtimeSafe(secs);
    char buf[40];
    std::snprintf(buf, sizeof(buf), "%04d-%02d-%02dT%02d:%02d:%02d.%03dZ",
                  tm.tm_year + 1900, tm.tm_mon + 1, tm.tm_mday, tm.tm_hour,
                  tm.tm_min, tm.tm_sec, ms);
    return buf;
}

int64_t fromIso8601(const std::string& iso) {
    if (iso.size() < 10) return -1;
    std::tm tm{};
    tm.tm_isdst = 0;
    int y = 0, mo = 0, d = 0, h = 0, mi = 0, s = 0, ms = 0;
    if (sscanf_s(iso.c_str(), "%d-%d-%d", &y, &mo, &d) < 3) return -1;
    if (iso.size() >= 19) {
        size_t sep = iso.find_first_of("T ");
        if (sep != std::string::npos && sep + 1 < iso.size())
            sscanf_s(iso.c_str() + sep + 1, "%d:%d:%d", &h, &mi, &s);
        size_t dot = iso.find('.', sep == std::string::npos ? 19 : sep);
        if (dot != std::string::npos && dot + 1 < iso.size()) {
            int frac = 0;
            sscanf_s(iso.c_str() + dot + 1, "%d", &frac);
            int digits = 0;
            for (size_t i = dot + 1;
                 i < iso.size() && std::isdigit((unsigned char)iso[i]); ++i)
                ++digits;
            while (digits > 3) {
                frac /= 10;
                --digits;
            }
            while (digits < 3) {
                frac *= 10;
                ++digits;
            }
            ms = frac;
        }
    }
    tm.tm_year = y - 1900;
    tm.tm_mon = mo - 1;
    tm.tm_mday = d;
    tm.tm_hour = h;
    tm.tm_min = mi;
    tm.tm_sec = s;
    time_t secs = _mkgmtime(&tm);
    if (secs == -1) return -1;
    int64_t result = (int64_t)secs * 1000 + ms;
    // Apply explicit timezone offset if present (e.g. +05:30), so the result
    // stays UTC-based.
    size_t plus = iso.find('+', 19);
    size_t minus = iso.rfind('-');
    if (plus != std::string::npos && plus > 19) {
        int oh = 0, om = 0;
        sscanf_s(iso.c_str() + plus + 1, "%d:%d", &oh, &om);
        result -= ((int64_t)oh * 3600 + om * 60) * 1000;
    } else if (minus != std::string::npos && minus > 19) {
        int oh = 0, om = 0;
        sscanf_s(iso.c_str() + minus + 1, "%d:%d", &oh, &om);
        result += ((int64_t)oh * 3600 + om * 60) * 1000;
    }
    return result;
}

std::string toLocalString(int64_t epochMs) {
    time_t secs = (time_t)(epochMs / 1000);
    std::tm tm{};
    localtime_s(&tm, &secs);
    char buf[32];
    std::snprintf(buf, sizeof(buf), "%04d-%02d-%02d %02d:%02d:%02d",
                  tm.tm_year + 1900, tm.tm_mon + 1, tm.tm_mday, tm.tm_hour,
                  tm.tm_min, tm.tm_sec);
    return buf;
}

std::string todayLocalDate() {
    time_t now = ::time(nullptr);
    std::tm tm{};
    localtime_s(&tm, &now);
    char buf[16];
    std::snprintf(buf, sizeof(buf), "%04d-%02d-%02d", tm.tm_year + 1900,
                  tm.tm_mon + 1, tm.tm_mday);
    return buf;
}

} // namespace slime::time
