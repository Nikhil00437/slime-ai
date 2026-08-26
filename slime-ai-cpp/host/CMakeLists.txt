# Desktop host: Win32 window + WebView2 shell + IPC bridge + scraper
# sidecar supervisor. Ported from electron/main.ts, electron/preload.ts and
# electron/lib/* (see host/CONVERSION.md).
file(GLOB SLIME_HOST_SOURCES CONFIGURE_DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/*.cpp)

add_executable(slime_ai WIN32 ${SLIME_HOST_SOURCES})
target_include_directories(slime_ai PRIVATE
    ${CMAKE_CURRENT_SOURCE_DIR}
    ${CMAKE_SOURCE_DIR}
    ${CMAKE_SOURCE_DIR}/modules
    ${SLIME_NLOHMANN_DIR}
    ${SLIME_NLOHMANN_DIR}/..
    ${SLIME_WEBVIEW2_DIR}/include
)
target_link_libraries(slime_ai PRIVATE
    slime_core
    slime_agent
    slime_vault
    slime_llm
    slime_memory
    slime_rag
    slime_search
    slime_web
    slime_tools
    slime_platform
    ${SLIME_WEBVIEW2_DIR}/lib/WebView2Loader.dll.lib
    dwmapi.lib
    shlwapi.lib
    shell32.lib
    ole32.lib
    oleaut32.lib
    user32.lib
    gdi32.lib
    advapi32.lib
    psapi.lib
)

# Host also gets a headless test binary for IPC routing / service wiring.
file(GLOB SLIME_HOST_TESTS CONFIGURE_DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/tests/*.cpp)
if(SLIME_HOST_TESTS)
    add_executable(slime_host_tests ${SLIME_HOST_TESTS})
    target_include_directories(slime_host_tests PRIVATE
        ${CMAKE_CURRENT_SOURCE_DIR}
        ${CMAKE_SOURCE_DIR}
        ${CMAKE_SOURCE_DIR}/modules
        ${SLIME_NLOHMANN_DIR}
        ${SLIME_NLOHMANN_DIR}/..
    )
    target_link_libraries(slime_host_tests PRIVATE
        slime_core slime_agent slime_vault slime_llm slime_memory slime_rag
        slime_search slime_web slime_tools slime_platform
    )
    add_test(NAME host COMMAND $<TARGET_FILE:slime_host_tests>)
endif()

add_custom_command(TARGET slime_ai POST_BUILD
    COMMAND ${CMAKE_COMMAND} -E copy_if_different
        "${SLIME_WEBVIEW2_DIR}/lib/WebView2Loader.dll"
        "$<TARGET_FILE_DIR:slime_ai>/WebView2Loader.dll"
    COMMENT "Copying WebView2Loader.dll next to slime_ai.exe"
)
