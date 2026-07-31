#!/usr/bin/env node

/**
 * Pre-flight check for the Bombadil test harness.
 *
 * Bombadil only supports macOS and Linux (x86_64). On Windows,
 * run it inside WSL2. This script prints a clear message when
 * the platform is unsupported, so the "test:harness" scripts
 * fail informatively instead of with the cryptic "unsupported
 * platform win32-x64" error.
 *
 * Usage:
 *   node scripts/check-harness.mjs
 *   node scripts/check-harness.mjs && bombadil test ...
 */

const supported = ["darwin", "linux"];
const platform = process.platform;

if (!supported.includes(platform)) {
  console.error(`
╔══════════════════════════════════════════════════════════════╗
║  Bombadil requires macOS or Linux (x86_64)                  ║
║                                                             ║
║  You are on: ${platform.padEnd(37)}║
║                                                             ║
║  On Windows:                                                ║
║    • Install WSL2 (docs.microsoft.com/wsl/install)          ║
║    • Clone the repo in WSL2                                 ║
║    • Run: npm run test:harness                              ║
║                                                             ║
║  In CI:                                                     ║
║    • Use ubuntu-latest GitHub runner                        ║
║    • Run: npm run test:harness                              ║
╚══════════════════════════════════════════════════════════════╝
`);
  process.exit(1);
}

console.log(`[harness] Platform ${platform} is supported.`);
process.exit(0);
