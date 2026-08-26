# slime_llm module — conversion details in modules/llm/CONVERSION.md
file(GLOB SLIME_LLM_SOURCES CONFIGURE_DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/*.cpp)
add_library(slime_llm STATIC placeholder.cpp ${SLIME_LLM_SOURCES})
target_include_directories(slime_llm PUBLIC
    ${CMAKE_CURRENT_SOURCE_DIR}
    ${CMAKE_SOURCE_DIR}/modules
)
target_link_libraries(slime_llm PUBLIC slime_core)

file(GLOB SLIME_LLM_TESTS CONFIGURE_DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/tests/*.cpp)
add_executable(slime_llm_tests ${SLIME_LLM_TESTS})
target_link_libraries(slime_llm_tests PRIVATE slime_llm)
add_test(NAME llm COMMAND $<TARGET_FILE:slime_llm_tests>)
