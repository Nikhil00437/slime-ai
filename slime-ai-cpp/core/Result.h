// Lightweight error-or-value type used in place of TS exceptions and
// try/catch flows. Kept deliberately small.
#pragma once

#include <string>
#include <utility>
#include <variant>

namespace slime {

template <typename T>
class Result {
public:
    Result(T value) : value_(std::move(value)) {}
    Result(const char* err) : value_(std::string(err)) {}
    Result(std::string err) : value_(std::move(err)) {}

    bool ok() const { return std::holds_alternative<T>(value_); }
    explicit operator bool() const { return ok(); }

    T& value() { return std::get<T>(value_); }
    const T& value() const { return std::get<T>(value_); }
    const std::string& error() const { return std::get<std::string>(value_); }

    T valueOr(T def) const { return ok() ? std::get<T>(value_) : std::move(def); }

private:
    std::variant<T, std::string> value_;
};

using ResultBool = Result<bool>;
using ResultString = Result<std::string>;

} // namespace slime
