// The native desktop host (src-native) is Windows-only: WebView2, WinHTTP,
// and windows.h throughout. Fail fast with a clear message on other
// platforms instead of a confusing CMake/compiler error.
if (process.platform !== 'win32') {
  console.error(
    '[native] The native desktop build is Windows-only (WebView2/WinHTTP).\n' +
    '[native] Run this on Windows, or use `npm run dev` (web) / `npm run electron:dev` (cross-platform shell) instead.'
  );
  process.exit(1);
}
