/**
 * Tests for the public surface of `src/api/vault.ts`.
 *
 * The Vault module's deep functionality (FS Access handles,
 * IndexedDB fallback) needs the browser environment to be
 * bootstrapped, which is out of scope for unit tests. These
 * tests pin down the *initial* state of the module and the cheap
 * getters that callers depend on (e.g. AppContext's
 * `hasFileSystemAccess` check before showing the
 * "Connect Vault" button).
 */
import { describe, it, expect, beforeEach, beforeAll } from 'vitest';
import 'fake-indexeddb/auto';
import type { Conversation } from '../types';
import {
  getVaultState,
  isVaultConnected,
  isVaultFallbackMode,
  vaultSupportsFSA,
  hasFileSystemAccess,
  getVaultBrowserInfo,
  getVaultName,
  getVaultStorageInfo,
  vaultRegistryNames,
  initVault,
  saveConversationToVault,
} from './vault';
import { getIndexedDBVault } from './vaultFallback';

describe('vault — initial state and getters', () => {
  beforeEach(() => {
    // The module's currentVaultState is a singleton mutated by
    // initVault(). We rely on it being the default here because
    // no other test in this file calls initVault().
  });

  it('starts disconnected and not connected to any storage', () => {
    const state = getVaultState();
    expect(state.isConnected).toBe(false);
    expect(state.folderName).toBeNull();
    expect(state.storageInfo).toBeUndefined();
  });

  it('reports its disconnected status via isVaultConnected()', () => {
    expect(isVaultConnected()).toBe(false);
  });

  it('returns null from getVaultName() before the user connects a folder', () => {
    expect(getVaultName()).toBeNull();
  });

  it('returns null from getVaultStorageInfo() before initVault() runs', async () => {
    expect(await getVaultStorageInfo()).toBeNull();
  });

  it('exposes cheap capability flags that callers can gate on', () => {
    // These return the *cached* capability snapshot from
    // browserDetection — they should be booleans, not throw.
    expect(typeof vaultSupportsFSA()).toBe('boolean');
    expect(typeof isVaultFallbackMode()).toBe('boolean');
    expect(typeof hasFileSystemAccess()).toBe('boolean');
  });

  it('returns a browser info object with at least a `browser` field', () => {
    const info = getVaultBrowserInfo();
    expect(info).toBeDefined();
    expect(typeof info.browser).toBe('string');
  });
});

describe('vaultRegistryNames — multi-vault registry dedupe', () => {
  it('returns unique vault names in first-seen order', () => {
    expect(vaultRegistryNames([
      { key: 'Work', name: 'Work' },
      { key: 'Personal', name: 'Personal' },
    ])).toEqual(['Work', 'Personal']);
  });

  it('resolves the legacy `default` key to the handle name', () => {
    expect(vaultRegistryNames([
      { key: 'default', name: 'MyObsidianVault' },
      { key: 'Personal', name: 'Personal' },
    ])).toEqual(['MyObsidianVault', 'Personal']);
  });

  it('dedupes a `default` entry that duplicates a named entry', () => {
    expect(vaultRegistryNames([
      { key: 'default', name: 'Work' },
      { key: 'Work', name: 'Work' },
    ])).toEqual(['Work']);
  });

  it('returns an empty list for an empty registry', () => {
    expect(vaultRegistryNames([])).toEqual([]);
  });
});

describe('vault — attachment writes validate the conversation id first', () => {
  beforeAll(async () => {
    await initVault();
  });

  it('does not write blobs for an unsafe conversation id', async () => {
    const conv = {
      id: '../../escape',
      title: 'Evil',
      messages: [
        {
          id: 'm1',
          role: 'user',
          content: 'hi',
          model: '',
          provider: 'ollama',
          timestamp: 1700000000000,
          attachments: [
            {
              type: 'image',
              name: 'photo.png',
              url: 'data:image/png;base64,iVBORw0KGgo=',
              mimeType: 'image/png',
            },
          ],
        },
      ],
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
      modelId: 'llama3:8b',
      provider: 'ollama',
    } as unknown as Conversation;

    expect(await saveConversationToVault(conv)).toBe(false);
    const vault = getIndexedDBVault();
    expect(vault).not.toBeNull();
    expect(await vault!.readFile('attachments/../../escape/photo.png')).toBeNull();
  });
});
