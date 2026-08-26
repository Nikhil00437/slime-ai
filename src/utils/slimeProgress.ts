import { useSyncExternalStore } from 'react';

/**
 * Shared slime companion progression.
 *
 * The player's XP is a single source of truth persisted to localStorage so
 * every surface (quest card, sidebar companion, chat companion) renders the
 * same level and survives reloads. Fresh installs start at 0 XP (Lv.1).
 *
 * Quest progress is driven by real usage events (memory saved, scrape
 * completed, tool feedback, model selection) counted in a persisted map —
 * no more hardcoded demo progress.
 */

export interface SlimeRank {
  level: number;
  title: string;
  perk: string;
  minXp: number;
  maxXp: number;
}

export const EVOLUTION_RANKS: SlimeRank[] = [
  { level: 1, title: 'Bio-Blob Hatchling', minXp: 0, maxXp: 150, perk: 'Basic Prompt Synthesis' },
  { level: 2, title: 'Gelatinous Scout', minXp: 150, maxXp: 350, perk: 'Local Ollama Boost' },
  { level: 3, title: 'Cyber-Slime Adept', minXp: 350, maxXp: 650, perk: 'Multi-Step Web Crawl' },
  { level: 4, title: 'Vault Bio-Alchemist', minXp: 650, maxXp: 1100, perk: 'Vector RAG Fusion' },
  { level: 5, title: 'Quantum Slime Sovereign', minXp: 1100, maxXp: 2000, perk: 'Autonomous Loop Engine' },
];

export const SLIME_XP_STORAGE_KEY = 'slime_player_xp';
export const SLIME_QUESTS_STORAGE_KEY = 'slime_quest_state';
export const SLIME_EVENTS_STORAGE_KEY = 'slime_event_counts';
export const SLIME_SKIN_STORAGE_KEY = 'slime_skin';
export const DEFAULT_SKIN_ID = 'emerald';

// ==================== Quests driven by real events ====================

/** Usage events that advance quest progress. */
export type SlimeEventType = 'model_selected' | 'memory_saved' | 'scrape_completed' | 'tool_feedback';

export interface SlimeQuest {
  id: string;
  title: string;
  description: string;
  xpReward: number;
  completed: boolean;
  claimed: boolean;
  progress: number;
  maxProgress: number;
}

interface QuestDef {
  id: string;
  title: string;
  description: string;
  xpReward: number;
  event: SlimeEventType;
  maxProgress: number;
}

export const QUEST_DEFS: QuestDef[] = [
  {
    id: 'q1',
    title: 'Initialize Neural Link',
    description: 'Send a message with any local or cloud model',
    xpReward: 50,
    event: 'model_selected',
    maxProgress: 1,
  },
  {
    id: 'q2',
    title: 'Forge Vault Memory',
    description: 'Crystallize permanent knowledge in the Memory Vault',
    xpReward: 100,
    event: 'memory_saved',
    maxProgress: 3,
  },
  {
    id: 'q3',
    title: 'Bio-Crawler Extraction',
    description: 'Run a successful web search, fetch, or scrape tool',
    xpReward: 150,
    event: 'scrape_completed',
    maxProgress: 2,
  },
  {
    id: 'q4',
    title: 'Mastery Progression',
    description: 'Give a tool a thumbs-up after a good result',
    xpReward: 75,
    event: 'tool_feedback',
    maxProgress: 1,
  },
];

// ==================== Evolution skins ====================

/** Skin ids mapped to the level that unlocks them. */
export const SKIN_UNLOCK_LEVELS: Record<string, number> = {
  emerald: 1,
  cyan: 2,
  amethyst: 3,
  gold: 4,
  quantum: 5,
};

// ==================== Rank helpers ====================

export function getRankFromXp(xp: number): SlimeRank {
  const rank = EVOLUTION_RANKS.find((r) => xp >= r.minXp && xp < r.maxXp);
  return rank || EVOLUTION_RANKS[EVOLUTION_RANKS.length - 1]!;
}

export function getLevelFromXp(xp: number): number {
  return getRankFromXp(xp).level;
}

// ==================== Store (XP, events, skins) ====================

function readStoredXp(): number {
  try {
    const raw = localStorage.getItem(SLIME_XP_STORAGE_KEY);
    if (raw === null) return 0;
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed < 0) return 0;
    return parsed;
  } catch {
    return 0;
  }
}

function readStoredEventCounts(): Record<string, number> {
  try {
    const raw = localStorage.getItem(SLIME_EVENTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') return parsed as Record<string, number>;
    return {};
  } catch {
    return {};
  }
}

// Cached so useSyncExternalStore gets a stable snapshot between notifications.
let cachedXp = readStoredXp();
let cachedEventCounts = readStoredEventCounts();
let cachedSkin: string | null = null;
let version = 0;
/** Timestamp of the last rank-up; consumed by the mood-aware companion. */
let lastLevelUpAt = 0;

const listeners = new Set<() => void>();

function notify() {
  version++;
  listeners.forEach((l) => l());
}

export function loadPlayerXp(): number {
  return cachedXp;
}

export function savePlayerXp(xp: number): void {
  const safe = Number.isFinite(xp) && xp > 0 ? Math.floor(xp) : 0;
  cachedXp = safe;
  try {
    localStorage.setItem(SLIME_XP_STORAGE_KEY, String(safe));
  } catch {
    // Storage unavailable (private mode, tests) — keep the in-memory value.
  }
  notify();
}

export function addPlayerXp(amount: number): number {
  const before = cachedXp;
  const next = Math.max(0, before + Math.max(0, Math.floor(amount)));
  if (getLevelFromXp(next) > getLevelFromXp(before)) {
    lastLevelUpAt = Date.now();
  }
  savePlayerXp(next);
  return next;
}

export function getLastLevelUpAt(): number {
  return lastLevelUpAt;
}

// ==================== Event counting ====================

export function getEventCounts(): Record<SlimeEventType | string, number> {
  return cachedEventCounts;
}

/**
 * Record a real usage event. Returns the event's new count. Notifies the
 * store so quest UIs re-render with fresh progress.
 */
export function recordSlimeEvent(type: SlimeEventType): number {
  const next = (cachedEventCounts[type] ?? 0) + 1;
  cachedEventCounts = { ...cachedEventCounts, [type]: next };
  try {
    localStorage.setItem(SLIME_EVENTS_STORAGE_KEY, JSON.stringify(cachedEventCounts));
  } catch {
    // Storage unavailable — counts stay in memory for this session.
  }
  notify();
  return next;
}

/** True when the tool name looks like a web/search/scrape tool (drives the Bio-Crawler quest). */
export function isScrapeLikeTool(toolName: string): boolean {
  return /(^|_)(web_search|web_fetch|pw_run|cognee_|scrape|crawl|jina|firecrawl|search)/i.test(toolName);
}

// ==================== Quest building ====================

/** Claimed-quest flags, keyed by quest id; only claimed ids are stored. */
export function loadClaimedQuests(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(SLIME_QUESTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') return parsed as Record<string, boolean>;
    return {};
  } catch {
    return {};
  }
}

export function saveClaimedQuests(state: Record<string, boolean>): void {
  try {
    localStorage.setItem(SLIME_QUESTS_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage unavailable — quest claim state simply won't persist.
  }
}

// Snapshot cache: stable object identity per store version for useSyncExternalStore.
let questCacheVersion = -1;
let questCache: SlimeQuest[] = [];

export function buildQuests(): SlimeQuest[] {
  if (questCacheVersion === version) return questCache;
  const claimed = loadClaimedQuests();
  const counts = cachedEventCounts;
  questCache = QUEST_DEFS.map((def) => {
    const progress = Math.min(counts[def.event] ?? 0, def.maxProgress);
    return {
      id: def.id,
      title: def.title,
      description: def.description,
      xpReward: def.xpReward,
      completed: progress >= def.maxProgress,
      claimed: !!claimed[def.id],
      progress,
      maxProgress: def.maxProgress,
    };
  });
  questCacheVersion = version;
  return questCache;
}

// ==================== Skins ====================

export function getSelectedSkin(): string {
  if (cachedSkin !== null) return cachedSkin;
  try {
    const raw = localStorage.getItem(SLIME_SKIN_STORAGE_KEY);
    cachedSkin = typeof raw === 'string' && raw ? raw : DEFAULT_SKIN_ID;
  } catch {
    cachedSkin = DEFAULT_SKIN_ID;
  }
  return cachedSkin;
}

export function setSelectedSkin(skinId: string): void {
  cachedSkin = skinId || DEFAULT_SKIN_ID;
  try {
    localStorage.setItem(SLIME_SKIN_STORAGE_KEY, cachedSkin);
  } catch {
    // Storage unavailable — selection lasts this session.
  }
  notify();
}

export function getSkinUnlockLevel(skinId: string): number {
  return SKIN_UNLOCK_LEVELS[skinId] ?? 1;
}

export function isSkinUnlocked(skinId: string, level: number = getLevelFromXp(cachedXp)): boolean {
  return level >= getSkinUnlockLevel(skinId);
}

// ==================== React bindings ====================

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

function getSnapshotVersion(): number {
  return version;
}

/** Re-renders on every store change (XP, events, skins). */
export function useSlimeStoreVersion(): number {
  return useSyncExternalStore(subscribe, getSnapshotVersion, () => 0);
}

/** Live companion level; re-renders whenever XP changes anywhere in the app. */
export function useSlimeLevel(): number {
  useSlimeStoreVersion();
  return getLevelFromXp(cachedXp);
}

/** Live quest list with real event progress. */
export function useSlimeQuests(): SlimeQuest[] {
  useSlimeStoreVersion();
  return buildQuests();
}

/** Live selected skin id (persisted). */
export function useSelectedSkin(): string {
  useSlimeStoreVersion();
  return getSelectedSkin();
}

/** Reset for tests: restores a fresh-install state and clears storage. */
export function resetSlimeProgressForTests(): void {
  cachedXp = 0;
  cachedEventCounts = {};
  cachedSkin = null;
  lastLevelUpAt = 0;
  try {
    localStorage.removeItem(SLIME_XP_STORAGE_KEY);
    localStorage.removeItem(SLIME_QUESTS_STORAGE_KEY);
    localStorage.removeItem(SLIME_EVENTS_STORAGE_KEY);
    localStorage.removeItem(SLIME_SKIN_STORAGE_KEY);
  } catch {
    // ignore
  }
  notify();
}
