/**
 * Reminders — "remind me in 10 minutes". Pure scheduling logic: parse
 * a natural-language delay, schedule, detect due reminders, dismiss,
 * snooze, and persist. The store context and the bell UI are
 * read-only consumers; notifications are fired there, not here.
 *
 * Pure (ADR-0002): ids and clocks come in via deps, never generated
 * here.
 */

export interface Reminder {
  id: string;
  text: string;
  /** Epoch ms when the reminder fires. */
  at: number;
  createdAt: number;
  done: boolean;
  /** True once the user has been notified (so ticks don't re-fire). */
  notified: boolean;
}

/** Minimal localStorage-style seam. */
export interface KvLike {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export const REMINDERS_KEY = 'slime_reminders';

const MINUTE_MS = 60_000;

const PHRASE_RE =
  /(?:^|\b)in\s+(\d+(?:\.\d+)?)\s*(seconds?|minutes?|mins?|hours?)\b/i;
const SHORTHAND_RE = /^(\d+(?:\.\d+)?)\s*([smh])\b/i;

/**
 * Parse a natural-language delay into minutes: "in 10 minutes" → 10,
 * "in 2 hours" → 120, "in 30 seconds" → 0.5, "5m" / "2h" shorthand.
 * Returns `null` when nothing parses.
 */
export function parseDelay(text: string): number | null {
  const trimmed = text.trim();
  const phrase = trimmed.match(PHRASE_RE);
  if (phrase) {
    const value = Number(phrase[1]);
    const unit = phrase[2]?.toLowerCase() ?? '';
    if (unit.startsWith('second')) return value / 60;
    if (unit.startsWith('hour')) return value * 60;
    return value;
  }
  const shorthand = trimmed.match(SHORTHAND_RE);
  if (shorthand) {
    const value = Number(shorthand[1]);
    const unit = shorthand[2]?.toLowerCase() ?? '';
    if (unit === 's') return value / 60;
    if (unit === 'h') return value * 60;
    return value;
  }
  return null;
}

export interface CreateReminderDeps {
  id: string;
  now: number;
}

export function createReminder(
  text: string,
  delayMinutes: number,
  deps: CreateReminderDeps,
): Reminder {
  return {
    id: deps.id,
    text,
    at: deps.now + Math.round(delayMinutes * MINUTE_MS),
    createdAt: deps.now,
    done: false,
    notified: false,
  };
}

/** Reminders that should be ringing now: not done, at or before `now`, most overdue first. */
export function dueReminders(reminders: Reminder[], now: number): Reminder[] {
  return reminders
    .filter((r) => !r.done && r.at <= now)
    .sort((a, b) => b.at - a.at);
}

export function dismissReminder(reminders: Reminder[], id: string): Reminder[] {
  return reminders.map((r) => (r.id === id ? { ...r, done: true } : r));
}

export function snoozeReminder(
  reminders: Reminder[],
  id: string,
  minutes: number,
  now: number,
): Reminder[] {
  return reminders.map((r) =>
    r.id === id ? { ...r, at: now + Math.round(minutes * MINUTE_MS), notified: false } : r,
  );
}

export function markNotified(reminders: Reminder[], id: string): Reminder[] {
  return reminders.map((r) => (r.id === id ? { ...r, notified: true } : r));
}

/** Load from the KV seam; corrupt or missing data yields []. */
export function loadReminders(kv: KvLike): Reminder[] {
  const raw = kv.get(REMINDERS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Reminder[]) : [];
  } catch {
    return [];
  }
}

export function saveReminders(kv: KvLike, reminders: Reminder[]): void {
  kv.set(REMINDERS_KEY, JSON.stringify(reminders));
}
