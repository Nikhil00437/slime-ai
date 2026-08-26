import type { SlimeApi } from '../../electron/preload';

declare global {
  interface Window {
    slime?: SlimeApi;
  }
}

export {};