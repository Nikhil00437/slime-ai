import { describe, it, expect } from 'vitest';
import { parseJsonArray, parseJsonObject } from './jsonParse';

describe('parseJsonArray', () => {
  it('parses a plain JSON array', () => {
    expect(parseJsonArray('["a", "b", "c"]')).toEqual(['a', 'b', 'c']);
  });

  it('parses a JSON array of objects', () => {
    const input = '[{"q": "alpha"}, {"q": "beta"}]';
    expect(parseJsonArray(input)).toEqual([{ q: 'alpha' }, { q: 'beta' }]);
  });

  it('strips ```json fences around the array', () => {
    expect(parseJsonArray('```json\n["a", "b"]\n```')).toEqual(['a', 'b']);
  });

  it('strips bare ``` fences', () => {
    expect(parseJsonArray('```\n["a", "b"]\n```')).toEqual(['a', 'b']);
  });

  it('greedy-matches a JSON array embedded in prose', () => {
    // The LLM often says "Here are the queries: [...]" before the
    // array; the regex picks the outermost [..] pair.
    const input = 'Here are the queries:\n["alpha", "beta", "gamma"]\nThat is all.';
    expect(parseJsonArray(input)).toEqual(['alpha', 'beta', 'gamma']);
  });

  it('repairs a truncated JSON array by recovering complete quoted strings', () => {
    // The LLM hit a token cap mid-string. The regex requires a
    // closing `"`, so the *truncated* final string (missing the
    // closer) is NOT recovered — only the 2 complete ones.
    const input = '["query one", "query two", "query thr';
    expect(parseJsonArray(input)).toEqual(['query one', 'query two']);
  });

  it('coerces primitive (non-string, non-object) items to strings', () => {
    // Numbers, booleans, and null get coerced via `String(item)`
    // (matches the Python `[str(item) for item in parsed]` behavior).
    expect(parseJsonArray('[1, 2, 3]')).toEqual(['1', '2', '3']);
    expect(parseJsonArray('[true, false, null]')).toEqual(['true', 'false', 'null']);
  });

  it('preserves object items as objects (more useful than Python str() coercion)', () => {
    // Pragmatic TypeScript port: objects pass through unchanged so
    // downstream code can access their fields directly. Strings are
    // still strings; only primitives are coerced.
    const input = '[{"q": "alpha"}, {"q": "beta"}]';
    expect(parseJsonArray(input)).toEqual([{ q: 'alpha' }, { q: 'beta' }]);
  });

  it('returns [] for empty input', () => {
    expect(parseJsonArray('')).toEqual([]);
  });

  it('returns [] for input with no array', () => {
    expect(parseJsonArray('No JSON here, just prose.')).toEqual([]);
  });

  it('returns [] for malformed JSON that has no recoverable strings', () => {
    expect(parseJsonArray('not [valid json at all')).toEqual([]);
  });
});

describe('parseJsonObject', () => {
  it('parses a plain JSON object', () => {
    expect(parseJsonObject('{"a": 1, "b": "two"}')).toEqual({ a: 1, b: 'two' });
  });

  it('strips ```json fences', () => {
    expect(parseJsonObject('```json\n{"a": 1}\n```')).toEqual({ a: 1 });
  });

  it('greedy-matches a JSON object embedded in prose', () => {
    const input = 'Here is the plan:\n{"sub_questions": ["a", "b"], "key_topics": ["x"]}\nDone.';
    expect(parseJsonObject(input)).toEqual({
      sub_questions: ['a', 'b'],
      key_topics: ['x'],
    });
  });

  it('returns null for empty input', () => {
    expect(parseJsonObject('')).toBeNull();
  });

  it('returns null for input with no object', () => {
    expect(parseJsonObject('No JSON here.')).toBeNull();
  });

  it('returns null for malformed JSON', () => {
    expect(parseJsonObject('{a: not valid}')).toBeNull();
  });
});
