import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  processPromptTemplate,
  extractVariables,
  validateTemplate,
  getAvailableVariables,
} from './promptVariables';

describe('promptVariables', () => {
  beforeEach(() => {
    // Use a fixed "now" so date/time assertions are stable
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-02T14:30:00'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const baseContext = {
    conversationCount: 5,
    currentDate: new Date('2026-06-02T14:30:00'),
  };

  describe('processPromptTemplate', () => {
    it('replaces $USER with provided user name', () => {
      const out = processPromptTemplate('Hello $USER', { ...baseContext, userName: 'Alice' });
      expect(out).toBe('Hello Alice');
    });

    it('replaces $USER with placeholder when no name', () => {
      const out = processPromptTemplate('Hello $USER', baseContext);
      expect(out).toMatch(/\[User\]/);
    });

    it('replaces $MODEL with provided model', () => {
      const out = processPromptTemplate('Using $MODEL', { ...baseContext, currentModel: 'gpt-4o' });
      expect(out).toBe('Using gpt-4o');
    });

    it('replaces $CONVERSATION_COUNT with numeric value', () => {
      const out = processPromptTemplate('You have $CONVERSATION_COUNT chats', baseContext);
      expect(out).toBe('You have 5 chats');
    });

    it('replaces $YEAR with 4-digit year', () => {
      const out = processPromptTemplate('Year: $YEAR', baseContext);
      expect(out).toBe('Year: 2026');
    });

    it('replaces $HOUR with zero-padded 24h hour', () => {
      const out = processPromptTemplate('Hour: $HOUR', baseContext);
      expect(out).toBe('Hour: 14');
    });

    it('replaces $MONTH with full month name', () => {
      const out = processPromptTemplate('Month: $MONTH', baseContext);
      expect(out).toBe('Month: June');
    });

    it('replaces $DAY_OF_WEEK with full day name', () => {
      const out = processPromptTemplate('Day: $DAY_OF_WEEK', baseContext);
      expect(out).toMatch(/Tuesday/);
    });

    it('honors $DATE:short format', () => {
      // toLocaleDateString() output is locale-dependent. The "short" format
      // produces "M/D/YYYY" or "D/M/YYYY" depending on locale. We just assert
      // the year is present and the format is replaced.
      const out = processPromptTemplate('Date: $DATE:short', baseContext);
      expect(out).toMatch(/Date: \d/);
      expect(out).toContain('2026');
    });

    it('honors $DATE:iso format', () => {
      const out = processPromptTemplate('Date: $DATE:iso', baseContext);
      expect(out).toBe('Date: 2026-06-02');
    });

    it('replaces $GREETING based on hour', () => {
      const out = processPromptTemplate('$GREETING', baseContext);
      expect(out).toBe('Good afternoon');
    });

    it('substitutes custom variables', () => {
      const out = processPromptTemplate('Project: $PROJECT', {
        ...baseContext,
        customVariables: { PROJECT: 'Slime-AI' },
      });
      expect(out).toBe('Project: Slime-AI');
    });

    it('handles case-insensitive variable names', () => {
      const out = processPromptTemplate('Year: $year', baseContext);
      expect(out).toBe('Year: 2026');
    });

    it('returns input unchanged when no variables present', () => {
      const out = processPromptTemplate('plain text', baseContext);
      expect(out).toBe('plain text');
    });
  });

  describe('extractVariables', () => {
    it('returns unique variable names uppercased', () => {
      const vars = extractVariables('Hello $USER and $user and $MODEL');
      expect(vars).toContain('$USER');
      expect(vars).toContain('$MODEL');
      expect(vars.length).toBe(2);
    });

    it('returns empty for no variables', () => {
      expect(extractVariables('hello world')).toEqual([]);
    });
  });

  describe('validateTemplate', () => {
    it('valid for known variables', () => {
      const r = validateTemplate('Hello $USER using $MODEL');
      expect(r.valid).toBe(true);
      expect(r.errors).toEqual([]);
    });

    it('valid for $CUSTOM_ prefixed variables', () => {
      const r = validateTemplate('Use $CUSTOM_TOOL');
      expect(r.valid).toBe(true);
    });
  });

  describe('getAvailableVariables', () => {
    it('returns a copy of the definitions map', () => {
      const v = getAvailableVariables();
      expect(v.$DATE).toBeDefined();
      expect(v.$USER).toBeDefined();
      expect(v.$MODEL).toBeDefined();
      // Mutating the result must not affect internal state
      v.$DATE = undefined as any;
      const v2 = getAvailableVariables();
      expect(v2.$DATE).toBeDefined();
    });
  });
});
