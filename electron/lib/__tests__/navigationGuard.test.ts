import { describe, it, expect, vi } from 'vitest';
import type { BrowserWindow } from 'electron';
import { installNavigationGuard } from '../navigationGuard';

const APP_URL = 'file:///home/user/app/dist/index.html';

function harness() {
  const handlers = {
    navigate: null as ((event: { preventDefault(): void }, url: string) => void) | null,
    open: null as ((details: { url: string }) => { action: 'allow' | 'deny' }) | null,
  };
  const win = {
    webContents: {
      on: (_event: string, listener: (event: { preventDefault(): void }, url: string) => void) => {
        handlers.navigate = listener;
      },
      setWindowOpenHandler: (listener: (details: { url: string }) => { action: 'allow' | 'deny' }) => {
        handlers.open = listener;
      },
    },
  } as unknown as BrowserWindow;
  installNavigationGuard(win, APP_URL);
  return handlers;
}

describe('Electron navigation guard', () => {
  it('blocks navigations to remote origins so the renderer bridge cannot be reused', () => {
    const handlers = harness();
    const event = { preventDefault: vi.fn() };

    handlers.navigate!(event, 'https://evil.example/steal');
    expect(event.preventDefault).toHaveBeenCalledOnce();
  });

  it('allows same-document navigation within the app page', () => {
    const handlers = harness();
    const event = { preventDefault: vi.fn() };

    handlers.navigate!(event, 'file:///home/user/app/dist/index.html#settings');
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it('denies popup windows to remote origins', () => {
    const handlers = harness();

    expect(handlers.open!({ url: 'https://evil.example/' })).toEqual({ action: 'deny' });
    expect(handlers.open!({ url: APP_URL })).toEqual({ action: 'allow' });
  });
});
