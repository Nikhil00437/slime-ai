/**
 * Offline queue — "queue messages when offline" (HelpPalette lists it
 * as a Chat Setting). When a send fails with a network error, the
 * message is parked here (localStorage) and flushed when the browser
 * fires `online`.
 *
 * Pure module (ADR-0002): no React, no I/O beyond the injected
 * storage adapter. The App context wires it to `sendMessage`.
 */

import type { Attachment } from '../components/AttachmentInput';

/** A user message waiting to be sent once the network returns. */
export interface PendingMessage {
  id: string;
  conversationId: string;
  content: string;
  attachments?: Attachment[];
  personalityId?: string;
  timestamp: number;
}

const STORAGE_KEY = 'slime_offline_queue';

export interface StorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Default adapter — localStorage, guarded for SSR/quota. */
export const defaultStorage: StorageAdapter = {
  getItem: (key) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem: (key, value) => {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* storage full or unavailable — queue is best-effort */
    }
  },
};

/** Read the queue. Returns [] on any storage failure. */
export function getPendingMessages(storage: StorageAdapter = defaultStorage): PendingMessage[] {
  const raw = storage.getItem(STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Append a message to the queue. Returns the new queue length. */
export function enqueueMessage(
  message: PendingMessage,
  storage: StorageAdapter = defaultStorage,
): number {
  const queue = getPendingMessages(storage);
  queue.push(message);
  storage.setItem(STORAGE_KEY, JSON.stringify(queue));
  return queue.length;
}

/** Remove a message by id. Returns the new queue length. */
export function removeMessage(id: string, storage: StorageAdapter = defaultStorage): number {
  const queue = getPendingMessages(storage).filter((m) => m.id !== id);
  storage.setItem(STORAGE_KEY, JSON.stringify(queue));
  return queue.length;
}

/** Drop the whole queue (e.g. after a successful flush). */
export function clearQueue(storage: StorageAdapter = defaultStorage): void {
  storage.setItem(STORAGE_KEY, JSON.stringify([]));
}

/**
 * True when the error string looks like a network failure (fetch
 * failed, offline, timeout, DNS/connection refused). Mirrors the
 * network-error detection in `src/api/retry.ts`.
 */
export function isNetworkError(error: string): boolean {
  const lower = error.toLowerCase();
  const markers = ['fetch', 'network', 'offline', 'timeout', 'connection', 'econnrefused', 'enotfound', 'load failed'];
  return markers.some((m) => lower.includes(m));
}