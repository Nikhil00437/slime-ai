/**
 * Tool Flow — the seam between an assembled tool call and the user's
 * TOOL_SETTINGS.
 *
 * `requiresApproval` and `rule` are data, not behavior. The Tool Flow
 * decides what the orchestrator should do with each tool call:
 *   - `execute` — proceed to executeTool immediately
 *   - `needs-approval` — pause the turn, ask the user, then either
 *     execute (allow) or skip (deny)
 *   - `denied` — blocked by the user's `deny` rule; never runs and
 *     never prompts (policy beats the approval prompt)
 *
 * The per-tool `rule` (`ask` | `allow` | `deny`) always wins over the
 * static `requiresApproval` flag. This module is the single read of
 * both. Everything downstream — the orchestrator, the UI prompt, the
 * analytics — is driven by its decision.
 */
import { TOOL_SETTINGS, type ToolRule, type ToolSettings } from '../../types';

export type ToolFlowDecision =
  | { kind: 'execute' }
  | { kind: 'needs-approval'; reason: string }
  | { kind: 'denied'; toolName: string; reason: string };

/**
 * Decide what to do with a single tool call.
 *
 * Reads `TOOL_SETTINGS[name].enabled` first: a tool the user disabled is
 * denied even if its rule is `allow` or it does not require approval.
 * Then reads `TOOL_SETTINGS[name].rule`, then `TOOL_SETTINGS[name].requiresApproval`.
 * Tools that are not in `TOOL_SETTINGS` are treated as execute (they're
 * outside the user's configuration, so the conservative default is to run them).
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
  if (s.enabled === false) {
    return { kind: 'denied', toolName, reason: `${toolName} is disabled by the user` };
  }
  if (s.rule === 'deny') {
    return { kind: 'denied', toolName, reason: `${toolName} is blocked by your tool rules` };
  }
  if (s.rule === 'allow') return { kind: 'execute' };
  if (s.rule === 'ask' || s.requiresApproval === true) {
    return { kind: 'needs-approval', reason: `${toolName} requires user approval` };
  }
  return { kind: 'execute' };
}

/**
 * Decide the flow for a batch of tool calls. Strictest-wins: any
 * `deny` blocks the batch, else any `needs-approval` pauses it.
 */
export function decideToolFlowBatch(
  toolNames: string[],
  settingsOverride?: Record<string, ToolSettings>,
): ToolFlowDecision {
  let firstApproval: ToolFlowDecision | null = null;
  for (const name of toolNames) {
    const decision = decideToolFlow(name, settingsOverride);
    if (decision.kind === 'denied') return decision;
    if (decision.kind === 'needs-approval' && !firstApproval) firstApproval = decision;
  }
  return firstApproval ?? { kind: 'execute' };
}

/**
 * The set of tools the user has flagged as needing approval. The UI
 * (ToolPermissionPrompt, Settings) should derive its sensitive-tool
 * list from this, not from a hardcoded constant. `deny`-ruled tools
 * are listed too — they are the strictest form of "needs approval".
 */
export function getToolsRequiringApproval(
  settingsOverride?: Record<string, ToolSettings>,
): string[] {
  const settings = settingsOverride ?? TOOL_SETTINGS;
  return Object.entries(settings)
    .filter(([, s]) => s.requiresApproval === true || s.rule === 'ask' || s.rule === 'deny')
    .map(([name]) => name);
}

/**
 * Merge per-tool rule overrides (from user settings) into a base
 * settings map. Tools without a rule are returned untouched.
 */
export function applyToolRules(
  base: Record<string, ToolSettings>,
  rules: Record<string, ToolRule>,
): Record<string, ToolSettings> {
  return Object.fromEntries(
    Object.entries(base).map(([name, s]) => {
      const rule = rules[name];
      return [name, rule ? { ...s, rule } : s];
    }),
  );
}

/**
 * Overlay the user's enabled/disable toggles onto a settings map. This is
 * the runtime allowlist the orchestrator consults: the model may still emit
 * a tool the user disabled, so execution must be gated here rather than
 * only filtering the schema offered to the model.
 */
export function withEnabledTools(
  settings: Record<string, ToolSettings>,
  enabledTools: Record<string, boolean>,
): Record<string, ToolSettings> {
  return Object.fromEntries(
    Object.entries(settings).map(([name, s]) => [
      name,
      enabledTools[name] === false ? { ...s, enabled: false } : s,
    ]),
  );
}
