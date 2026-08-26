# slime_tools module — conversion details in modules/tools/CONVERSION.md
file(GLOB SLIME_TOOLS_SOURCES CONFIGURE_DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/*.cpp)
add_library(slime_tools STATIC placeholder.cpp ${SLIME_TOOLS_SOURCES})
target_include_directories(slime_tools PUBLIC
    ${CMAKE_CURRENT_SOURCE_DIR}
    ${CMAKE_SOURCE_DIR}/modules
)
target_link_libraries(slime_tools PUBLIC slime_core)

file(GLOB SLIME_TOOLS_TESTS CONFIGURE_DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/tests/*.cpp)
add_executable(slime_tools_tests ${SLIME_TOOLS_TESTS})
target_link_libraries(slime_tools_tests PRIVATE slime_tools)
add_test(NAME tools COMMAND $<TARGET_FILE:slime_tools_tests>)
