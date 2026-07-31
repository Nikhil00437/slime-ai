import { describe, it, expect } from 'vitest';
import { parseStreamContent } from './parseStreamContent';

describe('parseStreamContent', () => {
  describe('no thinking tag', () => {
    it('returns null thinking for empty input', () => {
      const result = parseStreamContent('');
      expect(result.thinking).toBeNull();
      expect(result.content).toBe('');
      expect(result.isStreamingThinking).toBe(false);
    });

    it('returns null thinking when only user-visible content is present', () => {
      const result = parseStreamContent('Hello, world!');
      expect(result.thinking).toBeNull();
      expect(result.content).toBe('Hello, world!');
      expect(result.isStreamingThinking).toBe(false);
    });

    it('returns null thinking for plain markdown without tags', () => {
      const result = parseStreamContent('# Title\n\nSome **bold** text.');
      expect(result.thinking).toBeNull();
      expect(result.content).toBe('# Title\n\nSome **bold** text.');
      expect(result.isStreamingThinking).toBe(false);
    });
  });

  describe('partial thinking tag (still streaming)', () => {
    it('marks isStreamingThinking=true when <think> is open and </think> is absent', () => {
      const result = parseStreamContent('<think>reasoning in progress');
      expect(result.thinking).toBe('reasoning in progress');
      expect(result.content).toBe('');
      expect(result.isStreamingThinking).toBe(true);
    });

    it('marks isStreamingThinking=true for the <thinking> alias', () => {
      const result = parseStreamContent('<thinking>reasoning in progress');
      expect(result.thinking).toBe('reasoning in progress');
      expect(result.content).toBe('');
      expect(result.isStreamingThinking).toBe(true);
    });

    it('returns content-before when <think> appears mid-stream', () => {
      const result = parseStreamContent('Hello<think>now thinking');
      expect(result.thinking).toBe('now thinking');
      expect(result.content).toBe('Hello');
      expect(result.isStreamingThinking).toBe(true);
    });
  });

  describe('complete thinking tag', () => {
    it('extracts reasoning and returns empty content when only a think block is present', () => {
      const result = parseStreamContent('<think>the answer is 42</think>');
      expect(result.thinking).toBe('the answer is 42');
      expect(result.content).toBe('');
      expect(result.isStreamingThinking).toBe(false);
    });

    it('extracts reasoning for the <thinking> alias', () => {
      const result = parseStreamContent('<thinking>step 1, step 2</thinking>');
      expect(result.thinking).toBe('step 1, step 2');
      expect(result.content).toBe('');
      expect(result.isStreamingThinking).toBe(false);
    });

    it('preserves user-visible content that comes after the closing tag', () => {
      const result = parseStreamContent('<think>reasoning</think>The answer is 42.');
      expect(result.thinking).toBe('reasoning');
      expect(result.content).toBe('The answer is 42.');
      expect(result.isStreamingThinking).toBe(false);
    });

    it('preserves user-visible content that comes before the opening tag', () => {
      const result = parseStreamContent('Sure!<think>reasoning</think>');
      expect(result.thinking).toBe('reasoning');
      expect(result.content).toBe('Sure!');
      expect(result.isStreamingThinking).toBe(false);
    });

    it('preserves content on both sides of the think block', () => {
      const result = parseStreamContent('Hi<think>I should answer</think>the answer');
      expect(result.thinking).toBe('I should answer');
      expect(result.content).toBe('Hithe answer');
      expect(result.isStreamingThinking).toBe(false);
    });

    it('handles an empty think block', () => {
      const result = parseStreamContent('<think></think>rest');
      expect(result.thinking).toBe('');
      expect(result.content).toBe('rest');
      expect(result.isStreamingThinking).toBe(false);
    });
  });

  describe('multiple think tags', () => {
    it('selects the first <think> tag by position; the post-processor strips a sequential second think block from the content', () => {
      // The first opening tag claims the thinking slot. The
      // post-processor (`stripThink`) then cleans up any *second*
      // sequential think block that the primary splitter left in
      // the content. This is the intended improvement from the
      // FUTURE.md quick-win #1 port: a sequential
      // `<think>first</think>visible<thinking>second</thinking>tail`
      // should NOT show the inner thinking to the user.
      const result = parseStreamContent(
        '<think>first</think>visible<thinking>second</thinking>tail'
      );
      expect(result.thinking).toBe('first');
      expect(result.content).toBe('visibletail');
      expect(result.isStreamingThinking).toBe(false);
    });

    it('streams correctly when a partial tag is followed by another open tag', () => {
      // The first <think> is open; a second <think> arrives before the first closes.
      // The first tag is still treated as open, with the second's text appended
      // to the thinking content. (This mirrors the original behavior — we
      // pin it so a future refactor doesn't silently change it.)
      const result = parseStreamContent('<think>first<think>second');
      expect(result.thinking).toBe('first<think>second');
      expect(result.content).toBe('');
      expect(result.isStreamingThinking).toBe(true);
    });
  });

  describe('untagged reasoning prose', () => {
    it('extracts untagged reasoning prose prefix into thinking and leaves clean content', () => {
      const input =
        'The user is repeatedly saying "hello" - this seems like a simple greeting. I should respond warmly and ask how I can help them.Hello! 👋 How can I assist you today?';
      const result = parseStreamContent(input);
      expect(result.thinking).toBe(
        'The user is repeatedly saying "hello" - this seems like a simple greeting. I should respond warmly and ask how I can help them.'
      );
      expect(result.content).toBe('Hello! 👋 How can I assist you today?');
      expect(result.isStreamingThinking).toBe(false);
    });
  });
});
