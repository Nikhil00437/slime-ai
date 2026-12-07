import { describe, it, expect, vi } from 'vitest';
import type { Conversation, ChatMessage, ProviderType } from '../../types';
import {
  externalizeAttachments,
  inlineAttachments,
  conversationToMarkdown,
  markdownToConversation,
} from './serializer';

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

const dataUrl =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

describe('externalizeAttachments', () => {
  it('replaces data-URL image attachments with relative paths and returns blobs', () => {
    const conv = makeConversation([
      makeMessage({
        attachments: [{ type: 'image', name: 'photo.png', url: dataUrl, mimeType: 'image/png' }],
      }),
    ]);

    const { conv: stripped, blobs } = externalizeAttachments(conv);

    expect(blobs).toHaveLength(1);
    expect(blobs[0].path).toBe('attachments/conv-1/photo.png');
    expect(blobs[0].dataUrl).toBe(dataUrl);
    expect(stripped.messages[0].attachments?.[0].url).toBe('attachments/conv-1/photo.png');
  });

  it('leaves non-data URLs untouched', () => {
    const conv = makeConversation([
      makeMessage({
        attachments: [{ type: 'image', name: 'x.png', url: 'https://example.com/x.png', mimeType: 'image/png' }],
      }),
    ]);
    const { conv: stripped, blobs } = externalizeAttachments(conv);
    expect(blobs).toHaveLength(0);
    expect(stripped.messages[0].attachments?.[0].url).toBe('https://example.com/x.png');
  });

  it('externalizes file attachments too, sanitizing unsafe names', () => {
    const conv = makeConversation([
      makeMessage({
        attachments: [{ type: 'file', name: 'a/b:c?.pdf', url: dataUrl, mimeType: 'application/pdf' }],
      }),
    ]);
    const { conv: stripped, blobs } = externalizeAttachments(conv);
    expect(blobs).toHaveLength(1);
    expect(blobs[0].path).toBe('attachments/conv-1/a_b_c_.pdf');
    expect(stripped.messages[0].attachments?.[0].url).toBe('attachments/conv-1/a_b_c_.pdf');
  });

  it('does not mutate the input conversation', () => {
    const conv = makeConversation([
      makeMessage({ attachments: [{ type: 'image', name: 'photo.png', url: dataUrl, mimeType: 'image/png' }] }),
    ]);
    externalizeAttachments(conv);
    expect(conv.messages[0].attachments?.[0].url).toBe(dataUrl);
  });
});

describe('inlineAttachments', () => {
  it('resolves relative attachment paths back to data URLs', async () => {
    const conv = makeConversation([
      makeMessage({
        attachments: [{ type: 'image', name: 'photo.png', url: 'attachments/conv-1/photo.png', mimeType: 'image/png' }],
      }),
    ]);
    const restored = await inlineAttachments(conv, async (path, mimeType) => {
      expect(path).toBe('attachments/conv-1/photo.png');
      expect(mimeType).toBe('image/png');
      return dataUrl;
    });
    expect(restored.messages[0].attachments?.[0].url).toBe(dataUrl);
  });

  it('keeps the relative path when the blob cannot be read', async () => {
    const conv = makeConversation([
      makeMessage({
        attachments: [{ type: 'image', name: 'photo.png', url: 'attachments/conv-1/photo.png', mimeType: 'image/png' }],
      }),
    ]);
    const restored = await inlineAttachments(conv, async () => null);
    expect(restored.messages[0].attachments?.[0].url).toBe('attachments/conv-1/photo.png');
  });
});

describe('attachment round-trip through markdown', () => {
  it('serialises, parses, and re-inlines an externalized image', async () => {
    const conv = makeConversation([
      makeMessage({
        attachments: [{ type: 'image', name: 'photo.png', url: dataUrl, mimeType: 'image/png' }],
      }),
    ]);
    const { conv: stripped } = externalizeAttachments(conv);
    const md = conversationToMarkdown(stripped);
    expect(md).toContain('![photo.png](attachments/conv-1/photo.png)');

    const parsed = markdownToConversation(md, '2024-11-15-conv-1.md');
    expect(parsed).not.toBeNull();
    expect(parsed!.messages[0].attachments?.[0].url).toBe('attachments/conv-1/photo.png');

    const restored = await inlineAttachments(parsed!, async () => dataUrl);
    expect(restored.messages[0].attachments?.[0].url).toBe(dataUrl);
  });

  it('round-trips a file attachment with its URL through markdown', () => {
    const pdfUrl = 'data:application/pdf;base64,JVBERi0xLjQ=';
    const conv = makeConversation([
      makeMessage({
        attachments: [{ type: 'file', name: 'doc.pdf', url: pdfUrl, mimeType: 'application/pdf' }],
      }),
    ]);
    const md = conversationToMarkdown(conv);
    expect(md).toContain('[File: doc.pdf](');
    const parsed = markdownToConversation(md, 'x.md');
    expect(parsed!.messages[0].attachments).toEqual([
      expect.objectContaining({ type: 'file', name: 'doc.pdf', url: pdfUrl, mimeType: 'application/pdf' }),
    ]);
  });

  it('reconstructs audio attachments as audio type', () => {
    const audioUrl = 'data:audio/webm;base64,aGVsbG8=';
    const conv = makeConversation([
      makeMessage({
        attachments: [{ type: 'audio', name: 'voice.webm', url: audioUrl, mimeType: 'audio/webm' }],
      }),
    ]);
    const parsed = markdownToConversation(conversationToMarkdown(conv), 'x.md');
    expect(parsed!.messages[0].attachments?.[0]).toEqual(
      expect.objectContaining({ type: 'audio', name: 'voice.webm', url: audioUrl }),
    );
  });

  it('parses legacy [File: name] markers without URLs', () => {
    const md = `---
id: "c1"
title: "t"
model: "m"
provider: "ollama"
createdAt: 1
updatedAt: 2
---

## User (1/1/1970, 5:30:00 am)

[File: old-report.pdf]

hello
`;
    const parsed = markdownToConversation(md, 'x.md');
    expect(parsed).not.toBeNull();
    expect(parsed!.messages[0].attachments).toBeUndefined();
    expect(parsed!.messages[0].content).toContain('[File: old-report.pdf]');
  });
});

describe('markdownToConversation thinking blocks and timestamp parsing', () => {
  it('extracts thinking block with non-greedy regex correctly', () => {
    const md = `---
id: "c-thinking"
title: "Thinking Test"
model: "llama3"
provider: "ollama"
createdAt: 1700000000000
updatedAt: 1700000100000
---

## Assistant (11/15/2023, 10:00:00 AM)

[sidebar: thinking]
[thinking: {"content":"step 1 then step 2","duration":1200}]
[processing: {"status":"done"}]

Here is the final answer.
`;
    const parsed = markdownToConversation(md, 'c-thinking.md');
    expect(parsed).not.toBeNull();
    expect(parsed!.messages[0].assistantSidebar).toBeDefined();
    expect(parsed!.messages[0].assistantSidebar?.activeBlock).toBe('thinking');
    expect(parsed!.messages[0].assistantSidebar?.thinking).toEqual({
      content: 'step 1 then step 2',
      duration: 1200,
    });
    expect(parsed!.messages[0].assistantSidebar?.processing).toEqual({
      status: 'done',
    });
    expect(parsed!.messages[0].content).toBe('Here is the final answer.');
  });

  it('safely falls back to frontmatter.createdAt or Date.now() when timestamp is invalid NaN', () => {
    const md = `---
id: "c-bad-date"
title: "Bad Date Test"
model: "llama3"
provider: "ollama"
createdAt: 1700000050000
updatedAt: 1700000100000
---

## User (Invalid Date String)

Hello with invalid date header
`;
    const parsed = markdownToConversation(md, 'c-bad-date.md');
    expect(parsed).not.toBeNull();
    expect(parsed!.messages).toHaveLength(1);
    expect(parsed!.messages[0].timestamp).toBe(1700000050000);
    expect(parsed!.messages[0].content).toBe('Hello with invalid date header');
  });

  it('safely falls back to Date.now() when timestamp is NaN and frontmatter.createdAt is missing', () => {
    const md = `---
id: "c-no-created"
title: "No CreatedAt Test"
model: "llama3"
provider: "ollama"
---

## User (Not a date)

Hello world
`;
    const before = Date.now();
    const parsed = markdownToConversation(md, 'c-no-created.md');
    const after = Date.now();
    expect(parsed).not.toBeNull();
    expect(parsed!.messages).toHaveLength(1);
    expect(parsed!.messages[0].timestamp).toBeGreaterThanOrEqual(before);
    expect(parsed!.messages[0].timestamp).toBeLessThanOrEqual(after);
  });
});

describe('round-trip fidelity', () => {
  it('round-trips sidebarData as an object', () => {
    const conv = makeConversation([makeMessage()]);
    conv.sidebarData = { activeBlock: 'thinking', note: 'keep me' };

    const parsed = markdownToConversation(conversationToMarkdown(conv), 'x.md');

    expect(parsed!.sidebarData).toEqual({ activeBlock: 'thinking', note: 'keep me' });
  });

  it('preserves message ids so forkPointMessageId does not dangle', () => {
    const conv = makeConversation([
      makeMessage({ id: 'm1' }),
      makeMessage({ id: 'm2', role: 'assistant', content: 'answer' }),
    ]);
    conv.parentId = 'parent-1';
    conv.forkPointMessageId = 'm1';
    conv.branchDepth = 1;

    const parsed = markdownToConversation(conversationToMarkdown(conv), 'x.md');

    expect(parsed!.messages.map((m) => m.id)).toEqual(['m1', 'm2']);
    expect(parsed!.forkPointMessageId).toBe('m1');
  });

  it('round-trips titles containing newlines and quotes', () => {
    const conv = makeConversation([makeMessage()]);
    conv.title = 'Line one\nLine two "quoted"';

    const parsed = markdownToConversation(conversationToMarkdown(conv), 'x.md');

    expect(parsed!.title).toBe('Line one\nLine two "quoted"');
  });

  it('round-trips nested tool-call and thinking JSON without residue', () => {
    const toolCalls = [
      { id: 'call-1', type: 'function', function: { name: 'bash', arguments: '{"items":[1,[2,3]]}' } },
    ];
    const thinking = { steps: [{ labels: ['a'] }] };
    const conv = makeConversation([
      makeMessage({
        id: 'a1',
        role: 'assistant',
        content: 'answer',
        toolCalls: toolCalls as never,
        assistantSidebar: { activeBlock: 'thinking', thinking } as never,
      }),
    ]);

    const parsed = markdownToConversation(conversationToMarkdown(conv), 'x.md');

    expect(parsed!.messages[0].toolCalls).toEqual(toolCalls);
    expect(parsed!.messages[0].assistantSidebar?.thinking).toEqual(thinking);
    expect(parsed!.messages[0].content).toBe('answer');
  });
});

describe('attachment path safety', () => {
  it('rejects unsafe conversation ids when building blob paths', () => {
    const conv = makeConversation([
      makeMessage({
        attachments: [{ type: 'image', name: 'photo.png', url: dataUrl, mimeType: 'image/png' }],
      }),
    ]);
    conv.id = '../../escape';

    expect(() => externalizeAttachments(conv)).toThrow();
  });

  it('does not resolve attachment paths that escape attachments/', async () => {
    const conv = makeConversation([
      makeMessage({
        attachments: [
          { type: 'image', name: 'x.png', url: 'attachments/../../chats/secret.png', mimeType: 'image/png' },
        ],
      }),
    ]);
    const read = vi.fn(async () => 'data:image/png;base64,AAAA');

    const out = await inlineAttachments(conv, read);

    expect(read).not.toHaveBeenCalled();
    expect(out.messages[0].attachments?.[0].url).toBe('attachments/../../chats/secret.png');
  });
});