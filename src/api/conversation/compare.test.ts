import { describe, it, expect } from 'vitest';
import { ChatMessage, ModelResponse, ProviderType } from '../../types';
import {
  buildCompareHistory,
  createPendingCompare,
  upsertCompareResponse,
  castVote,
} from './compare';

function makeMessage(id: string, role: ChatMessage['role'], content = `${role} ${id}`): ChatMessage {
  return {
    id,
    role,
    content,
    model: 'gpt-4o',
    provider: 'openai' as ProviderType,
    timestamp: 1000,
  };
}

describe('buildCompareHistory', () => {
  it('returns history up to and including the preceding user message', () => {
    const messages = [
      makeMessage('u1', 'user', 'First question'),
      makeMessage('a1', 'assistant', 'First answer'),
      makeMessage('u2', 'user', 'Second question'),
      makeMessage('a2', 'assistant', 'Second answer'),
    ];
    const result = buildCompareHistory(messages, 'a2');
    expect(result?.prompt).toBe('Second question');
    expect(result?.history.map((m) => m.id)).toEqual(['u1', 'a1', 'u2']);
  });

  it('excludes tool results that trail the user message', () => {
    const messages = [
      makeMessage('u1', 'user', 'Run a tool'),
      makeMessage('t1', 'tool', 'tool output'),
      makeMessage('a1', 'assistant', 'Done'),
    ];
    const result = buildCompareHistory(messages, 'a1');
    expect(result?.history.map((m) => m.id)).toEqual(['u1']);
  });

  it('returns null when the assistant message id is unknown', () => {
    expect(buildCompareHistory([makeMessage('u1', 'user')], 'ghost')).toBeNull();
  });

  it('returns null when no user message precedes the target', () => {
    expect(
      buildCompareHistory([makeMessage('s1', 'system'), makeMessage('a1', 'assistant')], 'a1'),
    ).toBeNull();
  });
});

describe('createPendingCompare', () => {
  it('seeds a streaming placeholder entry', () => {
    const entry = createPendingCompare('claude-3-5-sonnet', 'anthropic');
    expect(entry).toEqual({
      content: '',
      model: 'claude-3-5-sonnet',
      provider: 'anthropic',
      isStreaming: true,
      responseTime: 0,
      tokensPerSec: 0,
    });
  });
});

describe('upsertCompareResponse', () => {
  it('creates the compareResponses map when absent', () => {
    const msg = makeMessage('a1', 'assistant', '');
    const updated = upsertCompareResponse(msg, 'gemini', { content: 'hi' });
    expect(updated.compareResponses?.['gemini']?.content).toBe('hi');
    expect(updated.compareResponses?.['gemini']?.model).toBe('gemini');
  });

  it('merges a patch into an existing entry and keeps siblings', () => {
    const msg: ChatMessage = {
      ...makeMessage('a1', 'assistant'),
      compareResponses: {
        gpt: { content: 'A', model: 'gpt', provider: 'openai', isStreaming: true },
      },
    };
    const updated = upsertCompareResponse(msg, 'gpt', { content: 'AB', isStreaming: false });
    expect(updated.compareResponses?.gpt.content).toBe('AB');
    expect(updated.compareResponses?.gpt.isStreaming).toBe(false);
    expect(Object.keys(updated.compareResponses ?? {})).toEqual(['gpt']);
  });

  it('is immutable: returns a new message object', () => {
    const msg = makeMessage('a1', 'assistant');
    const updated = upsertCompareResponse(msg, 'gemini', { content: 'hi' });
    expect(updated).not.toBe(msg);
    expect(msg.compareResponses).toBeUndefined();
  });
});

describe('castVote', () => {
  it('marks the winner better and the rest worse', () => {
    const msg: ChatMessage = {
      ...makeMessage('a1', 'assistant'),
      compareResponses: {
        gpt: { content: 'A', model: 'gpt', provider: 'openai', isStreaming: false },
        gemini: { content: 'B', model: 'gemini', provider: 'gemini', isStreaming: false },
      },
    };
    const voted = castVote(msg, 'gemini');
    expect(voted.compareResponses?.gemini.rating).toBe('better');
    expect(voted.compareResponses?.gpt.rating).toBe('worse');
  });

  it('is a no-op when there are no compare responses', () => {
    const msg = makeMessage('a1', 'assistant');
    expect(castVote(msg, 'gpt')).toEqual(msg);
  });

  it('tolerates an unknown winner id without throwing', () => {
    const msg: ChatMessage = {
      ...makeMessage('a1', 'assistant'),
      compareResponses: {
        gpt: { content: 'A', model: 'gpt', provider: 'openai' },
      },
    };
    expect(() => castVote(msg, 'ghost')).not.toThrow();
  });
});
