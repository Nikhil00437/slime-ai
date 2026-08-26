/**
 * Vault Assertions & Validation Helpers
 * 
 * Provides assertions for verifying conversation models, frontmatter parity,
 * markdown parsing, serialization round-trips, and inline marker preservation.
 */

import type { Conversation, ChatMessage } from './types.js';

export class VaultAssertionError extends Error {
  constructor(message: string) {
    super(`[VaultAssertionError] ${message}`);
    this.name = 'VaultAssertionError';
  }
}

export function assertConversationValid(conv: any): asserts conv is Conversation {
  if (!conv || typeof conv !== 'object') {
    throw new VaultAssertionError('Expected conversation to be a valid non-null object');
  }
  if (!conv.id || typeof conv.id !== 'string') {
    throw new VaultAssertionError(`Invalid or missing conversation id: ${conv.id}`);
  }
  if (!conv.title || typeof conv.title !== 'string') {
    throw new VaultAssertionError(`Invalid or missing conversation title: ${conv.title}`);
  }
  if (!Array.isArray(conv.messages)) {
    throw new VaultAssertionError(`Expected conv.messages to be an array, received ${typeof conv.messages}`);
  }
  if (typeof conv.createdAt !== 'number' || isNaN(conv.createdAt)) {
    throw new VaultAssertionError(`Invalid createdAt timestamp: ${conv.createdAt}`);
  }
  if (typeof conv.updatedAt !== 'number' || isNaN(conv.updatedAt)) {
    throw new VaultAssertionError(`Invalid updatedAt timestamp: ${conv.updatedAt}`);
  }

  for (let i = 0; i < conv.messages.length; i++) {
    assertMessageValid(conv.messages[i], i);
  }
}

export function assertMessageValid(msg: any, index?: number): asserts msg is ChatMessage {
  const prefix = index !== undefined ? `Message[${index}]` : 'Message';
  if (!msg || typeof msg !== 'object') {
    throw new VaultAssertionError(`${prefix} must be an object`);
  }
  if (!msg.role || !['user', 'assistant', 'tool', 'model'].includes(msg.role)) {
    throw new VaultAssertionError(`${prefix} has invalid role: ${msg.role}`);
  }
  if (typeof msg.content !== 'string') {
    throw new VaultAssertionError(`${prefix} content must be a string, received ${typeof msg.content}`);
  }
  if (typeof msg.timestamp !== 'number') {
    throw new VaultAssertionError(`${prefix} timestamp must be a valid number`);
  }
}

export function assertRoundTripEqual(original: Conversation, loaded: Conversation): void {
  assertConversationValid(original);
  assertConversationValid(loaded);

  if (original.id !== loaded.id) {
    throw new VaultAssertionError(`ID mismatch: expected "${original.id}", got "${loaded.id}"`);
  }
  if (original.title !== loaded.title) {
    throw new VaultAssertionError(`Title mismatch: expected "${original.title}", got "${loaded.title}"`);
  }
  if (original.modelId !== loaded.modelId) {
    throw new VaultAssertionError(`Model mismatch: expected "${original.modelId}", got "${loaded.modelId}"`);
  }
  if (original.provider !== loaded.provider) {
    throw new VaultAssertionError(`Provider mismatch: expected "${original.provider}", got "${loaded.provider}"`);
  }

  if (original.messages.length !== loaded.messages.length) {
    throw new VaultAssertionError(
      `Message count mismatch: expected ${original.messages.length}, got ${loaded.messages.length}`
    );
  }

  for (let i = 0; i < original.messages.length; i++) {
    const origMsg = original.messages[i];
    const loadMsg = loaded.messages[i];

    if (origMsg.role !== loadMsg.role) {
      throw new VaultAssertionError(
        `Message[${i}] role mismatch: expected "${origMsg.role}", got "${loadMsg.role}"`
      );
    }
    if (origMsg.content.trim() !== loadMsg.content.trim()) {
      throw new VaultAssertionError(
        `Message[${i}] content mismatch:\nExpected: "${origMsg.content}"\nReceived: "${loadMsg.content}"`
      );
    }

    // Check toolCalls
    if (origMsg.toolCalls && origMsg.toolCalls.length > 0) {
      if (!loadMsg.toolCalls || loadMsg.toolCalls.length !== origMsg.toolCalls.length) {
        throw new VaultAssertionError(
          `Message[${i}] toolCalls length mismatch: expected ${origMsg.toolCalls.length}, got ${loadMsg.toolCalls?.length}`
        );
      }
      for (let tcIdx = 0; tcIdx < origMsg.toolCalls.length; tcIdx++) {
        const origTc = origMsg.toolCalls[tcIdx];
        const loadTc = loadMsg.toolCalls[tcIdx];
        if (origTc.function.name !== loadTc.function.name) {
          throw new VaultAssertionError(
            `Message[${i}].toolCalls[${tcIdx}] function name mismatch: expected "${origTc.function.name}", got "${loadTc.function.name}"`
          );
        }
      }
    }

    // Check assistantSidebar thinking
    if (origMsg.assistantSidebar?.thinking) {
      if (!loadMsg.assistantSidebar?.thinking) {
        throw new VaultAssertionError(`Message[${i}] assistantSidebar.thinking missing in loaded conversation`);
      }
      if (origMsg.assistantSidebar.thinking.content !== loadMsg.assistantSidebar.thinking.content) {
        throw new VaultAssertionError(
          `Message[${i}] thinking content mismatch:\nExpected: "${origMsg.assistantSidebar.thinking.content}"\nReceived: "${loadMsg.assistantSidebar.thinking.content}"`
        );
      }
    }
  }
}

export function assertFrontmatterHasKey(markdownContent: string, key: string): void {
  const match = markdownContent.match(/^---\n([\s\S]*?)\n---\n/);
  if (!match) {
    throw new VaultAssertionError('Markdown content does not contain a valid YAML frontmatter header');
  }
  const fmLines = match[1].split('\n');
  const hasKey = fmLines.some((line) => line.trim().startsWith(`${key}:`));
  if (!hasKey) {
    throw new VaultAssertionError(`YAML frontmatter is missing expected key: "${key}"`);
  }
}
