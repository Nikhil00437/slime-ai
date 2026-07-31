import { describe, it, expect } from 'vitest';
import type { Conversation, ChatMessage, ProviderType } from '../../../src/types';
import { conversationToMarkdown, markdownToConversation } from '../serializer';

function makeMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'msg-1',
    role: 'user',
    content: 'Hello world',
    model: '',
    provider: 'ollama' as ProviderType,
    timestamp: 1700000000000,
    ...overrides,
  };
}

function makeConversation(messages: ChatMessage[]): Conversation {
  return {
    id: 'conv-1',
    title: 'Test Chat',
    messages,
    createdAt: 1700000000000,
    updatedAt: 1700000100000,
    modelId: 'llama3:8b',
    provider: 'ollama' as ProviderType,
  };
}

describe('conversationToMarkdown', () => {
  it('serialises frontmatter and a user message', () => {
    const conv = makeConversation([makeMessage()]);
    const md = conversationToMarkdown(conv);
    expect(md).toContain('id: "conv-1"');
    expect(md).toContain('title: "Test Chat"');
    expect(md).toContain('provider: "ollama"');
    expect(md).toContain('## User (');
    expect(md).toContain('Hello world');
  });

  it('serialises an assistant message with its model', () => {
    const conv = makeConversation([
      makeMessage(),
      makeMessage({
        id: 'msg-2',
        role: 'assistant',
        content: 'Hi there',
        model: 'llama3:8b',
      }),
    ]);
    const md = conversationToMarkdown(conv);
    expect(md).toContain('## Assistant: llama3:8b (');
    expect(md).toContain('Hi there');
  });

  it('round-trips a conversation without losing messages', () => {
    const conv = makeConversation([
      makeMessage({ content: 'Q1' }),
      makeMessage({ id: 'a1', role: 'assistant', content: 'A1', model: 'llama3:8b' }),
      makeMessage({ id: 'q2', content: 'Q2' }),
    ]);
    const md = conversationToMarkdown(conv);
    const parsed = markdownToConversation(md, 'conv-1.md');
    expect(parsed).not.toBeNull();
    expect(parsed!.messages).toHaveLength(3);
    expect(parsed!.messages[0].content).toBe('Q1');
    expect(parsed!.messages[1].role).toBe('assistant');
    expect(parsed!.messages[1].model).toBe('llama3:8b');
    expect(parsed!.messages[2].content).toBe('Q2');
  });

  it('preserves tool calls through round-trip', () => {
    const conv = makeConversation([
      makeMessage(),
      makeMessage({
        id: 'a1',
        role: 'assistant',
        content: 'let me check',
        model: 'llama3:8b',
        toolCalls: [
          { id: 'call_1', type: 'function', function: { name: 'search', arguments: '{"q":"cats"}' } },
        ],
      }),
    ]);
    const md = conversationToMarkdown(conv);
    const parsed = markdownToConversation(md, 'conv-1.md');
    expect(parsed!.messages[1].toolCalls).toEqual([
      { id: 'call_1', type: 'function', function: { name: 'search', arguments: '{"q":"cats"}' } },
    ]);
  });

  it('returns null when frontmatter is missing', () => {
    expect(markdownToConversation('no frontmatter here', 'x.md')).toBeNull();
  });
});
