import { describe, it, expect } from 'vitest';
import {
  calculateToolLevel,
  createToolLevel,
  updateToolLevelAfterCall,
  updateToolLevelAfterThumb,
  getRankColor,
  getSuccessRate,
  getLevelProgress,
} from './toolLeveling';

describe('toolLeveling', () => {
  describe('createToolLevel', () => {
    it('creates a basic level 1 entry with zeroed stats', () => {
      const t = createToolLevel('search');
      expect(t).toEqual({
        toolId: 'search',
        rank: 'basic',
        level: 1,
        totalCalls: 0,
        successfulCalls: 0,
        failedCalls: 0,
        thumbsUp: 0,
        thumbsDown: 0,
        masteryPoints: 0,
      });
    });
  });

  describe('calculateToolLevel', () => {
    it('returns level 1 below the first threshold', () => {
      expect(calculateToolLevel(0)).toBe(1);
      expect(calculateToolLevel(5)).toBe(1);
    });

    it('advances to level 2 at threshold 10', () => {
      expect(calculateToolLevel(10)).toBeGreaterThanOrEqual(2);
    });

    it('monotonically increases with calls', () => {
      let prev = 0;
      for (const calls of [0, 5, 15, 30, 60, 110, 260, 510, 1010, 2510, 5010]) {
        const level = calculateToolLevel(calls);
        expect(level).toBeGreaterThanOrEqual(prev);
        prev = level;
      }
    });
  });

  describe('updateToolLevelAfterCall', () => {
    it('increments total calls and successful calls on success', () => {
      const initial = createToolLevel('search');
      const next = updateToolLevelAfterCall(initial, true, 100);
      expect(next.totalCalls).toBe(1);
      expect(next.successfulCalls).toBe(1);
      expect(next.failedCalls).toBe(0);
      expect(next.lastUsed).toBeGreaterThan(0);
    });

    it('increments failed calls on failure', () => {
      const initial = createToolLevel('search');
      const next = updateToolLevelAfterCall(initial, false, 100);
      expect(next.totalCalls).toBe(1);
      expect(next.successfulCalls).toBe(0);
      expect(next.failedCalls).toBe(1);
    });

    it('rewards success with more mastery points than failure', () => {
      const base = createToolLevel('search');
      const onSuccess = updateToolLevelAfterCall(base, true, 0);
      const onFailure = updateToolLevelAfterCall(base, false, 0);
      expect(onSuccess.masteryPoints).toBeGreaterThan(onFailure.masteryPoints);
    });

    it('preserves thumbsUp/thumbsDown', () => {
      const base = { ...createToolLevel('search'), thumbsUp: 5, thumbsDown: 1 };
      const next = updateToolLevelAfterCall(base, true, 50);
      expect(next.thumbsUp).toBe(5);
      expect(next.thumbsDown).toBe(1);
    });
  });

  describe('updateToolLevelAfterThumb', () => {
    it('increments thumbsUp and adds 5 mastery points on thumbs up', () => {
      const base = { ...createToolLevel('search'), masteryPoints: 10 };
      const next = updateToolLevelAfterThumb(base, 'up');
      expect(next.thumbsUp).toBe(1);
      expect(next.masteryPoints).toBe(15);
    });

    it('increments thumbsDown and subtracts 2 mastery points on thumbs down', () => {
      const base = { ...createToolLevel('search'), masteryPoints: 10 };
      const next = updateToolLevelAfterThumb(base, 'down');
      expect(next.thumbsDown).toBe(1);
      expect(next.masteryPoints).toBe(8);
    });

    it('clamps mastery points at 0 on thumbs down', () => {
      const base = { ...createToolLevel('search'), masteryPoints: 1 };
      const next = updateToolLevelAfterThumb(base, 'down');
      expect(next.masteryPoints).toBe(0);
    });

    it('does not change level or rank on thumbs', () => {
      const base = { ...createToolLevel('search'), level: 5, rank: 'expert' as const, masteryPoints: 100 };
      const up = updateToolLevelAfterThumb(base, 'up');
      expect(up.level).toBe(5);
      expect(up.rank).toBe('expert');
    });
  });

  describe('getRankColor', () => {
    it('returns a color for known ranks', () => {
      expect(getRankColor('basic')).toMatch(/^#/);
      expect(getRankColor('legendary')).toMatch(/^#/);
    });

    it('returns the basic color for unknown rank', () => {
      expect(getRankColor('unknown-rank')).toBe(getRankColor('basic'));
    });
  });

  describe('getSuccessRate', () => {
    it('returns 0 when no calls', () => {
      expect(getSuccessRate(createToolLevel('x'))).toBe(0);
    });

    it('returns 100 for all-success', () => {
      const t = { ...createToolLevel('x'), totalCalls: 5, successfulCalls: 5 };
      expect(getSuccessRate(t)).toBe(100);
    });

    it('returns 0 for all-fail', () => {
      const t = { ...createToolLevel('x'), totalCalls: 5, failedCalls: 5 };
      expect(getSuccessRate(t)).toBe(0);
    });

    it('rounds to nearest integer percent', () => {
      const t = { ...createToolLevel('x'), totalCalls: 3, successfulCalls: 1 };
      expect(getSuccessRate(t)).toBe(33);
    });
  });

  describe('getLevelProgress', () => {
    it('returns 0 at zero calls', () => {
      expect(getLevelProgress(createToolLevel('x'))).toBe(0);
    });

    it('returns 100 when capped', () => {
      const t = { ...createToolLevel('x'), totalCalls: 100000, level: 10 };
      expect(getLevelProgress(t)).toBe(100);
    });

    it('never exceeds 100', () => {
      const t = { ...createToolLevel('x'), totalCalls: 50, level: 2 };
      expect(getLevelProgress(t)).toBeLessThanOrEqual(100);
    });
  });
});
