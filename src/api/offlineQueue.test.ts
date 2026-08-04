/**
 * Offline queue — unit tests for the pure module (ADR-0002).
 */

import { describe, it, expect } from 'vitest';
import {
  PendingMessage,
  enqueueMessage,
  getPendingMessages,
  removeMessage,
  clearQueue,
  isNetworkError,
  StorageAdapter,
} from './offlineQueue';

/** In-memory storage adapter for tests. */
function memoryStorage(): StorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
  };
}

const msg = (id: string, content = 'hello'): PendingMessage => ({
  id,
  conversationId: 'conv-1',
  content,
  timestamp: 1,
});

describe('offlineQueue', () => {
  it('starts empty', () => {
    expect(getPendingMessages(memoryStorage())).toEqual([]);
  });

  it('enqueues and reads back messages', () => {
    const storage = memoryStorage();
    enqueueMessage(msg('a'), storage);
    enqueueMessage(msg('b', 'world'), storage);
    const queue = getPendingMessages(storage);
    expect(queue).toHaveLength(2);
    expect(queue[0]?.content).toBe('hello');
    expect(queue[1]?.content).toBe('world');
  });

  it('removes a message by id', () => {
    const storage = memoryStorage();
    enqueueMessage(msg('a'), storage);
    enqueueMessage(msg('b'), storage);
    expect(removeMessage('a', storage)).toBe(1);
    expect(getPendingMessages(storage).map((m) => m.id)).toEqual(['b']);
  });

  it('clears the whole queue', () => {
    const storage = memoryStorage();
    enqueueMessage(msg('a'), storage);
    clearQueue(storage);
    expect(getPendingMessages(storage)).toEqual([]);
  });

  it('returns [] on corrupt storage', () => {
    const storage = memoryStorage();
    storage.setItem('slime_offline_queue', '{not json');
    expect(getPendingMessages(storage)).toEqual([]);
  });

  it('detects network errors', () => {
    expect(isNetworkError('Failed to fetch')).toBe(true);
    expect(isNetworkError('NetworkError when attempting to fetch resource')).toBe(true);
    expect(isNetworkError('Request timeout after 60000ms')).toBe(true);
    expect(isNetworkError('ECONNREFUSED')).toBe(true);
    expect(isNetworkError('Invalid API key')).toBe(false);
    expect(isNetworkError('Rate limit exceeded')).toBe(false);
  });
});