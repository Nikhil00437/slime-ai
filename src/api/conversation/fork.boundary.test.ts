import { describe, it, expect } from 'vitest';
import { forkConversation, branchTitle, type ForkOptions } from './fork';
import type { Conversation, ChatMessage } from '../../types';

function makeMessage(id: string, role: ChatMessage['role'] = 'user', content = `Message ${id}`): ChatMessage {
  return {
    id,
    role,
    content,
    model: 'gpt-4o',
    provider: 'openai',
    timestamp: 1700000000,
    toolCalls: role === 'assistant' ? [{ id: 'tc1', type: 'function', function: { name: 'web_search', arguments: JSON.stringify({ q: 'test' }) } }] : undefined,
  };
}

function makeConversation(overrides: Partial<Conversation> = {}): Conversation {
  return {
    id: 'conv-root',
    title: 'Project Planning',
    messages: [
      makeMessage('m1', 'user', 'What is our goal?'),
      makeMessage('m2', 'assistant', 'To build an autonomous agent.'),
      makeMessage('m3', 'user', 'How do we test it?'),
      makeMessage('m4', 'assistant', 'With a 4-tier test expansion.'),
    ],
    createdAt: 1700000000,
    updatedAt: 1700001000,
    modelId: 'gpt-4o',
    provider: 'openai',
    isPinned: true,
    branchDepth: 0,
    ...overrides,
  };
}

describe('Conversation Fork Boundary & Defensive Tests', () => {
  describe('Empty Turns & Missing Message ID Boundaries', () => {
    it('returns null when forking an empty conversation with no messages', () => {
      const emptyConv = makeConversation({ messages: [] });
      const result = forkConversation(emptyConv, 'm1', { newId: 'fork-1' });
      expect(result).toBeNull();
    });

    it('returns null when searching for empty string or non-existent message ID', () => {
      const conv = makeConversation();
      expect(forkConversation(conv, '', { newId: 'fork-1' })).toBeNull();
      expect(forkConversation(conv, 'non-existent-id', { newId: 'fork-1' })).toBeNull();
    });

    it('handles forking at the very first message or last message', () => {
      const conv = makeConversation();

      // Fork at the very first message
      const forkFirst = forkConversation(conv, 'm1', { newId: 'fork-first' });
      expect(forkFirst).not.toBeNull();
      expect(forkFirst?.messages).toHaveLength(1);
      expect(forkFirst?.messages[0].id).toBe('m1');

      // Fork at the final message
      const forkLast = forkConversation(conv, 'm4', { newId: 'fork-last' });
      expect(forkLast).not.toBeNull();
      expect(forkLast?.messages).toHaveLength(4);
      expect(forkLast?.messages.map((m) => m.id)).toEqual(['m1', 'm2', 'm3', 'm4']);
    });
  });

  describe('Deep Branching & Lineage Preservation', () => {
    it('tracks deep multi-generation branching lineages correctly (Depth 0 -> 1 -> 2 -> 3)', () => {
      const root = makeConversation({ id: 'root', branchDepth: 0 });

      // Generation 1
      const gen1 = forkConversation(root, 'm2', { newId: 'branch-gen1' });
      expect(gen1).not.toBeNull();
      expect(gen1?.parentId).toBe('root');
      expect(gen1?.forkPointMessageId).toBe('m2');
      expect(gen1?.branchDepth).toBe(1);

      // Append new message to gen1
      const gen1WithReply: Conversation = {
        ...gen1!,
        messages: [...gen1!.messages, makeMessage('m2-b1', 'assistant', 'Gen 1 alternate answer')],
      };

      // Generation 2
      const gen2 = forkConversation(gen1WithReply, 'm2-b1', { newId: 'branch-gen2' });
      expect(gen2).not.toBeNull();
      expect(gen2?.parentId).toBe('branch-gen1');
      expect(gen2?.forkPointMessageId).toBe('m2-b1');
      expect(gen2?.branchDepth).toBe(2);

      // Append new message to gen2
      const gen2WithReply: Conversation = {
        ...gen2!,
        messages: [...gen2!.messages, makeMessage('m3-b2', 'user', 'Gen 2 follow-up')],
      };

      // Generation 3
      const gen3 = forkConversation(gen2WithReply, 'm3-b2', { newId: 'branch-gen3' });
      expect(gen3).not.toBeNull();
      expect(gen3?.parentId).toBe('branch-gen2');
      expect(gen3?.forkPointMessageId).toBe('m3-b2');
      expect(gen3?.branchDepth).toBe(3);
    });

    it('defaults branchDepth to 1 if parent branchDepth is undefined', () => {
      const convWithoutDepth = makeConversation({ branchDepth: undefined });
      const fork = forkConversation(convWithoutDepth, 'm1', { newId: 'f1' });
      expect(fork?.branchDepth).toBe(1);
    });
  });

  describe('Title Deduplication & Formatting Edge Cases', () => {
    it('formats unnumbered and numbered branch titles cleanly', () => {
      expect(branchTitle('Analysis', 1)).toBe('Analysis (Branch)');
      expect(branchTitle('Analysis', 2)).toBe('Analysis (Branch 2)');
      expect(branchTitle('Analysis', 5)).toBe('Analysis (Branch 5)');
    });

    it('strips existing branch suffix before appending new branch number', () => {
      expect(branchTitle('Analysis (Branch)', 2)).toBe('Analysis (Branch 2)');
      expect(branchTitle('Analysis (Branch 3)', 4)).toBe('Analysis (Branch 4)');
      expect(branchTitle('Analysis (Branch 99)', 1)).toBe('Analysis (Branch)');
    });

    it('preserves non-branch parentheses in title', () => {
      const titleWithParens = 'Quarterly Review (Q4 Final)';
      expect(branchTitle(titleWithParens, 1)).toBe('Quarterly Review (Q4 Final) (Branch)');
      expect(branchTitle(titleWithParens, 2)).toBe('Quarterly Review (Q4 Final) (Branch 2)');
    });
  });

  describe('Message Isolation & Immutability', () => {
    it('preserves message attributes (toolCalls, roles, timestamps) without reference contamination', () => {
      const original = makeConversation();
      const fork = forkConversation(original, 'm2', { newId: 'fork-iso' });

      expect(fork?.messages[1].toolCalls).toEqual(original.messages[1].toolCalls);

      // Mutate fork message array
      fork?.messages.push(makeMessage('m-new', 'user', 'Brand new'));
      expect(original.messages).toHaveLength(4);
    });
  });
});
