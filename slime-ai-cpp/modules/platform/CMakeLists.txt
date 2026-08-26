# slime_platform module — conversion details in modules/platform/CONVERSION.md
file(GLOB SLIME_PLATFORM_SOURCES CONFIGURE_DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/*.cpp)
add_library(slime_platform STATIC placeholder.cpp ${SLIME_PLATFORM_SOURCES})
target_include_directories(slime_platform PUBLIC
    ${CMAKE_CURRENT_SOURCE_DIR}
    ${CMAKE_SOURCE_DIR}/modules
)
target_link_libraries(slime_platform PUBLIC slime_core)

file(GLOB SLIME_PLATFORM_TESTS CONFIGURE_DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/tests/*.cpp)
add_executable(slime_platform_tests ${SLIME_PLATFORM_TESTS})
target_link_libraries(slime_platform_tests PRIVATE slime_platform)
add_test(NAME platform COMMAND $<TARGET_FILE:slime_platform_tests>)
