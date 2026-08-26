# src-native/CMakeLists.txt
# Core Native Library & Executables for Slime-AI C++ Host

# 1. Core Static Library
add_library(slime_core STATIC
    utils/AppPaths.cpp
    utils/AppPaths.h
    utils/StringUtils.cpp
    utils/StringUtils.h
    utils/Logger.cpp
    utils/Logger.h
    bridge/IpcChannels.h
    bridge/JsBridgeScript.h
    bridge/IpcDispatcher.cpp
    bridge/IpcDispatcher.h
    vault/ConversationTypes.h
    vault/Serializer.cpp
    vault/Serializer.h
    vault/VaultStore.cpp
    vault/VaultStore.h
    llm/ProviderTypes.h
    llm/StreamClient.cpp
    llm/StreamClient.h
    llm/ProviderDetect.cpp
    llm/ProviderDetect.h
    llm/ChatService.cpp
    llm/ChatService.h
    sidecar/SidecarStatus.h
    sidecar/ScraperSupervisor.cpp
    sidecar/ScraperSupervisor.h
    app/AppWindow.cpp
    app/AppWindow.h
    app/WebViewHost.cpp
    app/WebViewHost.h
)

target_include_directories(slime_core PUBLIC
    ${CMAKE_CURRENT_SOURCE_DIR}
    ${CMAKE_CURRENT_SOURCE_DIR}/..
    ${nlohmann_json_SOURCE_DIR}
    ${nlohmann_json_SOURCE_DIR}/..
    ${webview2_sdk_SOURCE_DIR}/build/native/include
)

# Compiler flags and preprocessor definitions for MSVC
if(MSVC)
    target_compile_options(slime_core PUBLIC
        /std:c++20
        /permissive-
        /utf-8
        /EHsc
        /W4
        /bigobj
    )
    target_compile_definitions(slime_core PUBLIC
        _UNICODE
        UNICODE
        NOMINMAX
        WIN32_LEAN_AND_MEAN
        _CRT_SECURE_NO_WARNINGS
    )
endif()

# Link system and third-party libraries
target_link_libraries(slime_core PUBLIC
    ${webview2_sdk_SOURCE_DIR}/build/native/x64/WebView2Loader.dll.lib
    dwmapi.lib
    winhttp.lib
    shlwapi.lib
    shell32.lib
    ole32.lib
    oleaut32.lib
    user32.lib
    gdi32.lib
    advapi32.lib
    psapi.lib
)

# 2. Main Windows Application Executable (Win32)
add_executable(slime-ai WIN32
    app/main.cpp
)
target_link_libraries(slime-ai PRIVATE slime_core)

# 3. Native Unit & Integration Test Runner (Console)
add_executable(slime-ai-tests
    test/TestMain.cpp
)
target_link_libraries(slime-ai-tests PRIVATE slime_core)

# 4. Performance & Resource Benchmark Harness (Console)
add_executable(slime-ai-benchmark
    benchmark/BenchmarkMain.cpp
)
target_link_libraries(slime-ai-benchmark PRIVATE slime_core)

# 5. Challenger 1 Adversarial Stress Test Suite (Console)
add_executable(slime-ai-adversarial-tests
    test/AdversarialTests.cpp
)
target_link_libraries(slime-ai-adversarial-tests PRIVATE slime_core)

# 6. Challenger 2 Adversarial Stress Test Suite (Console)
add_executable(slime-ai-challenger2
    test/Challenger2Test.cpp
)
target_link_libraries(slime-ai-challenger2 PRIVATE slime_core)

# 7. Post-Build: Copy WebView2Loader.dll alongside all output binaries
foreach(TARGET_NAME slime-ai slime-ai-tests slime-ai-benchmark slime-ai-adversarial-tests slime-ai-challenger2)
    add_custom_command(TARGET ${TARGET_NAME} POST_BUILD
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
            "${webview2_sdk_SOURCE_DIR}/build/native/x64/WebView2Loader.dll"
            "$<TARGET_FILE_DIR:${TARGET_NAME}>/WebView2Loader.dll"
        COMMENT "Copying WebView2Loader.dll to target directory for ${TARGET_NAME}"
    )
endforeach()
