import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  getRankFromXp,
  getLevelFromXp,
  loadPlayerXp,
  savePlayerXp,
  addPlayerXp,
  recordSlimeEvent,
  getEventCounts,
  buildQuests,
  loadClaimedQuests,
  saveClaimedQuests,
  getSelectedSkin,
  setSelectedSkin,
  isSkinUnlocked,
  getSkinUnlockLevel,
  isScrapeLikeTool,
  resetSlimeProgressForTests,
  SLIME_XP_STORAGE_KEY,
  SLIME_EVENTS_STORAGE_KEY,
  SLIME_SKIN_STORAGE_KEY,
  EVOLUTION_RANKS,
  QUEST_DEFS,
  getLastLevelUpAt,
} from './slimeProgress';

describe('slimeProgress', () => {
  beforeEach(() => {
    resetSlimeProgressForTests();
  });

  describe('getRankFromXp', () => {
    it('starts at level 1 with zero XP', () => {
      expect(getLevelFromXp(0)).toBe(1);
      expect(getRankFromXp(0).title).toBe('Bio-Blob Hatchling');
    });

    it('maps rank boundaries exactly', () => {
      expect(getLevelFromXp(149)).toBe(1);
      expect(getLevelFromXp(150)).toBe(2);
      expect(getLevelFromXp(350)).toBe(3);
      expect(getLevelFromXp(420)).toBe(3);
      expect(getLevelFromXp(650)).toBe(4);
      expect(getLevelFromXp(1100)).toBe(5);
    });

    it('caps at the final rank beyond the last threshold', () => {
      expect(getLevelFromXp(99999)).toBe(5);
      expect(getRankFromXp(99999)).toBe(EVOLUTION_RANKS[EVOLUTION_RANKS.length - 1]);
    });
  });

  describe('loadPlayerXp / savePlayerXp', () => {
    it('defaults to 0 for a fresh install', () => {
      expect(loadPlayerXp()).toBe(0);
    });

    it('persists XP to localStorage and reads it back', () => {
      savePlayerXp(220);
      expect(localStorage.getItem(SLIME_XP_STORAGE_KEY)).toBe('220');
      expect(loadPlayerXp()).toBe(220);
    });

    it('clamps invalid values to 0', () => {
      savePlayerXp(Number.NaN);
      expect(loadPlayerXp()).toBe(0);
    });

    it('ignores corrupt or negative stored values at module load', async () => {
      localStorage.setItem(SLIME_XP_STORAGE_KEY, 'not-a-number');
      vi.resetModules();
      const fresh1 = await import('./slimeProgress');
      expect(fresh1.loadPlayerXp()).toBe(0);

      localStorage.setItem(SLIME_XP_STORAGE_KEY, '-50');
      vi.resetModules();
      const fresh2 = await import('./slimeProgress');
      expect(fresh2.loadPlayerXp()).toBe(0);
    });

    it('reads XP that was persisted before module load', async () => {
      localStorage.setItem(SLIME_XP_STORAGE_KEY, '220');
      vi.resetModules();
      const fresh = await import('./slimeProgress');
      expect(fresh.loadPlayerXp()).toBe(220);
    });
  });

  describe('addPlayerXp', () => {
    it('accumulates XP and returns the new total', () => {
      savePlayerXp(100);
      expect(addPlayerXp(50)).toBe(150);
      expect(loadPlayerXp()).toBe(150);
    });

    it('stamps the level-up timestamp when crossing a rank boundary', () => {
      expect(getLastLevelUpAt()).toBe(0);
      savePlayerXp(140);
      addPlayerXp(20); // crosses 150 → Lv.2
      expect(getLastLevelUpAt()).toBeGreaterThan(0);
    });

    it('does not stamp a level-up when staying inside the same rank', () => {
      addPlayerXp(20); // 0 → 20, still Lv.1
      expect(getLastLevelUpAt()).toBe(0);
    });
  });

  describe('real-event quests', () => {
    it('quests start incomplete on a fresh install (no fake progress)', () => {
      const quests = buildQuests();
      expect(quests).toHaveLength(QUEST_DEFS.length);
      for (const q of quests) {
        expect(q.progress).toBe(0);
        expect(q.completed).toBe(false);
        expect(q.claimed).toBe(false);
      }
    });

    it('records events and advances quest progress to completion', () => {
      recordSlimeEvent('memory_saved');
      recordSlimeEvent('memory_saved');
      recordSlimeEvent('memory_saved');
      const q2 = buildQuests().find((q) => q.id === 'q2')!;
      expect(q2.progress).toBe(3);
      expect(q2.completed).toBe(true);

      // Other quests untouched.
      const q3 = buildQuests().find((q) => q.id === 'q3')!;
      expect(q3.progress).toBe(0);
    });

    it('caps displayed progress at maxProgress', () => {
      for (let i = 0; i < 10; i++) recordSlimeEvent('tool_feedback');
      const q4 = buildQuests().find((q) => q.id === 'q4')!;
      expect(q4.progress).toBe(q4.maxProgress);
    });

    it('persists event counts to localStorage', () => {
      recordSlimeEvent('scrape_completed');
      expect(JSON.parse(localStorage.getItem(SLIME_EVENTS_STORAGE_KEY)!)).toEqual({
        scrape_completed: 1,
      });
      expect(getEventCounts()['scrape_completed']).toBe(1);
    });

    it('keeps claimed state out of the progress calc', () => {
      recordSlimeEvent('model_selected');
      saveClaimedQuests({ q1: true });
      const q1 = buildQuests().find((q) => q.id === 'q1')!;
      expect(q1.claimed).toBe(true);
      expect(q1.completed).toBe(true);
    });
  });

  describe('quest claim persistence', () => {
    it('round-trips claimed quest flags', () => {
      saveClaimedQuests({ q1: true, q3: true });
      expect(loadClaimedQuests()).toEqual({ q1: true, q3: true });
    });

    it('returns empty state for missing or corrupt data', () => {
      expect(loadClaimedQuests()).toEqual({});
      localStorage.setItem('slime_quest_state', '{broken');
      expect(loadClaimedQuests()).toEqual({});
    });
  });

  describe('evolution skins', () => {
    it('defaults to the emerald skin', () => {
      expect(getSelectedSkin()).toBe('emerald');
    });

    it('persists the selected skin', () => {
      setSelectedSkin('cyan');
      expect(localStorage.getItem(SLIME_SKIN_STORAGE_KEY)).toBe('cyan');
      expect(getSelectedSkin()).toBe('cyan');
    });

    it('falls back to default for an empty selection', () => {
      setSelectedSkin('');
      expect(getSelectedSkin()).toBe('emerald');
    });

    it('unlocks skins by rank level', () => {
      expect(isSkinUnlocked('emerald', 1)).toBe(true);
      expect(isSkinUnlocked('cyan', 1)).toBe(false);
      expect(isSkinUnlocked('cyan', 2)).toBe(true);
      expect(isSkinUnlocked('quantum', 4)).toBe(false);
      expect(isSkinUnlocked('quantum', 5)).toBe(true);
      expect(getSkinUnlockLevel('unknown-skin')).toBe(1);
    });

    it('isSkinUnlocked defaults to the live level', () => {
      savePlayerXp(400); // Lv.3
      expect(isSkinUnlocked('amethyst')).toBe(true);
      expect(isSkinUnlocked('gold')).toBe(false);
    });
  });

  describe('isScrapeLikeTool', () => {
    it('matches web/search/scrape tool names', () => {
      expect(isScrapeLikeTool('web_search')).toBe(true);
      expect(isScrapeLikeTool('web_fetch')).toBe(true);
      expect(isScrapeLikeTool('pw_run')).toBe(true);
      expect(isScrapeLikeTool('cognee_add')).toBe(true);
      expect(isScrapeLikeTool('jina_reader')).toBe(true);
    });

    it('does not match unrelated tools', () => {
      expect(isScrapeLikeTool('bash')).toBe(false);
      expect(isScrapeLikeTool('write_file')).toBe(false);
      expect(isScrapeLikeTool('run_code')).toBe(false);
    });
  });
});
