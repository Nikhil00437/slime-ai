import { describe, it, expect } from 'vitest';
import { join } from 'path';
import { resolveSidecarRoot } from '../sidecarRoot';

describe('resolveSidecarRoot', () => {
  it('resolves the repo root from the compiled main module in dev', () => {
    const root = resolveSidecarRoot({
      isPackaged: false,
      resourcesPath: '/unused/resources',
      moduleDir: '/home/user/Slime-AI/electron/out/electron',
    });

    expect(join(root, 'scraper', 'api_server.py')).toBe('/home/user/Slime-AI/scraper/api_server.py');
  });

  it('resolves resourcesPath when packaged (extraResources layout)', () => {
    const root = resolveSidecarRoot({
      isPackaged: true,
      resourcesPath: '/opt/Slime AI/resources',
      moduleDir: '/opt/Slime AI/resources/app.asar/electron/out/electron',
    });

    expect(join(root, 'scraper', 'api_server.py')).toBe('/opt/Slime AI/resources/scraper/api_server.py');
  });
});
