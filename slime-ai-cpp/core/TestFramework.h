// Minimal single-header test framework used across all slime-ai-cpp modules.
// Mirrors the ergonomics of vitest closely enough that ported *.test.ts files
// translate mechanically:
//
//   SLIME_TEST("pricing", "estimates openai cost") { EXPECT_NEAR(x, y, 1e-9); }
//
// Define SLIME_TEST_MAIN in exactly one translation unit of a test binary.
#pragma once

#include <cmath>
#include <cstdint>
#include <cstdio>
#include <functional>
#include <string>
#include <vector>

namespace slime::test {

struct TestCase {
    const char* suite;
    const char* name;
    void (*fn)();
};

struct Registry {
    std::vector<TestCase> cases;
    static Registry& get() {
        static Registry r;
        return r;
    }
};

struct Registrar {
    Registrar(const char* suite, const char* name, void (*fn)()) {
        Registry::get().cases.push_back({suite, name, fn});
    }
};

struct FailureRecorder {
    bool failed = false;
    std::string message;
};

inline thread_local FailureRecorder* g_currentFailure = nullptr;

inline int runAll(const char* binaryName) {
    int failed = 0;
    int passed = 0;
    std::printf("[slime-test] %s: %zu test(s)\n", binaryName,
                Registry::get().cases.size());
    for (const auto& tc : Registry::get().cases) {
        FailureRecorder rec;
        g_currentFailure = &rec;
        try {
            tc.fn();
        } catch (const std::exception& ex) {
            rec.failed = true;
            rec.message = std::string("uncaught exception: ") + ex.what();
        } catch (...) {
            rec.failed = true;
            rec.message = "uncaught unknown exception";
        }
        g_currentFailure = nullptr;
        if (rec.failed) {
            ++failed;
            std::printf("  FAIL  %s > %s\n        %s\n", tc.suite, tc.name,
                        rec.message.c_str());
        } else {
            ++passed;
            std::printf("  ok    %s > %s\n", tc.suite, tc.name);
        }
    }
    std::printf("[slime-test] %d passed, %d failed\n", passed, failed);
    return failed == 0 ? 0 : 1;
}

// Thread-safe std::string formatting for failure messages.
inline void recordFailure(const std::string& msg) {
    if (g_currentFailure) {
        g_currentFailure->failed = true;
        if (g_currentFailure->message.empty())
            g_currentFailure->message = msg;
    } else {
        std::fprintf(stderr, "ASSERTION OUTSIDE TEST: %s\n", msg.c_str());
    }
}

} // namespace slime::test

#define SLIME_TEST_CAT_IMPL(a, b) a##b
#define SLIME_TEST_CAT(a, b) SLIME_TEST_CAT_IMPL(a, b)

#define SLIME_TEST(suite, name)                                              \
    static void SLIME_TEST_CAT(slime_test_fn_, __LINE__)();                  \
    static ::slime::test::Registrar SLIME_TEST_CAT(slime_test_reg_, __LINE__)( \
        suite, name, &SLIME_TEST_CAT(slime_test_fn_, __LINE__));             \
    static void SLIME_TEST_CAT(slime_test_fn_, __LINE__)()

#define SLIME_FAIL(msg)                                                      \
    do {                                                                     \
        ::slime::test::recordFailure(std::string(__FILE__ ":") +             \
                                     std::to_string(__LINE__) + ": " + msg); \
        return;                                                              \
    } while (0)

#define SLIME_EXPECT_IMPL(cond, text)                                        \
    do {                                                                     \
        if (!(cond))                                                         \
            SLIME_FAIL("EXPECT failed: " text);                              \
    } while (0)

#define EXPECT_TRUE(x) SLIME_EXPECT_IMPL((x), #x " is true")
#define EXPECT_FALSE(x) SLIME_EXPECT_IMPL(!(x), #x " is false")
#define EXPECT_EQ(a, b) SLIME_EXPECT_IMPL((a) == (b), #a " == " #b)
#define EXPECT_NE(a, b) SLIME_EXPECT_IMPL((a) != (b), #a " != " #b)
#define EXPECT_LT(a, b) SLIME_EXPECT_IMPL((a) < (b), #a " < " #b)
#define EXPECT_LE(a, b) SLIME_EXPECT_IMPL((a) <= (b), #a " <= " #b)
#define EXPECT_GT(a, b) SLIME_EXPECT_IMPL((a) > (b), #a " > " #b)
#define EXPECT_GE(a, b) SLIME_EXPECT_IMPL((a) >= (b), #a " >= " #b)

#define EXPECT_STREQ(a, b)                                                   \
    SLIME_EXPECT_IMPL(std::string(a) == std::string(b), #a " == " #b)

#define EXPECT_NEAR(a, b, eps)                                               \
    SLIME_EXPECT_IMPL(std::fabs((double)(a) - (double)(b)) <= (eps),         \
                      #a " ~= " #b)

#define EXPECT_THROW(stmt, ExType)                                           \
    do {                                                                     \
        bool caught_ = false;                                                \
        try {                                                                \
            (void)(stmt);                                                    \
        } catch (const ExType&) {                                            \
            caught_ = true;                                                  \
        } catch (...) {                                                      \
        }                                                                    \
        if (!caught_)                                                        \
            SLIME_FAIL("EXPECT_THROW failed: " #stmt " did not throw " #ExType); \
    } while (0)

#define EXPECT_NO_THROW(stmt)                                                \
    do {                                                                     \
        try {                                                                \
            (void)(stmt);                                                    \
        } catch (const std::exception& ex_) {                                \
            SLIME_FAIL(std::string("EXPECT_NO_THROW failed: ") + ex_.what()); \
        } catch (...) {                                                      \
            SLIME_FAIL("EXPECT_NO_THROW failed: unknown exception");         \
        }                                                                    \
    } while (0)

#ifdef SLIME_TEST_MAIN
int main() { return ::slime::test::runAll("slime-tests"); }
#endif
