import { describe, it, expect } from 'vitest';
import { detectAdminIntent, selectToolSet, buildToolHint } from './toolSelector';
import type { ChatMessage } from '../../types';

const userMsg = (content: string): ChatMessage => ({
  id: 'm',
  role: 'user',
  content,
  model: 'test',
  provider: 'openai' as const,
  timestamp: 0,
});

const assistantMsg = (content: string): ChatMessage => ({
  id: 'm',
  role: 'assistant',
  content,
  model: 'test',
  provider: 'openai' as const,
  timestamp: 0,
});

describe('detectAdminIntent', () => {
  it('returns false when messages is empty', () => {
    expect(detectAdminIntent([])).toBe(false);
  });

  it('returns false when the last user message is plain prose', () => {
    const messages = [userMsg('Hello, how are you?')];
    expect(detectAdminIntent(messages)).toBe(false);
  });

  it('returns true when the last user message mentions "session"', () => {
    expect(detectAdminIntent([userMsg('Show me all my sessions')])).toBe(true);
  });

  it('returns true on admin keywords like "delete", "settings", "skills"', () => {
    expect(detectAdminIntent([userMsg('delete the conversation')])).toBe(true);
    expect(detectAdminIntent([userMsg('open settings')])).toBe(true);
    expect(detectAdminIntent([userMsg('list my skills')])).toBe(true);
    expect(detectAdminIntent([userMsg('show tasks')])).toBe(true);
    expect(detectAdminIntent([userMsg('configure the API key')])).toBe(true);
  });

  it('only inspects the LAST user message, not earlier ones', () => {
    const messages = [
      userMsg('delete my notes'),  // admin intent
      assistantMsg('Done.'),
      userMsg('Write a poem'),     // non-admin
    ];
    expect(detectAdminIntent(messages)).toBe(false);
  });

  it('walks back to the most recent user message if the last is assistant', () => {
    const messages = [
      userMsg('delete my notes'),  // admin intent
      assistantMsg('Done.'),
    ];
    expect(detectAdminIntent(messages)).toBe(true);
  });

  it('is case-insensitive on the keyword', () => {
    expect(detectAdminIntent([userMsg('Delete the chat')])).toBe(true);
    expect(detectAdminIntent([userMsg('SETTINGS')])).toBe(true);
  });

  it('matches keywords that appear mid-sentence', () => {
    expect(detectAdminIntent([userMsg('Can you please delete the file?')])).toBe(true);
  });
});

describe('selectToolSet', () => {
  const enabled: Record<string, boolean> = {
    bash: true,
    read_file: true,
    write_file: true,
    web_search: true,
    web_fetch: true,
    manage_session: true,
    manage_skills: true,
    manage_settings: true,
  };

  it('returns only the base tool set when no admin intent is detected', () => {
    const tools = selectToolSet([userMsg('Write a poem')], enabled);
    expect(tools).toContain('bash');
    expect(tools).toContain('read_file');
    expect(tools).toContain('web_search');
    expect(tools).not.toContain('manage_session');
    expect(tools).not.toContain('manage_skills');
    expect(tools).not.toContain('manage_settings');
  });

  it('includes admin tools when admin intent is detected', () => {
    const tools = selectToolSet([userMsg('show my settings')], enabled);
    expect(tools).toContain('bash');
    expect(tools).toContain('manage_session');
    expect(tools).toContain('manage_skills');
    expect(tools).toContain('manage_settings');
  });

  it('respects the enabled map (disabled tools are excluded)', () => {
    const tools = selectToolSet(
      [userMsg('show my settings')],
      { ...enabled, manage_session: false },
    );
    expect(tools).not.toContain('manage_session');
    expect(tools).toContain('manage_skills');
  });

  it('returns a deduplicated list', () => {
    const tools = selectToolSet([userMsg('show my settings')], enabled);
    const unique = [...new Set(tools)];
    expect(tools).toEqual(unique);
  });
});

describe('buildToolHint', () => {
  it('returns an empty string when every known tool is included', () => {
    const known = ['bash', 'read_file', 'web_search'];
    const included = ['bash', 'read_file', 'web_search'];
    expect(buildToolHint(known, included, [])).toBe('');
  });

  it('returns an empty string when there are no known tools', () => {
    expect(buildToolHint([], [], [])).toBe('');
  });

  it('returns an empty string when every not-shown tool is disabled', () => {
    // If the user disabled it, don't tease the LLM with it.
    const known = ['bash', 'read_file', 'manage_session'];
    const included = ['bash', 'read_file'];
    const disabled = ['manage_session'];
    expect(buildToolHint(known, included, disabled)).toBe('');
  });

  it('returns a hint with all not-shown tools when count <= 5', () => {
    const known = ['bash', 'read_file', 'web_search', 'web_fetch', 'calculate'];
    const included = ['bash']; // 4 not-shown
    expect(buildToolHint(known, included, [])).toBe(
      '(Other tools available when needed: calculate, read_file, web_fetch, web_search)',
    );
  });

  it('returns a hint with exactly 5 tools and no "more" suffix when count is 5', () => {
    const known = ['a', 'b', 'c', 'd', 'e', 'f'];
    const included = ['a']; // 5 not-shown: b, c, d, e, f
    expect(buildToolHint(known, included, [])).toBe(
      '(Other tools available when needed: b, c, d, e, f)',
    );
  });

  it('returns a hint with 5 tools and a "more" suffix when count > 5', () => {
    const known = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const included = ['a']; // 7 not-shown: b, c, d, e, f, g, h
    expect(buildToolHint(known, included, [])).toBe(
      '(Other tools available when needed: b, c, d, e, f, ... (2 more))',
    );
  });

  it('sorts the hinted tools alphabetically (Odysseus behavior)', () => {
    const known = ['zeta', 'alpha', 'mike', 'bravo', 'delta'];
    const included = [];
    expect(buildToolHint(known, included, [])).toBe(
      '(Other tools available when needed: alpha, bravo, delta, mike, zeta)',
    );
  });

  it('respects a custom sampleSize option', () => {
    const known = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    const included = ['a']; // 6 not-shown
    expect(buildToolHint(known, included, [], { sampleSize: 3 })).toBe(
      '(Other tools available when needed: b, c, d, ... (3 more))',
    );
  });

  it('does not duplicate tool names in the hint', () => {
    const known = ['a', 'b', 'c'];
    const included = ['a', 'b']; // c is the only not-shown
    expect(buildToolHint(known, included, [])).toBe(
      '(Other tools available when needed: c)',
    );
  });

  it('treats empty included list as "show nothing this turn"', () => {
    const known = ['bash', 'read_file', 'web_search'];
    const included: string[] = [];
    expect(buildToolHint(known, included, [])).toBe(
      '(Other tools available when needed: bash, read_file, web_search)',
    );
  });

  it('handles a single not-shown tool', () => {
    const known = ['a', 'b'];
    const included = ['a'];
    expect(buildToolHint(known, included, [])).toBe(
      '(Other tools available when needed: b)',
    );
  });
});
