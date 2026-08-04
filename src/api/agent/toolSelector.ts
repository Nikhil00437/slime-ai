/**
 * Tool selector — port of Odysseus's `_ADMIN_KEYWORDS` + `_detect_admin_intent`.
 *
 * The agent orchestrator can ship a smaller, more focused system
 * prompt if it knows the user is unlikely to need the admin/management
 * tools this turn. This module decides which tools the LLM sees
 * based on the *last user message*:
 *
 *   - **Base tools** are always available (filesystem, web, bash, etc.).
 *   - **Admin tools** (`manage_session`, `manage_skills`,
 *     `manage_settings`, …) are added when the last user message
 *     matches an admin keyword (e.g. "delete", "settings", "skills",
 *     "schedule", "task", "document", "note").
 *
 * The benefit on smaller models is large: their context window
 * stays inside the prompt, and they reach for the right tool
 * (`manage_skills view name=foo`) instead of guessing with bash
 * (`cat .skills/foo.md`).
 *
 * Ported from `src/agent_loop.py::_ADMIN_KEYWORDS` /
 * `_detect_admin_intent`. Pure: no React, no I/O.
 */

import type { ChatMessage } from '../../types';

/**
 * Keywords that signal the user is asking for an admin / management
 * operation this turn. Lowercased; matched case-insensitively as a
 * substring of the last user message.
 */
export const ADMIN_KEYWORDS: readonly string[] = [
  'session', 'sessions', 'chat', 'chats', 'conversation', 'conversations',
  'delete', 'fork', 'truncate',
  'archive', 'rename', 'endpoint', 'endpoints', 'api key',
  'webhook', 'webhooks', 'token', 'tokens', 'mcp', 'server',
  'skill', 'skills',
  'task', 'tasks', 'schedule', 'cron',
  'setting', 'settings', 'preference', 'configure', 'config', 'setup',
  'manage', 'admin', 'pipeline', 'second opinion',
  'list models', 'switch model', 'change model',
  'theme', 'create theme',
  'document', 'documents', 'doc', 'docs', 'library', 'tidy',
  'note', 'notes', 'todo', 'todos', 'reminder', 'reminders',
];

/**
 * Base tools always available to the agent. Subset of `TOOL_SETTINGS`
 * in `src/types.ts` — the daily-driver tools that the LLM can reach
 * for without an admin intent trigger.
 */
export const BASE_TOOLS: readonly string[] = [
  // filesystem
  'list_files', 'read_file', 'write_file', 'edit_file',
  'mkdir', 'delete_file', 'delete_directory',
  'search_in_file', 'get_file_info',
  // web
  'web_search', 'web_fetch', 'codesearch',
  // utility
  'calculate',
  // sandboxed code execution (approved per-call)
  'run_code',
  // shell (approved per-call)
  'bash',
  // Cognee knowledge graph
  'cognee_search', 'cognee_add', 'cognee_datasets', 'cognee_delete',
];

/**
 * Admin / management tools. Only included when admin intent is
 * detected. These are speculative today (no `manage_*` executor
 * exists yet) but the function is wired so the moment one ships,
 * the LLM can see it.
 */
export const ADMIN_TOOLS: readonly string[] = [
  'manage_session',
  'manage_skills',
  'manage_tasks',
  'manage_settings',
  'manage_documents',
  'manage_notes',
];

/**
 * Return the text of the most recent user message in `messages`,
 * or `null` if there isn't one. Walks in reverse so it survives
 * trailing assistant / tool messages.
 */
function lastUserContent(messages: ChatMessage[]): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m && m.role === 'user') {
      return typeof m.content === 'string' ? m.content : '';
    }
  }
  return null;
}

/**
 * Returns true if the last user message contains any admin keyword
 * (case-insensitive substring match).
 */
export function detectAdminIntent(messages: ChatMessage[]): boolean {
  const content = lastUserContent(messages);
  if (!content) return false;
  const lower = content.toLowerCase();
  return ADMIN_KEYWORDS.some((kw) => lower.includes(kw));
}

/**
 * Build the set of tool names the LLM should see this turn.
 *
 *   - Always: BASE_TOOLS, intersected with `enabled` (so user-
 *     disabled tools are excluded).
 *   - If `detectAdminIntent(messages)` is true: also add ADMIN_TOOLS.
 *
 * Returns a deduplicated list, preserving the order: base first
 * (in declared order), then admin (in declared order).
 */
export function selectToolSet(
  messages: ChatMessage[],
  enabled: Record<string, boolean>,
): string[] {
  const isAdmin = detectAdminIntent(messages);
  const candidates = isAdmin ? [...BASE_TOOLS, ...ADMIN_TOOLS] : [...BASE_TOOLS];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of candidates) {
    if (seen.has(name)) continue;
    if (enabled[name] === false) continue;
    seen.add(name);
    out.push(name);
  }
  return out;
}

/**
 * Options for {@link buildToolHint}.
 */
export interface ToolHintOptions {
  /**
   * How many tool names to surface in the hint before collapsing
   * the remainder into a "… (N more)" suffix. Default: 5.
   * Must be >= 1.
   */
  sampleSize?: number;
}

/**
 * Build a system-prompt hint listing tools the LLM *could* reach for
 * this turn but which are not in the active tool set.
 *
 *   not_shown = known - included - disabled
 *
 * Sorted alphabetically (matching the Odysseus port). Returns
 * `(Other tools available when needed: a, b, c, d, e, ... (3 more))`
 * or an empty string when there is nothing to hint.
 *
 * Ported from `src/agent_loop.py::_assemble_prompt` (the `not_shown`
 * block, lines 425-433). Pure: no React, no I/O.
 */
export function buildToolHint(
  knownTools: readonly string[],
  includedNames: readonly string[],
  disabledNames: readonly string[] = [],
  options: ToolHintOptions = {},
): string {
  const sampleSize = options.sampleSize ?? 5;
  if (sampleSize < 1) {
    throw new Error(`buildToolHint: sampleSize must be >= 1, got ${sampleSize}`);
  }
  const included = new Set(includedNames);
  const disabled = new Set(disabledNames);
  const notShown = knownTools
    .filter((n) => !included.has(n) && !disabled.has(n))
    .slice()
    .sort();
  if (notShown.length === 0) return '';
  const sample = notShown.slice(0, sampleSize);
  const hint = sample.join(', ');
  const suffix =
    notShown.length > sampleSize
      ? `, ... (${notShown.length - sampleSize} more)`
      : '';
  return `(Other tools available when needed: ${hint}${suffix})`;
}
