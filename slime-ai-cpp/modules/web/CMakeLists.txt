# slime_web module — conversion details in modules/web/CONVERSION.md
file(GLOB SLIME_WEB_SOURCES CONFIGURE_DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/*.cpp)
add_library(slime_web STATIC placeholder.cpp ${SLIME_WEB_SOURCES})
target_include_directories(slime_web PUBLIC
    ${CMAKE_CURRENT_SOURCE_DIR}
    ${CMAKE_SOURCE_DIR}/modules
)
target_link_libraries(slime_web PUBLIC slime_core)

file(GLOB SLIME_WEB_TESTS CONFIGURE_DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/tests/*.cpp)
add_executable(slime_web_tests ${SLIME_WEB_TESTS})
target_link_libraries(slime_web_tests PRIVATE slime_web)
add_test(NAME web COMMAND $<TARGET_FILE:slime_web_tests>)
