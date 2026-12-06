/**
 * Tests for the vault backup envelope.
 *
 * The backup file is a versioned envelope so future formats can be
 * distinguished (and rejected) on import. `isBackupEnvelope` is the
 * trust-boundary guard: the Sidebar import path validates the whole
 * file before touching any state.
 */
import { describe, it, expect } from 'vitest';
import { buildBackup, isBackupEnvelope, BackupEnvelope } from './backup';
import type { RagStoreSnapshot } from '../rag/store';

const rag: RagStoreSnapshot = {
  documents: {},
  chunks: {},
  knowledgeBases: {},
};

const envelope: BackupEnvelope = {
  version: 1,
  exportedAt: 123,
  conversations: [],
  settings: { temperature: 0.5 },
  userMemory: null,
  toolLevels: {},
  rag,
};

describe('buildBackup', () => {
  it('wraps the payload in a versioned envelope with a timestamp', () => {
    const backup = buildBackup({
      conversations: [],
      settings: { temperature: 0.5 },
      userMemory: null,
      toolLevels: {},
      rag,
    });
    expect(backup.version).toBe(1);
    expect(backup.exportedAt).toBeGreaterThan(0);
    expect(backup.conversations).toEqual([]);
    expect(backup.toolLevels).toEqual({});
    expect(backup.rag).toEqual(rag);
  });
});

describe('isBackupEnvelope', () => {
  it('accepts a valid full envelope', () => {
    expect(isBackupEnvelope(envelope)).toBe(true);
  });

  it('accepts legacy partial payloads (conversations and/or settings)', () => {
    expect(isBackupEnvelope({ conversations: [] })).toBe(true);
    expect(isBackupEnvelope({ settings: { temperature: 0.7 } })).toBe(true);
    expect(isBackupEnvelope({})).toBe(true);
  });

  it('rejects non-objects and null', () => {
    expect(isBackupEnvelope(null)).toBe(false);
    expect(isBackupEnvelope('backup')).toBe(false);
    expect(isBackupEnvelope(42)).toBe(false);
    expect(isBackupEnvelope(undefined)).toBe(false);
  });

  it('rejects unknown future versions', () => {
    expect(isBackupEnvelope({ ...envelope, version: 2 })).toBe(false);
  });

  it('rejects malformed sections', () => {
    expect(isBackupEnvelope({ ...envelope, conversations: 'nope' })).toBe(false);
    expect(isBackupEnvelope({ ...envelope, settings: [] })).toBe(false);
    expect(isBackupEnvelope({ ...envelope, toolLevels: 'nope' })).toBe(false);
    expect(isBackupEnvelope({ ...envelope, userMemory: 'nope' })).toBe(false);
    expect(isBackupEnvelope({ ...envelope, rag: [] })).toBe(false);
  });
});
