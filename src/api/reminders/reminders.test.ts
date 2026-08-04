import { describe, it, expect } from 'vitest';
import {
  parseDelay,
  createReminder,
  dueReminders,
  dismissReminder,
  snoozeReminder,
  markNotified,
  loadReminders,
  saveReminders,
  Reminder,
  KvLike,
} from './reminders';

const NOW = 1_000_000;

function makeReminder(overrides: Partial<Reminder> = {}): Reminder {
  return {
    id: 'r1',
    text: 'Take a break',
    at: NOW + 600_000,
    createdAt: NOW,
    done: false,
    notified: false,
    ...overrides,
  };
}

function makeKv(initial: Record<string, string> = {}): KvLike {
  const store = new Map(Object.entries(initial));
  return {
    get: (k: string) => store.get(k) ?? null,
    set: (k: string, v: string) => { store.set(k, v); },
  };
}

describe('parseDelay', () => {
  it('parses "in N minutes"', () => {
    expect(parseDelay('in 10 minutes')).toBe(10);
    expect(parseDelay('remind me in 15 minutes please')).toBe(15);
    expect(parseDelay('in 5 mins')).toBe(5);
  });

  it('parses "in N hours"', () => {
    expect(parseDelay('in 2 hours')).toBe(120);
    expect(parseDelay('in 1 hour')).toBe(60);
  });

  it('parses "in N seconds" as fractional minutes', () => {
    expect(parseDelay('in 30 seconds')).toBe(0.5);
  });

  it('parses m/h shorthand', () => {
    expect(parseDelay('5m')).toBe(5);
    expect(parseDelay('2h')).toBe(120);
  });

  it('returns null for unparsable text', () => {
    expect(parseDelay('hello world')).toBeNull();
    expect(parseDelay('')).toBeNull();
    expect(parseDelay('remind me tomorrow')).toBeNull();
  });
});

describe('createReminder', () => {
  it('schedules at now + delay', () => {
    const r = createReminder('Drink water', 10, { id: 'r9', now: NOW });
    expect(r).toEqual({
      id: 'r9',
      text: 'Drink water',
      at: NOW + 600_000,
      createdAt: NOW,
      done: false,
      notified: false,
    });
  });

  it('accepts fractional delays', () => {
    expect(createReminder('x', 0.5, { id: 'a', now: NOW }).at).toBe(NOW + 30_000);
  });
});

describe('dueReminders', () => {
  const list = [
    makeReminder({ id: 'future', at: NOW + 1000 }),
    makeReminder({ id: 'due', at: NOW - 1000 }),
    makeReminder({ id: 'done', at: NOW - 5000, done: true }),
    makeReminder({ id: 'boundary', at: NOW }),
  ];

  it('returns not-done reminders at or before now, sorted by due time', () => {
    expect(dueReminders(list, NOW).map((r) => r.id)).toEqual(['boundary', 'due']);
  });

  it('returns empty when nothing is due', () => {
    expect(dueReminders([makeReminder({ at: NOW + 1000 })], NOW)).toEqual([]);
  });
});

describe('dismissReminder / snoozeReminder / markNotified', () => {
  it('marks a reminder done without mutating the input', () => {
    const list = [makeReminder()];
    const updated = dismissReminder(list, 'r1');
    expect(updated[0]?.done).toBe(true);
    expect(list[0]?.done).toBe(false);
  });

  it('reschedules a reminder and clears its notified flag', () => {
    const list = [makeReminder({ notified: true })];
    const updated = snoozeReminder(list, 'r1', 10, NOW);
    expect(updated[0]?.at).toBe(NOW + 600_000);
    expect(updated[0]?.notified).toBe(false);
  });

  it('marks a reminder as notified', () => {
    const list = [makeReminder()];
    expect(markNotified(list, 'r1')[0]?.notified).toBe(true);
  });

  it('leaves the list untouched for unknown ids', () => {
    const list = [makeReminder()];
    expect(dismissReminder(list, 'ghost')).toEqual(list);
    expect(snoozeReminder(list, 'ghost', 5, NOW)).toEqual(list);
    expect(markNotified(list, 'ghost')).toEqual(list);
  });
});

describe('persistence', () => {
  it('loads an empty store as []', () => {
    expect(loadReminders(makeKv())).toEqual([]);
  });

  it('tolerates corrupt JSON', () => {
    expect(loadReminders(makeKv({ slime_reminders: 'not json{' }))).toEqual([]);
  });

  it('round-trips a saved list', () => {
    const kv = makeKv();
    const list = [makeReminder({ text: 'Ship the feature' })];
    saveReminders(kv, list);
    expect(loadReminders(kv)).toEqual(list);
  });
});
