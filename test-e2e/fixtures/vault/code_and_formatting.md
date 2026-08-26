---
id: "conv-code-003"
title: "Code Blocks and Markdown Formatting"
model: "qwen2.5:latest"
formatVersion: 1
provider: "ollama"
createdAt: 1773563000000
updatedAt: 1773563500000
---

## User (3/15/2026, 10:20:00 AM)

Show me how to implement a C++ RAII Job Object handle wrapper.

## Assistant (3/15/2026, 10:21:00 AM)

Here is a modern C++20 RAII wrapper for a Windows Job Object:

```cpp
#include <windows.h>
#include <stdexcept>

class ScopedJobObject {
public:
    ScopedJobObject() {
        hJob_ = CreateJobObjectW(nullptr, nullptr);
        if (!hJob_) {
            throw std::runtime_error("Failed to create Job Object");
        }
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION info = {};
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        SetInformationJobObject(
            hJob_,
            JobObjectExtendedLimitInformation,
            &info,
            sizeof(info)
        );
    }

    ~ScopedJobObject() {
        if (hJob_) {
            CloseHandle(hJob_);
        }
    }

    HANDLE get() const noexcept { return hJob_; }

private:
    HANDLE hJob_ = nullptr;
};
```

### Key Benefits
- **Deterministic teardown**: When the parent process terminates, Windows terminates all children in the job tree automatically.
- **Zero zombie processes**: Survives hard crashes and `SIGKILL`.
