import { describe, it, expect } from 'vitest';
import { Conversation, ChatMessage } from '../../types';
import { forkConversation, branchTitle } from './fork';

function makeMessage(id: string, role: ChatMessage['role'] = 'user'): ChatMessage {
  return {
    id,
    role,
    content: `${role} ${id}`,
    model: 'gpt-4o',
    provider: 'openai',
    timestamp: 1000,
  };
}

function makeConversation(overrides: Partial<Conversation> = {}): Conversation {
  return {
    id: 'conv-1',
    title: 'My Chat',
    messages: [makeMessage('msg-1'), makeMessage('msg-2', 'assistant'), makeMessage('msg-3')],
    createdAt: 100,
    updatedAt: 200,
    modelId: 'gpt-4o',
    provider: 'openai',
    isPinned: true,
    ...overrides,
  };
}

describe('forkConversation', () => {
  it('clones the prefix of messages through the fork point (inclusive)', () => {
    const fork = forkConversation(makeConversation(), 'msg-2', { newId: 'fork-1' });
    expect(fork?.messages.map((m) => m.id)).toEqual(['msg-1', 'msg-2']);
  });

  it('returns null when the message is not in the conversation', () => {
    expect(forkConversation(makeConversation(), 'missing', { newId: 'fork-1' })).toBeNull();
  });

  it('uses the supplied new id', () => {
    const fork = forkConversation(makeConversation(), 'msg-1', { newId: 'fork-9' });
    expect(fork?.id).toBe('fork-9');
  });

  it('titles the branch "(Branch)" and "(Branch N)" for numbered forks', () => {
    const base = makeConversation();
    expect(forkConversation(base, 'msg-1', { newId: 'a' })?.title).toBe('My Chat (Branch)');
    expect(forkConversation(base, 'msg-1', { newId: 'b', branchNumber: 3 })?.title).toBe(
      'My Chat (Branch 3)',
    );
  });

  it('records fork lineage metadata (parent, fork point, depth)', () => {
    const fork = forkConversation(makeConversation(), 'msg-2', { newId: 'fork-1' });
    expect(fork?.parentId).toBe('conv-1');
    expect(fork?.forkPointMessageId).toBe('msg-2');
    expect(fork?.branchDepth).toBe(1);
  });

  it('increments branch depth from the parent', () => {
    const parent = makeConversation({ branchDepth: 2 });
    expect(forkConversation(parent, 'msg-1', { newId: 'f' })?.branchDepth).toBe(3);
  });

  it('copies model/provider and resets pin + timestamps', () => {
    const fork = forkConversation(makeConversation(), 'msg-1', {
      newId: 'f',
      now: 9876,
    });
    expect(fork?.modelId).toBe('gpt-4o');
    expect(fork?.provider).toBe('openai');
    expect(fork?.isPinned).toBe(false);
    expect(fork?.createdAt).toBe(9876);
    expect(fork?.updatedAt).toBe(9876);
  });

  it('does not mutate the original conversation', () => {
    const conv = makeConversation();
    const before = JSON.stringify(conv);
    forkConversation(conv, 'msg-2', { newId: 'f' });
    expect(JSON.stringify(conv)).toBe(before);
  });
});

describe('branchTitle', () => {
  it('dedupes numbered branches from an existing (Branch) title', () => {
    expect(branchTitle('My Chat (Branch)', 2)).toBe('My Chat (Branch 2)');
    expect(branchTitle('My Chat (Branch 3)', 4)).toBe('My Chat (Branch 4)');
  });
});
