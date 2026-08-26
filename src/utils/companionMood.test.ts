import { describe, it, expect } from 'vitest';
import { deriveCompanionMood, markCompanionError, getLastErrorAt } from './companionMood';

const NOW = 1_000_000;

describe('deriveCompanionMood', () => {
  const base = {
    isLoading: false,
    isExecutingTool: false,
    lastActivityAt: NOW - 60_000, // active a minute ago
    now: NOW,
  };

  it('defaults to idle', () => {
    expect(deriveCompanionMood(base)).toBe('idle');
  });

  it('shows glitch while an error is fresh', () => {
    expect(
      deriveCompanionMood({ ...base, lastErrorAt: NOW - 1000 }),
    ).toBe('glitch');
  });

  it('clears the glitch face after the error window', () => {
    expect(
      deriveCompanionMood({ ...base, lastErrorAt: NOW - 9000 }),
    ).toBe('idle');
  });

  it('processing wins over thinking (tool executing mid-stream)', () => {
    expect(
      deriveCompanionMood({ ...base, isLoading: true, isExecutingTool: true }),
    ).toBe('processing');
  });

  it('shows thinking while the model streams', () => {
    expect(deriveCompanionMood({ ...base, isLoading: true })).toBe('thinking');
  });

  it('shows celebrating right after a rank-up', () => {
    expect(deriveCompanionMood({ ...base, lastLevelUpAt: NOW - 2000 })).toBe('celebrating');
    expect(deriveCompanionMood({ ...base, lastLevelUpAt: NOW - 7000 })).toBe('idle');
  });

  it('sleeps after 5 minutes of inactivity', () => {
    expect(
      deriveCompanionMood({ ...base, lastActivityAt: NOW - 6 * 60_000 }),
    ).toBe('sleeping');
  });

  it('glitch outranks everything else', () => {
    expect(
      deriveCompanionMood({
        ...base,
        isLoading: true,
        isExecutingTool: true,
        lastActivityAt: NOW - 10 * 60_000,
        lastErrorAt: NOW - 500,
      }),
    ).toBe('glitch');
  });

  it('never sleeps when the conversation has no activity timestamp yet', () => {
    expect(deriveCompanionMood({ ...base, lastActivityAt: 0 })).toBe('idle');
  });
});

describe('markCompanionError', () => {
  it('stamps the module-level error timestamp', () => {
    markCompanionError(12345);
    expect(getLastErrorAt()).toBe(12345);
  });
});
