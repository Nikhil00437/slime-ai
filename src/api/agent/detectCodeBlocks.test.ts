import { describe, it, expect } from 'vitest';
import { detectCodeBlocks } from './detectCodeBlocks';

describe('detectCodeBlocks', () => {
  describe('no code blocks', () => {
    it('returns an empty array for empty input', () => {
      expect(detectCodeBlocks('')).toEqual([]);
    });

    it('returns an empty array for plain prose', () => {
      expect(detectCodeBlocks('Hello, world!')).toEqual([]);
    });

    it('does not extract inline single-backtick code', () => {
      // The detector targets triple-backtick fenced blocks only.
      // Inline `code` belongs in the prose, not the sidebar.
      expect(detectCodeBlocks('Use `npm install` to begin.')).toEqual([]);
    });
  });

  describe('complete fenced blocks', () => {
    it('extracts a single block with an explicit language tag', () => {
      const blocks = detectCodeBlocks('```python\nprint("hi")\n```');
      expect(blocks).toHaveLength(1);
      expect(blocks[0]).toEqual({
        index: 0,
        language: 'python',
        code: 'print("hi")\n',
      });
    });

    it('extracts a single block without a language tag', () => {
      const blocks = detectCodeBlocks('```\nsome code\n```');
      expect(blocks).toHaveLength(1);
      expect(blocks[0]?.language).toBe('');
      expect(blocks[0]?.code).toBe('some code\n');
    });

    it('preserves multi-line block content', () => {
      const code = 'function add(a, b) {\n  return a + b;\n}\n';
      const blocks = detectCodeBlocks('```js\n' + code + '```');
      expect(blocks).toHaveLength(1);
      expect(blocks[0]?.language).toBe('js');
      expect(blocks[0]?.code).toBe(code);
    });

    it('extracts multiple blocks in order with monotonically increasing index', () => {
      const content =
        'First:\n```ts\nconst a = 1;\n```\nThen:\n```py\nb = 2\n```\nDone.';
      const blocks = detectCodeBlocks(content);
      expect(blocks).toHaveLength(2);
      expect(blocks[0]?.index).toBe(0);
      expect(blocks[0]?.language).toBe('ts');
      expect(blocks[0]?.code).toBe('const a = 1;\n');
      expect(blocks[1]?.index).toBe(1);
      expect(blocks[1]?.language).toBe('py');
      expect(blocks[1]?.code).toBe('b = 2\n');
    });

    it('handles an empty code block', () => {
      const blocks = detectCodeBlocks('```\n```');
      expect(blocks).toHaveLength(1);
      expect(blocks[0]?.code).toBe('');
    });
  });

  describe('streaming / partial blocks', () => {
    it('does NOT extract a block whose closing fence has not yet arrived', () => {
      // During streaming, the opening ``` is visible but the closing
      // ``` has not arrived yet. The detector only returns *complete*
      // blocks; partial blocks are surfaced separately by the agent
      // orchestrator if needed.
      const blocks = detectCodeBlocks('Here is the code:\n```python\nprint(');
      expect(blocks).toEqual([]);
    });

    it('extracts the first complete block and ignores the still-open second one', () => {
      const blocks = detectCodeBlocks(
        '```python\nprint(1)\n```\nAnd then:\n```js\nconst x'
      );
      expect(blocks).toHaveLength(1);
      expect(blocks[0]?.language).toBe('python');
      expect(blocks[0]?.code).toBe('print(1)\n');
    });
  });
});
