import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  VaultStore,
  type VaultStatus,
} from '../vaultStore';
import type { Conversation, ChatMessage, ProviderType } from '../../../src/types';

function makeConversation(id: string, title: string): Conversation {
  const msg: ChatMessage = {
    id: 'm1',
    role: 'user',
    content: `hello from ${id}`,
    model: '',
    provider: 'ollama' as ProviderType,
    timestamp: 1700000000000,
  };
  return {
    id,
    title,
    messages: [msg],
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    modelId: 'llama3:8b',
    provider: 'ollama' as ProviderType,
  };
}

describe('VaultStore (Node fs)', () => {
  let dir: string;
  let store: VaultStore;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'slime-vault-'));
    store = new VaultStore(dir);
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('reports disconnected before init and connected after', async () => {
    const before: VaultStatus = store.status();
    expect(before.connected).toBe(false);
    await store.init();
    expect(store.status().connected).toBe(true);
    expect(store.status().folderName).toBe(dir);
  });

  it('saves and lists conversations', async () => {
    await store.init();
    await store.saveConversation(makeConversation('c1', 'First'));
    await store.saveConversation(makeConversation('c2', 'Second'));

    const list = await store.listConversations();
    expect(list).toHaveLength(2);
    const titles = list.map((c) => c.title).sort();
    expect(titles).toEqual(['First', 'Second']);
  });

  it('round-trips a conversation through save/load', async () => {
    await store.init();
    const conv = makeConversation('c1', 'RoundTrip');
    await store.saveConversation(conv);

    const loaded = await store.loadConversation('c1');
    expect(loaded).not.toBeNull();
    expect(loaded!.messages[0].content).toBe('hello from c1');
  });

  it('returns null when loading a missing conversation', async () => {
    await store.init();
    expect(await store.loadConversation('nope')).toBeNull();
  });

  it('deletes a conversation', async () => {
    await store.init();
    await store.saveConversation(makeConversation('c1', 'ToDelete'));
    expect(await store.loadConversation('c1')).not.toBeNull();
    await store.deleteConversation('c1');
    expect(await store.loadConversation('c1')).toBeNull();
  });

  it('does not load or delete a different conversation via a suffix id', async () => {
    await store.init();
    await store.saveConversation(makeConversation('x-1', 'Owner'));

    expect(await store.loadConversation('1')).toBeNull();
    expect(await store.deleteConversation('1')).toBe(false);
    expect(await store.loadConversation('x-1')).not.toBeNull();
  });

  it('rejects unsafe ids on load/delete without touching files', async () => {
    await store.init();
    await store.saveConversation(makeConversation('c1', 'First'));

    for (const id of ['', '..', '../../escape']) {
      expect(await store.loadConversation(id)).toBeNull();
      expect(await store.deleteConversation(id)).toBe(false);
    }
    expect(await store.loadConversation('c1')).not.toBeNull();
  });

  it('refuses to save a conversation whose id could escape the chats directory', async () => {
    await store.init();
    for (const id of ['../../escape', '..\\..\\escape', '..', '.']) {
      expect(await store.saveConversation(makeConversation(id, 'Evil'))).toBe(false);
    }
    expect(existsSync(join(dir, 'escape.md'))).toBe(false);
  });

  it('sorts conversations by updatedAt descending', async () => {
    await store.init();
    const older = makeConversation('old', 'Old');
    older.updatedAt = 1000;
    const newer = makeConversation('new', 'New');
    newer.updatedAt = 9999;
    await store.saveConversation(older);
    await store.saveConversation(newer);
    const list = await store.listConversations();
    expect(list[0].id).toBe('new');
  });
});
