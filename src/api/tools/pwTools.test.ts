import { describe, it, expect } from 'vitest';
import { AVAILABLE_TOOLS, handleToolExecution } from './toolDispatcher';

describe('removed Playwright CLI stub tools', () => {
  it('does not advertise pw_browser or pw_run to the model', () => {
    const names = AVAILABLE_TOOLS.map((tool) => tool.function.name);
    expect(names).not.toContain('pw_browser');
    expect(names).not.toContain('pw_run');
  });

  it('returns an error instead of fake success if a stale model still calls them', async () => {
    for (const name of ['pw_browser', 'pw_run'] as const) {
      const result = await handleToolExecution(name, { action: 'open', target: 'http://127.0.0.1:11434', command: 'open' });
      expect(result.success).not.toBe(true);
      expect(result.error).toContain('not implemented');
    }
  });
});
