import type { BrowserWindow } from 'electron';
import { IPC } from './ipcChannels';

const installed = new WeakSet<BrowserWindow>();

/** Push maximize-state changes to the renderer so the max/restore icon stays in sync. Attaches once per window. */
export function installMaximizeNotifier(win: BrowserWindow): void {
  if (installed.has(win)) return;
  installed.add(win);
  const notify = () => {
    if (!win.isDestroyed()) {
      win.webContents.send(IPC.WINDOW_MAXIMIZED_CHANGED, win.isMaximized());
    }
  };
  win.on('maximize', notify);
  win.on('unmaximize', notify);
}
