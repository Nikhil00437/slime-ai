/**
 * Tool Flow — the seam between an assembled tool call and the user's
 * TOOL_SETTINGS.
 *
 * `requiresApproval` is data, not behavior. The Tool Flow decides what
 * the orchestrator should do with each tool call:
 *   - `execute` — proceed to executeTool immediately
 *   - `needs-approval` — pause the turn, ask the user, then either
 *     execute (allow) or skip (deny)
 *
 * This module is the single read of `requiresApproval`. Everything
 * downstream — the orchestrator, the UI prompt, the analytics — is
 * driven by its decision.
 */
import { TOOL_SETTINGS, type ToolSettings } from '../../types';

export type ToolFlowDecision =
  | { kind: 'execute' }
  | { kind: 'needs-approval'; reason: string };

/**
 * Decide what to do with a single tool call.
 *
 * Reads `TOOL_SETTINGS[name].requiresApproval`. Tools that are not in
 * `TOOL_SETTINGS` are treated as execute (they're outside the user's
 * configuration, so the conservative default is to run them).
 *
 * Tests can pass a custom `settingsOverride` map to control the decision
 * without mutating the global `TOOL_SETTINGS` object.
 */
export function decideToolFlow(
  toolName: string,
  settingsOverride?: Record<string, ToolSettings>,
): ToolFlowDecision {
  const settings = settingsOverride ?? TOOL_SETTINGS;
  const s = settings[toolName];
  if (!s) return { kind: 'execute' };
  if (s.requiresApproval === true) {
    return { kind: 'needs-approval', reason: `${toolName} requires user approval` };
  }
  return { kind: 'execute' };
}

/**
 * Decide the flow for a batch of tool calls. If any call needs
 * approval, the whole batch needs approval (atomic).
 */
export function decideToolFlowBatch(
  toolNames: string[],
  settingsOverride?: Record<string, ToolSettings>,
): ToolFlowDecision {
  for (const name of toolNames) {
    const decision = decideToolFlow(name, settingsOverride);
    if (decision.kind === 'needs-approval') return decision;
  }
  return { kind: 'execute' };
}

/**
 * The set of tools the user has flagged as needing approval. The UI
 * (ToolPermissionPrompt) should derive its sensitive-tool list from
 * this, not from a hardcoded constant.
 */
export function getToolsRequiringApproval(
  settingsOverride?: Record<string, ToolSettings>,
): string[] {
  const settings = settingsOverride ?? TOOL_SETTINGS;
  return Object.entries(settings)
    .filter(([, s]) => s.requiresApproval === true)
    .map(([name]) => name);
}
