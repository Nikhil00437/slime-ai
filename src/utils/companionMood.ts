import { useEffect, useState } from 'react';
import type { SlimeMood } from '../components/SlimeCompanion';
import { useChat } from '../store/ChatContext';
import { useTools } from '../store/ToolContext';
import { useConversations } from '../store/ConversationContext';
import { getLastLevelUpAt } from './slimeProgress';

/**
 * Mood-aware companion: derive the mascot's mood from live session state so
 * it doubles as a status display.
 *
 * Priority (highest first):
 *   glitch     — a turn errored within the last few seconds
 *   processing — a tool is executing
 *   thinking   — the model is streaming a response
 *   celebrating— the player just ranked up
 *   sleeping   — no activity for 5+ minutes
 *   idle       — anything else
 */

/** Module-level error timestamp, stamped by ChatContext's error seam. */
let lastErrorAt = 0;

export function markCompanionError(now: number = Date.now()): void {
  lastErrorAt = now;
}

export function getLastErrorAt(): number {
  return lastErrorAt;
}

export interface CompanionMoodInput {
  isLoading: boolean;
  isExecutingTool: boolean;
  /** Epoch ms of the last conversation activity (message sent/updated). */
  lastActivityAt: number;
  now: number;
  lastErrorAt?: number;
  lastLevelUpAt?: number;
  /** Idle threshold before the slime dozes off. */
  idleSleepMs?: number;
  /** How long an error keeps the glitch face. */
  errorWindowMs?: number;
  /** How long a rank-up celebration lasts. */
  celebrateMs?: number;
}

export function deriveCompanionMood(input: CompanionMoodInput): SlimeMood {
  const {
    isLoading,
    isExecutingTool,
    lastActivityAt,
    now,
    lastErrorAt: errAt = 0,
    lastLevelUpAt: upAt = 0,
    idleSleepMs = 5 * 60 * 1000,
    errorWindowMs = 8000,
    celebrateMs = 6000,
  } = input;

  if (errAt > 0 && now - errAt < errorWindowMs) return 'glitch';
  if (isExecutingTool) return 'processing';
  if (isLoading) return 'thinking';
  if (upAt > 0 && now - upAt < celebrateMs) return 'celebrating';
  if (lastActivityAt > 0 && now - lastActivityAt >= idleSleepMs) return 'sleeping';
  return 'idle';
}

/**
 * Live companion mood. Must be used inside the Chat/Tools/Conversations
 * providers (Sidebar and ChatPanel both qualify).
 */
export function useCompanionMood(): SlimeMood {
  const { isLoading } = useChat();
  const { isExecutingTool } = useTools();
  const { activeConversation } = useConversations();

  // Periodic tick so the sleeping threshold triggers without user input.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);

  const lastActivityAt = activeConversation?.updatedAt ?? activeConversation?.createdAt ?? 0;

  return deriveCompanionMood({
    isLoading,
    isExecutingTool,
    lastActivityAt,
    now,
    lastErrorAt: getLastErrorAt(),
    lastLevelUpAt: getLastLevelUpAt(),
  });
}
