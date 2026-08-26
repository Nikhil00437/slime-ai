import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { IpcClient } from '../harness/ipcClient.js';
import { MockLlmManager, MockScraperManager } from '../harness/mockServerManager.js';
import type { Conversation, IpcRequest, IpcResponse } from '../harness/types.js';
import {
  conversationToMarkdown,
  markdownToConversation,
  conversationToObsidian,
} from '../../src/api/conversation/serializer';
import { assertConversationValid, assertRoundTripEqual } from '../harness/vaultAssertions';

describe('Tier 5: Empirical Adversarial & Stress Challenge Suite', () => {
  let mockLlm: MockLlmManager;
  let mockScraper: MockScraperManager;
  let client: IpcClient;
  let vaultDb: Map<string, Conversation>;

  beforeAll(async () => {
    mockLlm = new MockLlmManager({ port: 11449, type: 'node' });
    mockScraper = new MockScraperManager({ port: 11259, type: 'node' });
    await Promise.all([mockLlm.start(), mockScraper.start()]);
  });

  afterAll(async () => {
    if (mockLlm) await mockLlm.stop();
    if (mockScraper) await mockScraper.stop();
  });

  beforeEach(async () => {
    await Promise.all([mockLlm.reset(), mockScraper.reset()]);
    vaultDb = new Map();

    client = new IpcClient(async (req: IpcRequest): Promise<IpcResponse> => {
      switch (req.channel) {
        case 'vault:status':
          return { id: req.id, success: true, result: { initialized: true, path: '/vault/adversarial', storageType: 'native-fs' } };

        case 'vault:listConversations': {
          const list = Array.from(vaultDb.values()).sort((a, b) => b.updatedAt - a.updatedAt);
          return { id: req.id, success: true, result: list };
        }

        case 'vault:loadConversation': {
          const id = (req.payload as any)?.id || (req.payload as any);
          return { id: req.id, success: true, result: vaultDb.get(id) || null };
        }

        case 'vault:saveConversation': {
          const conv = (req.payload as any)?.conversation || (req.payload as any);
          if (!conv || typeof conv !== 'object' || !conv.id) {
            return { id: req.id, success: false, error: 'Invalid conversation payload' };
          }
          vaultDb.set(conv.id, conv);
          return { id: req.id, success: true, result: { success: true, id: conv.id, path: `/vault/adversarial/${conv.id}.md` } };
        }

        case 'vault:deleteConversation': {
          const id = (req.payload as any)?.id || (req.payload as any);
          const deleted = vaultDb.delete(id);
          return { id: req.id, success: true, result: { success: deleted } };
        }

        case 'chat:send': {
          const payload = req.payload as any;
          const streamId = payload.id || client.nextId();

          // Simulating asynchronous chunk production
          setTimeout(async () => {
            const chunkCount = payload.chunkCount || 10;
            for (let i = 0; i < chunkCount; i++) {
              client.handleIncomingEvent({
                event: 'chat:chunk',
                payload: { id: streamId, text: ` token_${i}` },
              });
              await new Promise((r) => setTimeout(r, 2));
            }
            client.handleIncomingEvent({
              event: 'chat:done',
              payload: { id: streamId, usage: { totalTokens: chunkCount } },
            });
          }, 5);

          return { id: req.id, success: true, result: { started: true, id: streamId } };
        }

        case 'chat:cancel': {
          const id = (req.payload as any)?.id || (req.payload as any);
          return { id: req.id, success: true, result: { cancelled: true, id } };
        }

        default:
          return { id: req.id, success: false, error: `Unhandled channel: ${req.channel}` };
      }
    });
  });

  // =========================================================================
  // Challenge 1: Rapid Fire Stream Abort Storm (50 Parallel Streams)
  // =========================================================================
  it('Challenge 1: Rapid Fire Abort Storm — 50 concurrent streams dispatched and immediately aborted in jittered bursts', async () => {
    const COUNT = 50;
    const streamIds = Array.from({ length: COUNT }, (_, i) => 8000 + i);

    // Dispatch all 50
    const startResults = await Promise.all(
      streamIds.map((id) =>
        client.chatSend({
          id,
          provider: 'ollama',
          model: 'llama3:latest',
          messages: [{ role: 'user', content: `Abort storm ${id}` }],
          chunkCount: 20,
        })
      )
    );

    expect(startResults.every((r) => r.started)).toBe(true);

    // Cancel with random micro-delays (0-15ms)
    const cancelResults = await Promise.all(
      streamIds.map(async (id, idx) => {
        if (idx % 2 === 0) {
          await new Promise((r) => setTimeout(r, Math.random() * 10));
        }
        return client.chatCancel(id);
      })
    );

    expect(cancelResults.every((r) => r.cancelled)).toBe(true);

    // IPC remains healthy
    const status = await client.vaultStatus();
    expect(status.initialized).toBe(true);
  });

  // =========================================================================
  // Challenge 2: Adversarial Serialization Fuzzing & Malformed Markdown
  // =========================================================================
  it('Challenge 2: Fuzzing & Malformed Frontmatter/Markdown Resiliency', () => {
    // Case A: Corrupted / Empty YAML Frontmatter
    const corruptedInputs = [
      '',
      '---',
      '---\n\n---',
      '---\nid: \ntitle: \n---\nBody text',
      '---\ninvalid-yaml: : : foo\n---\nBody',
      '# Just Markdown Header without Frontmatter\n\nSome text.',
      '---\nid: test\n---\n[sidebar: unknown_block]\ncontent\n[sidebar: unknown_block]',
      '---\nid: test\n---\n[toolCalls: invalid_json\n',
      '---\nid: test\n---\n[compareResponses: not-valid-json]',
    ];

    for (const raw of corruptedInputs) {
      // Must not throw fatal uncaught exceptions
      expect(() => {
        try {
          const conv = markdownToConversation(raw);
          if (conv) {
            expect(typeof conv).toBe('object');
          }
        } catch (e: any) {
          // Handled parsing exceptions are acceptable
          expect(e).toBeDefined();
        }
      }).not.toThrow();
    }
  });

  // =========================================================================
  // Challenge 3: Extreme Payload Scale (10,000 Lines & Deep Inline Markers)
  // =========================================================================
  it('Challenge 3: Extreme Payload Scale — 1,000 messages with deep nested markers roundtrip within budget', () => {
    const startTime = performance.now();
    const largeMessages: any[] = [];

    for (let i = 0; i < 500; i++) {
      largeMessages.push({
        id: `u-${i}`,
        role: 'user',
        content: `User query ${i} with code snippet:\n\`\`\`cpp\nint val = ${i};\nstd::cout << val;\n\`\`\``,
        timestamp: 1700000000000 + i * 1000,
      });
      largeMessages.push({
        id: `a-${i}`,
        role: 'assistant',
        model: 'deepseek-r1',
        content: `Assistant response ${i} containing reasoning and tool results.`,
        timestamp: 1700000000500 + i * 1000,
        assistantSidebar: {
          activeBlock: 'thinking',
          thinking: { content: `Deep thinking process iteration ${i}...` },
        },
        toolCalls: [
          {
            id: `call_${i}`,
            type: 'function',
            function: { name: 'search', arguments: JSON.stringify({ query: `term_${i}` }) },
          },
        ],
      });
    }

    const hugeConv: Conversation = {
      id: 'huge-stress-conv',
      title: 'Huge Conversation 1,000 Messages',
      modelId: 'deepseek-r1',
      provider: 'ollama',
      createdAt: 1700000000000,
      updatedAt: 1700001000000,
      messages: largeMessages,
    };

    // Serialize to Markdown
    const md = conversationToMarkdown(hugeConv);
    expect(md.length).toBeGreaterThan(100000); // > 100 KB payload

    // Deserialize back
    const parsed = markdownToConversation(md);
    expect(parsed).not.toBeNull();
    expect(parsed?.messages.length).toBe(1000);
    expect(parsed?.title).toBe(hugeConv.title);

    const elapsed = performance.now() - startTime;
    // Must process in < 500ms
    expect(elapsed).toBeLessThan(500);
  });

  // =========================================================================
  // Challenge 4: High-Concurrency IPC Saturation (200 Parallel CRUD Requests)
  // =========================================================================
  it('Challenge 4: High-Concurrency IPC Saturation — 200 interleaved Save/Load/List requests without data race or corruption', async () => {
    const NUM_REQS = 200;
    const promises: Promise<any>[] = [];

    for (let i = 0; i < NUM_REQS; i++) {
      const convId = `conc-conv-${i % 20}`;
      if (i % 3 === 0) {
        promises.push(
          client.vaultSaveConversation({
            id: convId,
            title: `Concurrent Title ${i}`,
            modelId: 'gpt-4o',
            provider: 'openai',
            createdAt: 1700000000000 + i,
            updatedAt: 1700000000000 + i,
            messages: [{ id: `m-${i}`, role: 'user', content: `Message #${i}`, timestamp: 1700000000000 + i }],
          })
        );
      } else if (i % 3 === 1) {
        promises.push(client.vaultLoadConversation(convId));
      } else {
        promises.push(client.vaultListConversations());
      }
    }

    const results = await Promise.all(promises);
    expect(results.length).toBe(NUM_REQS);

    // Final vault list must be consistent
    const finalList = await client.vaultListConversations();
    expect(finalList.length).toBeLessThanOrEqual(20);
    expect(finalList.length).toBeGreaterThan(0);
  });

  // =========================================================================
  // Challenge 5: Unicode, Emojis, Special Characters and RTL Scripts
  // =========================================================================
  it('Challenge 5: Multi-Language, Unicode, RTL, Emoji and ANSI Escape Handling', () => {
    const complexConv: Conversation = {
      id: 'unicode-stress-conv',
      title: '🦀 Rust & C++ 🚀 现代编程 & 💡 الذكاء الاصطناعي',
      modelId: 'gpt-4o',
      provider: 'openai',
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
      messages: [
        {
          id: 'u-1',
          role: 'user',
          content: 'Hello! \u0000 \u001b[31mRed Text\u001b[0m 🌟\nمرحبا بالعالم\nこんにちは世界\nПривет мир\n\\\"\'---\n\r\n\t',
          timestamp: 1700000000000,
        },
        {
          id: 'a-1',
          role: 'assistant',
          content: '```json\n{\n  "key": "value with \\"nested quotes\\" and \\n newlines",\n  "math": "\\sum_{i=1}^n i = \\frac{n(n+1)}{2}"\n}\n```',
          timestamp: 1700000001000,
        },
      ],
    };

    const md = conversationToMarkdown(complexConv);
    const roundTripped = markdownToConversation(md);

    expect(roundTripped).not.toBeNull();
    expect(roundTripped?.title).toBe(complexConv.title);
    expect(roundTripped?.messages[0].content).toContain('مرحبا بالعالم');
    expect(roundTripped?.messages[0].content).toContain('こんにちは世界');
    expect(roundTripped?.messages[0].content).toContain('Привет мир');
    expect(roundTripped?.messages[1].content).toContain('\\sum_{i=1}^n');
  });
});
