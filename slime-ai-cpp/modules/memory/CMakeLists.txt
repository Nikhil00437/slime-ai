# slime_memory module — conversion details in modules/memory/CONVERSION.md
file(GLOB SLIME_MEMORY_SOURCES CONFIGURE_DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/*.cpp)
add_library(slime_memory STATIC placeholder.cpp ${SLIME_MEMORY_SOURCES})
target_include_directories(slime_memory PUBLIC
    ${CMAKE_CURRENT_SOURCE_DIR}
    ${CMAKE_SOURCE_DIR}/modules
)
target_link_libraries(slime_memory PUBLIC slime_core)

file(GLOB SLIME_MEMORY_TESTS CONFIGURE_DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/tests/*.cpp)
add_executable(slime_memory_tests ${SLIME_MEMORY_TESTS})
target_link_libraries(slime_memory_tests PRIVATE slime_memory)
add_test(NAME memory COMMAND $<TARGET_FILE:slime_memory_tests>)
