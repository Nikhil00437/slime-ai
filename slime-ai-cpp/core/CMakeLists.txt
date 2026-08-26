# Foundation library shared by every module: utilities, HTTP client, storage,
# and the ported domain model (src/types.ts).
file(GLOB SLIME_CORE_SOURCES ${CMAKE_CURRENT_SOURCE_DIR}/*.cpp)

add_library(slime_core STATIC ${SLIME_CORE_SOURCES})
target_include_directories(slime_core PUBLIC
    ${CMAKE_CURRENT_SOURCE_DIR}
    ${CMAKE_CURRENT_SOURCE_DIR}/..
    ${SLIME_NLOHMANN_DIR}
    ${SLIME_NLOHMANN_DIR}/..
)
target_link_libraries(slime_core PUBLIC bcrypt.lib)

# Smoke tests for the foundation itself.
file(GLOB SLIME_CORE_TEST_SOURCES ${CMAKE_CURRENT_SOURCE_DIR}/tests/*.cpp)
add_executable(slime_core_tests ${SLIME_CORE_TEST_SOURCES})
target_include_directories(slime_core_tests PRIVATE
    ${CMAKE_CURRENT_SOURCE_DIR}
    ${SLIME_NLOHMANN_DIR}
    ${SLIME_NLOHMANN_DIR}/..
)
target_link_libraries(slime_core_tests PRIVATE slime_core)
add_test(NAME core COMMAND slime_core_tests)
