/**
 * Prompt library — the pure helpers behind the user's QuickPrompts.
 *
 * QuickPrompts are reusable prompt templates (name + content) stored
 * inside AppSettings. This module owns the data shape: deriving a name
 * from content and building new entries with injectable id/time. The
 * state itself lives in SettingsContext (persisted with AppSettings).
 */
import type { QuickPrompt } from '../../types';

const NAME_MAX = 48;
const DEFAULT_NAME = 'Untitled prompt';

/** Derive a short name from the first non-empty line of prompt content. */
export function derivePromptName(content: string, fallback: string = DEFAULT_NAME): string {
  const firstLine = content.trim().split('\n')[0]?.trim() ?? '';
  if (!firstLine) return fallback;
  return firstLine.length > NAME_MAX
    ? `${firstLine.slice(0, NAME_MAX).trimEnd()}…`
    : firstLine;
}

/**
 * Build a new QuickPrompt, trimming both fields. Returns null when
 * either field is empty — callers should disable their save button.
 * `id`/`now` are injectable for tests.
 */
export function createQuickPrompt(
  name: string,
  content: string,
  deps: { id?: string; now?: number } = {},
): QuickPrompt | null {
  const trimmedName = name.trim();
  const trimmedContent = content.trim();
  if (!trimmedName || !trimmedContent) return null;
  return {
    id: deps.id ?? `qp-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    name: trimmedName,
    content: trimmedContent,
    createdAt: deps.now ?? Date.now(),
  };
}
