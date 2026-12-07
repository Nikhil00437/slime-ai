import { join } from 'path';

/**
 * Root directory that contains the Python scraper (`scraper/api_server.py`).
 *
 * - Dev/unpackaged: the compiled main lives at `<root>/electron/out/electron/`,
 *   so the repo root is three levels up (same derivation as SITE_HTML).
 * - Packaged: electron-builder `extraResources` copies `scraper/` next to the
 *   app inside `<resources>/scraper/`, so the root is `process.resourcesPath`.
 */
export function resolveSidecarRoot(opts: {
  isPackaged: boolean;
  resourcesPath: string;
  moduleDir: string;
}): string {
  return opts.isPackaged ? opts.resourcesPath : join(opts.moduleDir, '..', '..', '..');
}
