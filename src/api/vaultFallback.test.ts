import { describe, it, expect, vi } from 'vitest';
import { IndexedDBVault } from './vaultFallback';

type FakeRequest = {
  onsuccess: ((event: Event) => void) | null;
  onerror: ((event: Event) => void) | null;
};

type FakeTx = {
  objectStore: (name: string) => {
    put: (value: unknown) => FakeRequest;
    delete: (key: string) => FakeRequest;
    clear: () => FakeRequest;
  };
  oncomplete: ((event: Event) => void) | null;
  onerror: ((event: Event) => void) | null;
  onabort: ((event: Event) => void) | null;
  error: unknown;
  abort: () => void;
};

function installFakeTransaction(): { vault: IndexedDBVault; tx: FakeTx; state: { requestSuccessDelivered: boolean } } {
  const vault = new IndexedDBVault('test-db', 'files', 'metadata');
  const state = { requestSuccessDelivered: false };
  const request: FakeRequest = { onsuccess: null, onerror: null };

  const store = {
    put: vi.fn(() => {
      // A real put request completes before the transaction commits. The old
      // saveFile resolved from this request; the new one must wait for tx.oncomplete.
      queueMicrotask(() => {
        state.requestSuccessDelivered = true;
        request.onsuccess?.(new Event('success'));
      });
      return request;
    }),
    delete: vi.fn(() => request),
    clear: vi.fn(() => request),
  };

  const tx: FakeTx = {
    objectStore: () => store,
    oncomplete: null,
    onerror: null,
    onabort: null,
    error: null,
    abort: vi.fn(),
  };

  (vault as unknown as { db: unknown }).db = { transaction: () => tx };

  return { vault, tx, state };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('IndexedDBVault write durability', () => {
  it('does not resolve before the transaction commits', async () => {
    const { vault, tx, state } = installFakeTransaction();

    const promise = vault.saveFile('a.txt', new ArrayBuffer(4));
    let settled = false;
    void promise.then(() => {
      settled = true;
    });

    await tick();
    expect(state.requestSuccessDelivered).toBe(true);
    // The request succeeded, but the transaction is still open: the old code
    // resolved here and reported a write that might be rolled back.
    expect(settled).toBe(false);

    tx.oncomplete?.(new Event('complete'));
    await promise;
    expect(settled).toBe(true);
  });

  it('rejects when the transaction aborts after the request succeeds', async () => {
    const { vault, tx, state } = installFakeTransaction();

    const promise = vault.saveFile('a.txt', new ArrayBuffer(4));
    await tick();
    expect(state.requestSuccessDelivered).toBe(true);

    tx.error = new Error('QuotaExceededError');
    tx.onabort?.(new Event('abort'));

    await expect(promise).rejects.toThrow('QuotaExceededError');
  });
});