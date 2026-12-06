import type { BrowserWindow } from 'electron';

/** Only the app's own file:// page may load; remote pages would inherit `window.slime`. */
export function isAllowedNavigation(target: string, appUrl: string): boolean {
  try {
    const next = new URL(target);
    const app = new URL(appUrl);
    return next.protocol === 'file:' && app.protocol === 'file:' &&
      next.host === app.host && next.pathname === app.pathname;
  } catch {
    return false;
  }
}

export function installNavigationGuard(win: BrowserWindow, appUrl: string): void {
  win.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedNavigation(url, appUrl)) event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(({ url }) => ({
    action: isAllowedNavigation(url, appUrl) ? 'allow' : 'deny',
  }));
}
