import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import {
  Reminder,
  createReminder,
  dueReminders,
  dismissReminder,
  snoozeReminder,
  markNotified,
  loadReminders,
  saveReminders,
  parseDelay,
} from '../api/reminders/reminders';

/**
 * Reminders context — the focused store for scheduled reminders
 * (ADR-0001). Owns persistence (localStorage), the tick loop that
 * fires browser notifications for newly-due reminders, and the
 * actions the bell UI calls. Pure logic lives in
 * src/api/reminders/reminders.ts; this file only wires it to state.
 */

const TICK_MS = 15_000;
const kv = {
  get: (key: string) => {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set: (key: string, value: string) => {
    try { localStorage.setItem(key, value); } catch { /* storage full */ }
  },
};

export interface ReminderContextType {
  reminders: Reminder[];
  /** Reminders ringing right now (not done, due). */
  due: Reminder[];
  dueCount: number;
  /**
   * Add a reminder from natural language ("in 10 minutes", "5m").
   * Returns false when the delay does not parse.
   */
  addReminder: (text: string) => boolean;
  dismiss: (id: string) => void;
  snooze: (id: string, minutes?: number) => void;
}

const ReminderContext = createContext<ReminderContextType | undefined>(undefined);

export function ReminderProvider({ children }: { children: React.ReactNode }) {
  const [reminders, setReminders] = useState<Reminder[]>(() => loadReminders(kv));
  const notifiedIds = useRef<Set<string>>(new Set());

  const persist = useCallback((next: Reminder[]) => {
    setReminders(next);
    saveReminders(kv, next);
  }, []);

  const addReminder = useCallback(
    (text: string): boolean => {
      const delayMinutes = parseDelay(text);
      if (delayMinutes === null) return false;
      const reminder = createReminder(text, delayMinutes, {
        id: `rem-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        now: Date.now(),
      });
      persist([...loadReminders(kv), reminder]);
      // Ask for permission only when the user first schedules something.
      if ('Notification' in window && Notification.permission === 'default') {
        void Notification.requestPermission();
      }
      return true;
    },
    [persist],
  );

  const dismiss = useCallback(
    (id: string) => persist(dismissReminder(loadReminders(kv), id)),
    [persist],
  );

  const snooze = useCallback(
    (id: string, minutes = 10) =>
      persist(snoozeReminder(loadReminders(kv), id, minutes, Date.now())),
    [persist],
  );

  // Tick: fire notifications for newly-due reminders, once each.
  useEffect(() => {
    const tick = () => {
      const current = loadReminders(kv);
      const due = dueReminders(current, Date.now());
      const newlyDue = due.filter((r) => !r.notified && !notifiedIds.current.has(r.id));
      if (newlyDue.length === 0) return;

      notifiedIds.current = new Set([...notifiedIds.current, ...newlyDue.map((r) => r.id)]);
      const marked = newlyDue.reduce(
        (list, r) => markNotified(list, r.id),
        current,
      );
      saveReminders(kv, marked);
      setReminders(marked);

      if ('Notification' in window && Notification.permission === 'granted') {
        for (const r of newlyDue) {
          try {
            new Notification('Slime reminder', { body: r.text });
          } catch { /* notification blocked */ }
        }
      }
    };
    const interval = window.setInterval(tick, TICK_MS);
    return () => window.clearInterval(interval);
  }, []);

  const due = dueReminders(reminders, Date.now());

  return (
    <ReminderContext.Provider
      value={{ reminders, due, dueCount: due.length, addReminder, dismiss, snooze }}
    >
      {children}
    </ReminderContext.Provider>
  );
}

export function useReminders(): ReminderContextType {
  const ctx = useContext(ReminderContext);
  if (!ctx) throw new Error('useReminders must be used within ReminderProvider');
  return ctx;
}
