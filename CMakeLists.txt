cmake_minimum_required(VERSION 3.20)
project(SlimeAI LANGUAGES CXX C)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

# Global output directories
set(CMAKE_RUNTIME_OUTPUT_DIRECTORY ${CMAKE_BINARY_DIR}/bin)
set(CMAKE_RUNTIME_OUTPUT_DIRECTORY_RELEASE ${CMAKE_BINARY_DIR}/bin/Release)
set(CMAKE_RUNTIME_OUTPUT_DIRECTORY_DEBUG ${CMAKE_BINARY_DIR}/bin/Debug)
set(CMAKE_ARCHIVE_OUTPUT_DIRECTORY ${CMAKE_BINARY_DIR}/lib)

# Third-party directories
set(nlohmann_json_SOURCE_DIR ${CMAKE_CURRENT_SOURCE_DIR}/third_party/nlohmann)
set(webview2_sdk_SOURCE_DIR ${CMAKE_CURRENT_SOURCE_DIR}/third_party/webview2_sdk)

# Include src-native subdirectory
add_subdirectory(src-native)
