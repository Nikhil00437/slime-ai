/**
 * Tests for the prompt library helpers.
 *
 * QuickPrompts are a user-curated set of reusable prompt templates
 * (name + content), persisted inside AppSettings. The UI (ChatPanel
 * Library popover) uses these helpers to derive names and build new
 * entries with injectable id/time, keeping the data shape in one place.
 */
import { describe, it, expect } from 'vitest';
import { derivePromptName, createQuickPrompt } from './promptLibrary';

describe('derivePromptName', () => {
  it('uses the trimmed first line of the content', () => {
    expect(derivePromptName('  Summarize this code  \nAnd explain it')).toBe('Summarize this code');
  });

  it('caps long names at 48 characters with an ellipsis', () => {
    const long = 'x'.repeat(60);
    const name = derivePromptName(long);
    expect(name).toHaveLength(49);
    expect(name.endsWith('…')).toBe(true);
  });

  it('falls back to a default for empty or whitespace-only content', () => {
    expect(derivePromptName('   ')).toBe('Untitled prompt');
    expect(derivePromptName('')).toBe('Untitled prompt');
  });
});

describe('createQuickPrompt', () => {
  it('builds a QuickPrompt with injected id and timestamp', () => {
    const prompt = createQuickPrompt('  Review  ', '  Review this PR  ', { id: 'qp-1', now: 123 });
    expect(prompt).toEqual({
      id: 'qp-1',
      name: 'Review',
      content: 'Review this PR',
      createdAt: 123,
    });
  });

  it('returns null when the name is empty', () => {
    expect(createQuickPrompt('', 'content', { id: 'qp-1', now: 1 })).toBeNull();
    expect(createQuickPrompt('   ', 'content', { id: 'qp-1', now: 1 })).toBeNull();
  });

  it('returns null when the content is empty', () => {
    expect(createQuickPrompt('name', '', { id: 'qp-1', now: 1 })).toBeNull();
  });

  it('generates an id and timestamp when not injected', () => {
    const prompt = createQuickPrompt('name', 'content');
    expect(prompt).not.toBeNull();
    expect(prompt!.id).toMatch(/^qp-/);
    expect(prompt!.createdAt).toBeGreaterThan(0);
  });
});
