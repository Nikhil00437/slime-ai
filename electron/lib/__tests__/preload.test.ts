import { describe, it, expect, vi } from 'vitest';

type Listener = (event: unknown, maximized: boolean) => void;

const hoisted = vi.hoisted(() => {
  const listeners = new Map<string, Set<Listener>>();
  const ipcRenderer = {
    on: (channel: string, listener: Listener) => {
      if (!listeners.has(channel)) listeners.set(channel, new Set());
      listeners.get(channel)!.add(listener);
    },
    removeListener: (channel: string, listener: Listener) => {
      listeners.get(channel)?.delete(listener);
    },
    send: () => undefined,
    invoke: async () => false,
  };
  return { listeners, ipcRenderer, exposed: { api: null as unknown } };
});

vi.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: (_name: string, api: unknown) => {
      hoisted.exposed.api = api;
    },
  },
  ipcRenderer: hoisted.ipcRenderer,
}));

import '../../preload';

type PreloadApi = {
  onWindowMaximizedChanged: (cb: (maximized: boolean) => void) => () => void;
};

function emit(channel: string, value: boolean) {
  hoisted.listeners.get(channel)?.forEach((listener) => listener({}, value));
}

describe('preload onWindowMaximizedChanged', () => {
  it('returns an unsubscribe that removes the ipc listener', () => {
    const api = hoisted.exposed.api as PreloadApi;
    const cb = vi.fn();

    const unsubscribe = api.onWindowMaximizedChanged(cb);
    expect(typeof unsubscribe).toBe('function');

    emit('window:maximized-changed', true);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledWith(true);

    unsubscribe();
    expect(hoisted.listeners.get('window:maximized-changed')?.size ?? 0).toBe(0);

    emit('window:maximized-changed', false);
    expect(cb).toHaveBeenCalledTimes(1);
  });
});
