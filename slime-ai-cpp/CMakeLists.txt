cmake_minimum_required(VERSION 3.20)
project(SlimeAICpp LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

# Single output directory per config so test binaries are easy to locate.
set(CMAKE_RUNTIME_OUTPUT_DIRECTORY ${CMAKE_BINARY_DIR}/bin)
set(CMAKE_RUNTIME_OUTPUT_DIRECTORY_RELEASE ${CMAKE_BINARY_DIR}/bin/Release)
set(CMAKE_RUNTIME_OUTPUT_DIRECTORY_DEBUG ${CMAKE_BINARY_DIR}/bin/Debug)

set(SLIME_THIRD_PARTY_DIR ${CMAKE_CURRENT_SOURCE_DIR}/third_party)
set(SLIME_NLOHMANN_DIR ${SLIME_THIRD_PARTY_DIR}/nlohmann)
set(SLIME_WEBVIEW2_DIR ${SLIME_THIRD_PARTY_DIR}/webview2_sdk)

if(MSVC)
    add_compile_options(/std:c++20 /permissive- /utf-8 /EHsc /W3 /bigobj)
    add_compile_definitions(_UNICODE UNICODE NOMINMAX WIN32_LEAN_AND_MEAN _CRT_SECURE_NO_WARNINGS)
endif()

enable_testing()

add_subdirectory(core)

# Feature modules (each is a static library + a CTest-registered unit test binary).
foreach(MODULE agent vault llm memory rag search web tools platform)
    add_subdirectory(modules/${MODULE})
endforeach()

# Desktop host executable (Win32 + WebView2 shell). Built once host/main.cpp exists.
if(EXISTS ${CMAKE_CURRENT_SOURCE_DIR}/host/main.cpp)
    add_subdirectory(host)
endif()

# Aggregate target: build every module test binary in one command.
add_custom_target(slime_all_tests)
foreach(T slime_agent_tests slime_vault_tests slime_llm_tests slime_memory_tests
         slime_rag_tests slime_search_tests slime_web_tests slime_tools_tests
         slime_platform_tests slime_core_tests)
    if(TARGET ${T})
        add_dependencies(slime_all_tests ${T})
    endif()
endforeach()
