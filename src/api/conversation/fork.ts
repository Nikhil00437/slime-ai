/**
 * Conversation fork — the pure logic behind "continue from here as a
 * new chat". `branchConversation` (in the Conversation context) used
 * to hand-roll this prefix-clone inline; the metadata it adds here
 * (`parentId`, `forkPointMessageId`, `branchDepth`) lets the Sidebar
 * render the branch tree and lets users trace a branch back to its
 * origin.
 *
 * Pure: no IO, no state mutation (ADR-0002). The caller supplies the
 * new id and timestamps so this module never touches clocks or
 * entropy sources.
 */

import { Conversation } from '../../types';

export interface ForkOptions {
  /** Id for the new branch conversation (caller-owned). */
  newId: string;
  /** 1-based branch counter among siblings, for title dedupe. */
  branchNumber?: number;
  /** Timestamp for createdAt/updatedAt. Defaults to Date.now(). */
  now?: number;
}

const BRANCH_SUFFIX = / \(Branch(?: \d+)?\)$/;

/**
 * Build a numbered branch title from a base title, deduping an
 * existing "(Branch)" suffix: "My Chat (Branch)" + 2 → "My Chat
 * (Branch 2)".
 */
export function branchTitle(baseTitle: string, branchNumber: number): string {
  const stripped = baseTitle.replace(BRANCH_SUFFIX, '');
  return branchNumber > 1 ? `${stripped} (Branch ${branchNumber})` : `${stripped} (Branch)`;
}

/**
 * Fork a conversation at `messageId`: the branch keeps every message
 * up to and including the fork point, then continues fresh.
 *
 * Returns `null` when `messageId` is not in the conversation. Never
 * mutates the input.
 */
export function forkConversation(
  conversation: Conversation,
  messageId: string,
  options: ForkOptions,
): Conversation | null {
  const messageIndex = conversation.messages.findIndex((m) => m.id === messageId);
  if (messageIndex === -1) return null;

  const now = options.now ?? Date.now();
  const branch: Conversation = {
    id: options.newId,
    title: branchTitle(conversation.title, options.branchNumber ?? 1),
    messages: conversation.messages.slice(0, messageIndex + 1),
    createdAt: now,
    updatedAt: now,
    modelId: conversation.modelId,
    provider: conversation.provider,
    isPinned: false,
    parentId: conversation.id,
    forkPointMessageId: messageId,
    branchDepth: (conversation.branchDepth ?? 0) + 1,
  };

  return branch;
}
