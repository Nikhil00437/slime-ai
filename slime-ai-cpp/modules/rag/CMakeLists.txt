# slime_rag module — conversion details in modules/rag/CONVERSION.md
file(GLOB SLIME_RAG_SOURCES CONFIGURE_DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/*.cpp)
add_library(slime_rag STATIC placeholder.cpp ${SLIME_RAG_SOURCES})
target_include_directories(slime_rag PUBLIC
    ${CMAKE_CURRENT_SOURCE_DIR}
    ${CMAKE_SOURCE_DIR}/modules
)
target_link_libraries(slime_rag PUBLIC slime_core)

file(GLOB SLIME_RAG_TESTS CONFIGURE_DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/tests/*.cpp)
add_executable(slime_rag_tests ${SLIME_RAG_TESTS})
target_link_libraries(slime_rag_tests PRIVATE slime_rag)
add_test(NAME rag COMMAND $<TARGET_FILE:slime_rag_tests>)
