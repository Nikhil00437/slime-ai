# slime_agent module — conversion details in modules/agent/CONVERSION.md
file(GLOB SLIME_AGENT_SOURCES CONFIGURE_DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/*.cpp)
add_library(slime_agent STATIC placeholder.cpp ${SLIME_AGENT_SOURCES})
target_include_directories(slime_agent PUBLIC
    ${CMAKE_CURRENT_SOURCE_DIR}
    ${CMAKE_SOURCE_DIR}/modules
)
target_link_libraries(slime_agent PUBLIC slime_core)

file(GLOB SLIME_AGENT_TESTS CONFIGURE_DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/tests/*.cpp)
add_executable(slime_agent_tests ${SLIME_AGENT_TESTS})
target_link_libraries(slime_agent_tests PRIVATE slime_agent)
add_test(NAME agent COMMAND $<TARGET_FILE:slime_agent_tests>)
