import React, { useState } from 'react';
import { Bell, Clock, X } from 'lucide-react';
import { useReminders } from '../store/ReminderContext';
import { Reminder } from '../api/reminders/reminders';

/**
 * Reminder bell — the only UI for scheduled reminders. Shows a badge
 * with the number of reminders ringing right now, and a popover to
 * schedule ("in 10 minutes"), dismiss, or snooze. Read-only consumer
 * of ReminderContext; no logic lives here.
 */

function relativeTime(at: number, now: number): string {
  const minutes = Math.round((at - now) / 60_000);
  if (minutes <= 0) return 'just now';
  if (minutes < 60) return `in ${minutes}m`;
  const hours = Math.round(minutes / 60);
  return `in ${hours}h`;
}

export default function ReminderBell() {
  const { due, reminders, dueCount, addReminder, dismiss, snooze } = useReminders();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [feedback, setFeedback] = useState<'ok' | 'bad' | null>(null);

  const now = Date.now();
  const upcoming = reminders
    .filter((r) => !r.done && r.at > now)
    .sort((a, b) => a.at - b.at)
    .slice(0, 5);

  const submit = () => {
    const text = input.trim();
    if (!text) return;
    if (addReminder(text)) {
      setInput('');
      setFeedback('ok');
    } else {
      setFeedback('bad');
    }
    window.setTimeout(() => setFeedback(null), 1500);
  };

  const reminderRow = (r: Reminder, isDue: boolean) => (
    <div
      key={r.id}
      className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs ${
        isDue ? 'bg-slime-500/10 border border-slime-500/25' : 'bg-dark-900/40 border border-dark-800'
      }`}
    >
      <div className="flex-1 min-w-0">
        <p className="text-dark-100 truncate">{r.text}</p>
        <p className={`text-[10px] font-mono ${isDue ? 'text-slime-400' : 'text-dark-500'}`}>
          {isDue ? 'Due' : relativeTime(r.at, now)}
        </p>
      </div>
      <button
        onClick={() => snooze(r.id)}
        className="p-1 text-dark-500 hover:text-dark-100 transition-colors cursor-pointer"
        title="Snooze 10 minutes"
      >
        <Clock size={12} />
      </button>
      <button
        onClick={() => dismiss(r.id)}
        className="p-1 text-dark-500 hover:text-red-400 transition-colors cursor-pointer"
        title="Dismiss"
      >
        <X size={12} />
      </button>
    </div>
  );

  return (
    <div className="relative shrink-0">
      <button
        onClick={() => setOpen(!open)}
        className={`relative p-1.5 rounded-lg transition-colors cursor-pointer ${
          open ? 'bg-dark-700/60 text-dark-100' : 'text-dark-400 hover:text-dark-100 hover:bg-dark-700/40'
        }`}
        title="Reminders"
      >
        <Bell size={15} />
        {dueCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[14px] h-[14px] px-0.5 flex items-center justify-center text-[9px] font-bold text-dark-950 bg-slime-400 rounded-full animate-pulse">
            {dueCount}
          </span>
        )}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-full mt-2 z-50 w-72 bg-dark-850/95 backdrop-blur-xl border border-dark-700/50 rounded-xl shadow-2xl animate-fade-in overflow-hidden">
            <div className="px-3 py-2 border-b border-dark-800 flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-dark-400">
                Reminders
              </span>
              <span className="text-[10px] font-mono text-dark-600">
                {dueCount} due
              </span>
            </div>

            <div className="p-2.5 border-b border-dark-800">
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && submit()}
                placeholder="Remind me in 10 minutes"
                className={`w-full bg-dark-900 border rounded-lg px-2.5 py-1.5 text-xs text-dark-100 placeholder-dark-600 focus:outline-none ${
                  feedback === 'bad'
                    ? 'border-red-500/50'
                    : feedback === 'ok'
                      ? 'border-slime-500/50'
                      : 'border-dark-700/50 focus:border-slime-500/40'
                }`}
              />
              {feedback === 'ok' && (
                <p className="text-[10px] text-slime-400 mt-1">Scheduled.</p>
              )}
              {feedback === 'bad' && (
                <p className="text-[10px] text-red-400 mt-1">
                  Couldn't parse a delay — try "in 10 minutes".
                </p>
              )}
            </div>

            <div className="p-2 flex flex-col gap-1.5 max-h-64 overflow-y-auto">
              {due.map((r) => reminderRow(r, true))}
              {upcoming.map((r) => reminderRow(r, false))}
              {due.length === 0 && upcoming.length === 0 && (
                <p className="text-xs text-dark-500 text-center py-3">
                  No reminders scheduled.
                </p>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
