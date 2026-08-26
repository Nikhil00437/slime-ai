// UTF-8 / UTF-16 conversions and string helpers shared by every module.
#pragma once

#include <string>
#include <vector>

namespace slime::util {

std::wstring toWide(const std::string& utf8);
std::string toUtf8(const std::wstring& wide);

std::string toLower(std::string s);
std::string toUpper(std::string s);
std::string trim(const std::string& s);
std::string trimStart(const std::string& s);
std::string trimEnd(const std::string& s);

bool startsWith(const std::string& s, const std::string& prefix);
bool endsWith(const std::string& s, const std::string& suffix);
bool contains(const std::string& haystack, const std::string& needle);
bool iequals(const std::string& a, const std::string& b);

std::string replaceAll(std::string s, const std::string& from, const std::string& to);
std::vector<std::string> split(const std::string& s, char delim);
std::vector<std::string> splitString(const std::string& s, const std::string& delim);
std::string join(const std::vector<std::string>& parts, const std::string& sep);

std::string format(const char* fmt, ...);

} // namespace slime::util
