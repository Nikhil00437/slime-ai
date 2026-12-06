import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

describe('native runner', () => {
  const root = process.cwd();
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'slime-native-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it.skipIf(process.platform === 'win32')('runs a native binary and forwards its exit code', () => {
    const bin = path.join(dir, 'slime-ai-tests');
    writeFileSync(bin, '#!/bin/sh\necho "native-ok $@"\nexit 7\n', { mode: 0o755 });

    const result = spawnSync(
      process.execPath,
      [path.join(root, 'scripts/native-runner.mjs'), 'slime-ai-tests', 'arg1'],
      { env: { ...process.env, SLIME_NATIVE_BIN_DIR: dir }, encoding: 'utf8' }
    );

    expect(result.stdout).toContain('native-ok arg1');
    expect(result.status).toBe(7);
  });

  it.skipIf(process.platform === 'win32')('exits non-zero when the binary is missing', () => {
    const result = spawnSync(
      process.execPath,
      [path.join(root, 'scripts/native-runner.mjs'), 'does-not-exist'],
      { env: { ...process.env, SLIME_NATIVE_BIN_DIR: dir }, encoding: 'utf8' }
    );

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Failed to run');
  });
});