import { describe, it, expect, vi } from 'vitest';
import type { BrowserWindow } from 'electron';
import { installMaximizeNotifier } from '../windowTracking';

function fakeWin(maximized = true) {
  const handlers = new Map<string, () => void>();
  const send = vi.fn();
  const win = {
    isDestroyed: () => false,
    isMaximized: () => maximized,
    on: (event: string, listener: () => void) => {
      handlers.set(event, listener);
      return win;
    },
    webContents: { send },
  } as unknown as BrowserWindow;
  return { win, handlers, send };
}

describe('installMaximizeNotifier', () => {
  it('attaches maximize listeners only once per window', () => {
    const { win, handlers, send } = fakeWin();

    installMaximizeNotifier(win);
    installMaximizeNotifier(win);

    expect(handlers.size).toBe(2);
    handlers.get('maximize')!();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('window:maximized-changed', true);
  });
});
