import { describe, it, expect } from 'vitest';
import { generateQuickReplies, getQuickRepliesForMessage } from './quickReply';

describe('quickReply', () => {
  describe('generateQuickReplies', () => {
    it('returns at most 4 replies', () => {
      const out = generateQuickReplies('step 1 then example then code then error then advantage and compare');
      expect(out.length).toBeLessThanOrEqual(4);
    });

    it('includes a followup when content mentions steps', () => {
      const out = generateQuickReplies('First, do step 1. Then step 2.');
      expect(out.some(r => r.text.toLowerCase().includes('next'))).toBe(true);
    });

    it('includes an expand suggestion when content has examples', () => {
      const out = generateQuickReplies('For example, you could use a for loop.');
      expect(out.some(r => r.text.toLowerCase().includes('example'))).toBe(true);
    });

    it('includes a fix suggestion when content mentions errors', () => {
      const out = generateQuickReplies('There is a bug in your code.');
      expect(out.some(r => r.text.toLowerCase().includes('fix'))).toBe(true);
    });

    it('includes a code explain suggestion when content has code', () => {
      const out = generateQuickReplies('Here is a function that does X.');
      expect(out.some(r => r.text.toLowerCase().includes('explain'))).toBe(true);
    });

    it('falls back to defaults when no patterns match', () => {
      const out = generateQuickReplies('The sky is blue.');
      expect(out.length).toBeGreaterThan(0);
      expect(out.every(r => r.category)).toBe(true);
    });

    it('uses topic from user query in follow-up', () => {
      const out = generateQuickReplies('First step. Then next.', 'how to bake bread');
      const next = out.find(r => r.text.toLowerCase().includes('after'));
      expect(next?.text.toLowerCase()).toContain('bread');
    });
  });

  describe('getQuickRepliesForMessage', () => {
    it('delegates to generateQuickReplies', () => {
      const r1 = getQuickRepliesForMessage('a step 1 thing', 'how');
      const r2 = generateQuickReplies('a step 1 thing', 'how');
      expect(r1).toEqual(r2);
    });
  });
});
