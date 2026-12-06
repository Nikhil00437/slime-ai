// Cross-platform launcher for the native binaries produced by CMake.
// The build output is build/bin/Release/<name>(.exe on Windows). Using a
// small Node launcher keeps the npm scripts working on POSIX shells, where
// the previous Windows-only build\bin\Release\... paths failed.
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const binDir = process.env.SLIME_NATIVE_BIN_DIR
  ? path.resolve(process.env.SLIME_NATIVE_BIN_DIR)
  : path.resolve(process.cwd(), 'build/bin/Release');
const extension = process.platform === 'win32' ? '.exe' : '';
const [binary, ...args] = process.argv.slice(2);

if (!binary) {
  console.error('usage: node scripts/native-runner.mjs <binary> [args...]');
  process.exit(2);
}

const target = path.join(binDir, `${binary}${extension}`);
const result = spawnSync(target, args, { stdio: 'inherit' });

if (result.error) {
  console.error(`Failed to run ${target}: ${result.error.message}`);
  process.exit(1);
}

process.exit(result.status ?? 1);