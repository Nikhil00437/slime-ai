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
