import { describe, it, expect } from 'vitest';
import {
  estimateTokens,
  getModelContextWindow,
  shouldCompactContext,
  compactConversationContext,
  compactOnModelSwitch,
} from './contextCompactor';
import { ChatMessage } from '../types';

describe('contextCompactor', () => {
  it('estimates tokens correctly', () => {
    const text = 'Hello world!';
    expect(estimateTokens(text)).toBe(3);

    const msg: ChatMessage = {
      id: '1',
      role: 'user',
      content: 'Hello, how can Unity CLI change game development?',
      timestamp: Date.now(),
      model: 'gpt-4o',
      provider: 'openai',
    };
    expect(estimateTokens(msg)).toBeGreaterThan(10);
  });

  it('determines model context windows', () => {
    expect(getModelContextWindow('ollama-llama3', 'ollama')).toBe(4096);
    expect(getModelContextWindow('gpt-4o', 'openai')).toBe(128000);
    expect(getModelContextWindow('claude-3-5-sonnet', 'anthropic')).toBe(200000);
  });

  it('triggers shouldCompactContext when token count exceeds threshold', () => {
    const smallWindow = 100;
    const messages: ChatMessage[] = Array.from({ length: 10 }, (_, i) => ({
      id: `msg-${i}`,
      role: i % 2 === 0 ? ('user' as const) : ('assistant' as const),
      content: 'This is a test message to inflate the conversation token count significantly.',
      timestamp: Date.now(),
      model: 'gpt-4o',
      provider: 'openai' as const,
    }));

    expect(shouldCompactContext(messages, smallWindow, 10)).toBe(true);
  });

  it('compacts conversation context preserving system prompt and recent turns', () => {
    const messages: ChatMessage[] = [
      { id: 'sys-1', role: 'system', content: 'System instruction', timestamp: Date.now(), model: 'sys', provider: 'openai' },
      { id: '1', role: 'user', content: 'Turn 1 User', timestamp: Date.now(), model: 'sys', provider: 'openai' },
      { id: '2', role: 'assistant', content: 'Turn 1 Assistant', timestamp: Date.now(), model: 'sys', provider: 'openai' },
      { id: '3', role: 'user', content: 'Turn 2 User', timestamp: Date.now(), model: 'sys', provider: 'openai' },
      { id: '4', role: 'assistant', content: 'Turn 2 Assistant', timestamp: Date.now(), model: 'sys', provider: 'openai' },
      { id: '5', role: 'user', content: 'Turn 3 User', timestamp: Date.now(), model: 'sys', provider: 'openai' },
      { id: '6', role: 'assistant', content: 'Turn 3 Assistant', timestamp: Date.now(), model: 'sys', provider: 'openai' },
      { id: '7', role: 'user', content: 'Turn 4 User', timestamp: Date.now(), model: 'sys', provider: 'openai' },
      { id: '8', role: 'assistant', content: 'Turn 4 Assistant', timestamp: Date.now(), model: 'sys', provider: 'openai' },
    ];

    const result = compactConversationContext(messages, 200, 20, 2);
    expect(result.wasCompacted).toBe(true);
    expect(result.compactedMessages.length).toBeLessThan(messages.length);
    expect(result.compactedMessages[0].role).toBe('system');
    expect(result.compactedMessages[1].content).toContain('[Context Summary');
  });

  it('compacts context on model switch if tokens exceed new window', () => {
    const messages: ChatMessage[] = Array.from({ length: 12 }, (_, i) => ({
      id: `m-${i}`,
      role: i % 2 === 0 ? ('user' as const) : ('assistant' as const),
      content: 'Large conversation token payload content string for model switch testing.',
      timestamp: Date.now(),
      model: 'gpt-4o',
      provider: 'openai' as const,
    }));

    const result = compactOnModelSwitch(messages, 50, 10);
    expect(result.wasCompacted).toBe(true);
  });
});
