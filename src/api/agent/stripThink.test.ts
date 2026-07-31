import { describe, it, expect } from 'vitest';
import { stripThink } from './parseStreamContent';

describe('stripThink', () => {
  describe('nullish / empty input', () => {
    it('returns empty string for empty input', () => {
      expect(stripThink('')).toBe('');
    });
  });

  describe('plain content (no think)', () => {
    it('returns input unchanged when there are no think tags', () => {
      expect(stripThink('Hello, world!')).toBe('Hello, world!');
    });

    it('returns markdown unchanged', () => {
      const md = '# Title\n\nSome **bold** text.';
      expect(stripThink(md)).toBe(md);
    });
  });

  describe('closed think blocks', () => {
    it('strips a single <think>...</think> block', () => {
      expect(stripThink('<think>reasoning</think>answer')).toBe('answer');
    });

    it('strips a single <thinking>...</thinking> block', () => {
      expect(stripThink('<thinking>reasoning</thinking>answer')).toBe('answer');
    });

    it('strips multiple sequential <think> blocks', () => {
      expect(stripThink('<think>a</think>x<think>b</think>y')).toBe('xy');
    });

    it('strips the innermost <think> block first; outer trailing text survives', () => {
      // The non-greedy `*?` finds the first `</think>` after the
      // first `<think>`, so the inner pair is matched first. The
      // trailing `outer` text is then preserved. (This matches
      // the Odysseus `text_helpers.strip_think` behavior — a more
      // aggressive nested-strip would require a stack-based parser,
      // which the Odysseus implementation deliberately avoids.)
      expect(stripThink('<think><think>inner</think>outer</think>answer')).toBe('outeranswer');
    });

    it('strips a properly balanced nested <think> block fully', () => {
      // `<think><think>inner</think></think>` (no trailing text inside
      // the outer block) — the inner pass matches the inner pair,
      // the orphan-tag pass then strips the remaining `</think>`.
      expect(stripThink('<think><think>inner</think></think>answer')).toBe('answer');
    });

    it('preserves text before and after a single think block', () => {
      expect(stripThink('before<think>reasoning</think>after')).toBe('beforeafter');
    });

    it('is case-insensitive on the tag name', () => {
      expect(stripThink('<Think>reasoning</Think>answer')).toBe('answer');
    });

    it('is case-insensitive on the closing tag independently', () => {
      expect(stripThink('<think>reasoning</THINK>answer')).toBe('answer');
    });
  });

  describe('attribute-style tags', () => {
    it('normalizes <think time="0.42"> and strips the block', () => {
      expect(stripThink('<think time="0.42">reasoning</think>answer')).toBe('answer');
    });

    it('normalizes </think time="..."> and strips the block', () => {
      expect(stripThink('<think>reasoning</think time="0.42">answer')).toBe('answer');
    });

    it('normalizes <thinking attr=val> and strips the block', () => {
      expect(stripThink('<thinking reason="x">r</thinking>answer')).toBe('answer');
    });
  });

  describe('unclosed (dangling) think blocks', () => {
    it('strips everything from <think> to the end of the string', () => {
      // Streaming model that never emitted a closer
      expect(stripThink('before<think>halfway through and')).toBe('before');
    });

    it('strips everything from <think> (no preceding text) to the end', () => {
      expect(stripThink('<think>halfway through and')).toBe('');
    });
  });

  describe('orphan tags (after the closed pass)', () => {
    it('strips stray </think> tags that survive', () => {
      expect(stripThink('hello</think>world')).toBe('helloworld');
    });

    it('strips stray <think> tags by removing everything from the opener to end of string', () => {
      // `THINK_OPEN_RE` matches `<think>...$` — a dangling opener
      // is treated as "open to end of string" and everything from
      // there on is dropped. This matches the Odysseus impl.
      expect(stripThink('hello<think>world')).toBe('hello');
    });
  });

  describe('prompt echoes', () => {
    it('strips a "The user asks:" leaked prompt echo', () => {
      // Model leaked its prompt and then answered
      const input = 'The user asks: how do I sort a list?\n\n# Answer\n\nUse `Array.prototype.sort`.';
      const out = stripThink(input);
      expect(out).toContain('Use `Array.prototype.sort`');
      expect(out).not.toMatch(/^The user asks:/);
    });

    it('strips a "We need to" leaked prompt echo', () => {
      const input = 'We need to explain sort.\n\n# Explanation\n\nIt is a method.';
      const out = stripThink(input);
      expect(out).toContain('It is a method');
      expect(out).not.toMatch(/^We need to/);
    });

    it('can be turned off via { promptEcho: false }', () => {
      const input = 'The user asks: how do I sort a list?\n\n# Answer\n\nUse `Array.prototype.sort`.';
      const out = stripThink(input, { promptEcho: false });
      expect(out).toBe(input);
    });
  });

  describe('Qwen-style "Thinking Process:" blocks', () => {
    it('strips a "Thinking Process:" prefix block', () => {
      const input = 'Thinking Process: lots of reasoning here\n\n# Answer\n\n42';
      const out = stripThink(input);
      expect(out).toContain('42');
      expect(out).not.toMatch(/^Thinking Process:/);
    });
  });

  describe('reasoning prose (opt-in)', () => {
    it('does NOT strip reasoning prose by default (false-positive risk)', () => {
      const input = 'The user wants to know about sort.\n\n# Answer\n\nUse sort.';
      // With promptEcho, "The user wants" is not in the prompt-echo
      // list (the list is "asks" / "needs"), so this survives.
      const out = stripThink(input);
      expect(out).toContain('The user wants to know about sort.');
    });

    it('strips untagged reasoning prose when { prose: true }', () => {
      const input =
        'I need to think about this.\nLet me look at the example.\n\n# Answer\n\n42';
      const out = stripThink(input, { prose: true });
      expect(out).toContain('42');
      expect(out).not.toMatch(/I need to think/);
    });
  });
});
