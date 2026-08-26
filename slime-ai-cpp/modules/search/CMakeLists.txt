# slime_search module — conversion details in modules/search/CONVERSION.md
file(GLOB SLIME_SEARCH_SOURCES CONFIGURE_DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/*.cpp)
add_library(slime_search STATIC placeholder.cpp ${SLIME_SEARCH_SOURCES})
target_include_directories(slime_search PUBLIC
    ${CMAKE_CURRENT_SOURCE_DIR}
    ${CMAKE_SOURCE_DIR}/modules
)
target_link_libraries(slime_search PUBLIC slime_core)

file(GLOB SLIME_SEARCH_TESTS CONFIGURE_DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/tests/*.cpp)
add_executable(slime_search_tests ${SLIME_SEARCH_TESTS})
target_link_libraries(slime_search_tests PRIVATE slime_search)
add_test(NAME search COMMAND $<TARGET_FILE:slime_search_tests>)
