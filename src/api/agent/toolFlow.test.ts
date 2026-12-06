/**
 * Tests for the Tool Flow seam.
 *
 * The orchestrator consults `decideToolFlow` for every tool call. The
 * decision is driven entirely by `TOOL_SETTINGS[name].requiresApproval`,
 * which means tests can substitute a custom settings map and assert
 * the orchestrator's behaviour without touching global state.
 */
import { describe, it, expect } from 'vitest';
import {
  decideToolFlow,
  decideToolFlowBatch,
  getToolsRequiringApproval,
  applyToolRules,
  withEnabledTools,
  type ToolFlowDecision,
} from './toolFlow';
import type { ToolSettings } from '../../types';

// A minimal settings map for tests. The real TOOL_SETTINGS is not
// mutated; we always pass an override.
const settings: Record<string, ToolSettings> = {
  bash: { enabled: true, requiresVault: false, description: 'Execute bash command', category: 'utility', requiresApproval: true },
  write_file: { enabled: true, requiresVault: true, description: 'Write files', category: 'filesystem' },
  read_file: { enabled: true, requiresVault: true, description: 'Read files', category: 'filesystem' },
  web_search: { enabled: true, requiresVault: false, description: 'Web search', category: 'web' },
};

describe('decideToolFlow', () => {
  it('returns "needs-approval" when the tool has requiresApproval: true', () => {
    const decision = decideToolFlow('bash', settings);
    expect(decision.kind).toBe('needs-approval');
    if (decision.kind === 'needs-approval') {
      expect(decision.reason).toContain('bash');
    }
  });

  it('returns "execute" when the tool has no requiresApproval flag', () => {
    const decision: ToolFlowDecision = decideToolFlow('write_file', settings);
    expect(decision).toEqual({ kind: 'execute' });
  });

  it('returns "execute" when the tool has requiresApproval: false', () => {
    const decision = decideToolFlow(
      'override',
      { override: { enabled: true, requiresVault: false, description: '', category: 'utility', requiresApproval: false } },
    );
    expect(decision).toEqual({ kind: 'execute' });
  });

  it('returns "execute" for tools not in the settings map (unknown tools)', () => {
    const decision = decideToolFlow('mystery_tool', settings);
    expect(decision).toEqual({ kind: 'execute' });
  });
});

describe('decideToolFlowBatch', () => {
  it('returns "execute" when no tool in the batch needs approval', () => {
    const decision = decideToolFlowBatch(['write_file', 'read_file', 'web_search'], settings);
    expect(decision).toEqual({ kind: 'execute' });
  });

  it('returns "needs-approval" if any tool in the batch needs it', () => {
    const decision = decideToolFlowBatch(['write_file', 'bash', 'read_file'], settings);
    expect(decision.kind).toBe('needs-approval');
  });

  it('returns "execute" for an empty batch', () => {
    const decision = decideToolFlowBatch([], settings);
    expect(decision).toEqual({ kind: 'execute' });
  });
});

describe('getToolsRequiringApproval', () => {
  it('returns the names of tools with requiresApproval: true', () => {
    const tools = getToolsRequiringApproval(settings);
    expect(tools).toEqual(['bash']);
  });

  it('returns an empty array when no tools require approval', () => {
    const tools = getToolsRequiringApproval({
      foo: { enabled: true, requiresVault: false, description: '', category: 'utility' },
    });
    expect(tools).toEqual([]);
  });
});

describe('decideToolFlow with per-tool rules', () => {
  it('rule "allow" executes even when requiresApproval is true', () => {
    const decision = decideToolFlow('bash', {
      bash: { enabled: true, requiresVault: false, description: '', category: 'utility', requiresApproval: true, rule: 'allow' },
    });
    expect(decision).toEqual({ kind: 'execute' });
  });

  it('rule "ask" prompts even when requiresApproval is false', () => {
    const decision = decideToolFlow('write_file', {
      write_file: { enabled: true, requiresVault: true, description: 'Write files', category: 'filesystem', rule: 'ask' },
    });
    expect(decision.kind).toBe('needs-approval');
  });

  it('rule "deny" blocks a tool that would otherwise run', () => {
    const decision = decideToolFlow('web_search', {
      web_search: { enabled: true, requiresVault: false, description: 'Web search', category: 'web', rule: 'deny' },
    });
    expect(decision).toEqual({ kind: 'denied', toolName: 'web_search', reason: expect.stringContaining('web_search') });
  });

  it('an unknown rule value falls back to the requiresApproval flag', () => {
    const decision = decideToolFlow('bash', {
      bash: { enabled: true, requiresVault: false, description: '', category: 'utility', requiresApproval: true, rule: 'maybe' as never },
    });
    expect(decision.kind).toBe('needs-approval');
  });
});

describe('decideToolFlowBatch with per-tool rules', () => {
  it('returns "denied" when any tool in the batch is blocked by rule', () => {
    const decision = decideToolFlowBatch(['write_file', 'web_search'], {
      write_file: { enabled: true, requiresVault: true, description: 'Write files', category: 'filesystem' },
      web_search: { enabled: true, requiresVault: false, description: 'Web search', category: 'web', rule: 'deny' },
    });
    expect(decision.kind).toBe('denied');
  });

  it('deny dominates needs-approval in a mixed batch', () => {
    const decision = decideToolFlowBatch(['bash', 'web_search'], {
      bash: { enabled: true, requiresVault: false, description: '', category: 'utility', requiresApproval: true },
      web_search: { enabled: true, requiresVault: false, description: 'Web search', category: 'web', rule: 'deny' },
    });
    expect(decision.kind).toBe('denied');
  });
});

describe('getToolsRequiringApproval with per-tool rules', () => {
  it('includes tools whose rule is "ask" or "deny"', () => {
    const tools = getToolsRequiringApproval({
      bash: { enabled: true, requiresVault: false, description: '', category: 'utility', rule: 'ask' },
      web_search: { enabled: true, requiresVault: false, description: 'Web search', category: 'web', rule: 'deny' },
      write_file: { enabled: true, requiresVault: true, description: 'Write files', category: 'filesystem' },
    });
    expect(tools).toEqual(['bash', 'web_search']);
  });
});

describe('applyToolRules', () => {
  it('merges rule overrides into a settings map', () => {
    const merged = applyToolRules(
      { bash: { enabled: true, requiresVault: false, description: '', category: 'utility' } },
      { bash: 'deny' },
    );
    expect(merged.bash?.rule).toBe('deny');
  });

  it('leaves tools without a rule untouched', () => {
    const base = { bash: { enabled: true, requiresVault: false, description: '', category: 'utility' as const, requiresApproval: true } };
    const merged = applyToolRules(base, {});
    expect(merged.bash).toEqual(base.bash);
    expect(merged.bash?.rule).toBeUndefined();
  });
});

describe('tool enablement', () => {
  it('denies a disabled tool even when its rule is allow', () => {
    const decision = decideToolFlow('run_code', {
      run_code: {
        enabled: false,
        requiresVault: false,
        description: 'Run code',
        category: 'utility',
        rule: 'allow',
      },
    });
    expect(decision.kind).toBe('denied');
    if (decision.kind === 'denied') {
      expect(decision.reason).toContain('disabled by the user');
    }
  });

  it('batch-denies when any tool is disabled', () => {
    const decision = decideToolFlowBatch(['calculate', 'run_code'], {
      calculate: { enabled: true, requiresVault: false, description: '', category: 'utility' },
      run_code: { enabled: false, requiresVault: false, description: 'Run code', category: 'utility' },
    });
    expect(decision.kind).toBe('denied');
  });

  it('withEnabledTools marks only disabled tools and leaves the rest untouched', () => {
    const base = {
      run_code: { enabled: true, requiresVault: false, description: 'Run', category: 'utility' as const },
      calculate: { enabled: true, requiresVault: false, description: 'Calc', category: 'utility' as const },
    };
    const merged = withEnabledTools(base, { run_code: false, calculate: true });
    expect(merged.run_code?.enabled).toBe(false);
    expect(merged.calculate?.enabled).toBe(true);
    expect(base.run_code?.enabled).toBe(true);
  });
});
