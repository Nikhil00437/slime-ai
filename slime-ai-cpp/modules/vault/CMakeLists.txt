# slime_vault module — conversion details in modules/vault/CONVERSION.md
file(GLOB SLIME_VAULT_SOURCES CONFIGURE_DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/*.cpp)
add_library(slime_vault STATIC placeholder.cpp ${SLIME_VAULT_SOURCES})
target_include_directories(slime_vault PUBLIC
    ${CMAKE_CURRENT_SOURCE_DIR}
    ${CMAKE_SOURCE_DIR}/modules
)
target_link_libraries(slime_vault PUBLIC slime_core)

file(GLOB SLIME_VAULT_TESTS CONFIGURE_DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/tests/*.cpp)
add_executable(slime_vault_tests ${SLIME_VAULT_TESTS})
target_link_libraries(slime_vault_tests PRIVATE slime_vault)
add_test(NAME vault COMMAND $<TARGET_FILE:slime_vault_tests>)
