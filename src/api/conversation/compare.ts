/**
 * Per-message model compare — "ask another model the same question".
 * The Slime-Arena compare mode streams *one prompt* to *many models*
 * up front; this module powers the on-demand variant: pick a past
 * assistant message, re-answer its preceding user prompt with a
 * different model, and merge the result into `compareResponses` for
 * the existing side-by-side Arena renderer.
 *
 * Pure helpers only (ADR-0002): history slicing, response merging,
 * and winner voting. Streaming orchestration lives in the App
 * context, which wires these to React state.
 */

import { ChatMessage, ModelResponse, ProviderType } from '../../types';

/** Minimal message shape this module needs to read history. */
export interface ChatMessageLike {
  id: string;
  role: string;
  content: string;
}

export interface CompareHistory {
  /** Messages to send as context (ends with the user's question). */
  history: ChatMessageLike[];
  /** The user prompt the target assistant message answered. */
  prompt: string;
}

/**
 * Slice the messages that precede `assistantMessageId` down to the
 * last user message, so a fresh model answers the exact question the
 * original assistant message responded to. Tool results that trail
 * the question are excluded (the re-answering model has not run
 * those tools). Returns `null` when the target is unknown or no user
 * message precedes it.
 */
export function buildCompareHistory(
  messages: ChatMessageLike[],
  assistantMessageId: string,
): CompareHistory | null {
  const targetIndex = messages.findIndex((m) => m.id === assistantMessageId);
  if (targetIndex === -1) return null;

  let userIndex = -1;
  for (let i = targetIndex - 1; i >= 0; i -= 1) {
    if (messages[i]?.role === 'user') {
      userIndex = i;
      break;
    }
  }
  if (userIndex === -1) return null;

  return {
    history: messages.slice(0, userIndex + 1),
    prompt: messages[userIndex]?.content ?? '',
  };
}

/** A streaming placeholder entry shown while the challenger model thinks. */
export function createPendingCompare(modelId: string, provider: ProviderType): ModelResponse {
  return {
    content: '',
    model: modelId,
    provider,
    isStreaming: true,
    responseTime: 0,
    tokensPerSec: 0,
  };
}

/**
 * Immutably merge `patch` into the `compareResponses` entry for
 * `modelId`, creating the map (and a pending placeholder) when the
 * message has none yet. Sibling entries are untouched.
 */
export function upsertCompareResponse(
  message: ChatMessage,
  modelId: string,
  patch: Partial<ModelResponse>,
): ChatMessage {
  const current = message.compareResponses?.[modelId];
  return {
    ...message,
    compareResponses: {
      ...message.compareResponses,
      [modelId]: {
        ...(current ?? createPendingCompare(modelId, message.provider)),
        ...patch,
      },
    },
  };
}

/**
 * Mark `winnerModelId` as 'better' and every other compared model as
 * 'worse'. Immutable; returns the same reference when the message has
 * no compare responses. Unknown winner ids are ignored.
 */
export function castVote(message: ChatMessage, winnerModelId: string): ChatMessage {
  if (!message.compareResponses) return message;
  const updated: Record<string, ModelResponse> = {};
  for (const [modelId, response] of Object.entries(message.compareResponses)) {
    updated[modelId] = {
      ...response,
      rating: modelId === winnerModelId ? 'better' : 'worse',
    };
  }
  return { ...message, compareResponses: updated };
}
