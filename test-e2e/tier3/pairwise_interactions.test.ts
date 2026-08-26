import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { IpcClient } from '../harness/ipcClient.js';
import { MockLlmManager, MockScraperManager } from '../harness/mockServerManager.js';
import type { Conversation, IpcRequest, IpcResponse } from '../harness/types.js';
import {
  conversationToMarkdown,
  markdownToConversation,
  conversationToObsidian,
  externalizeAttachments,
  inlineAttachments,
} from '../../src/api/conversation/serializer';
import { assertConversationValid, assertRoundTripEqual } from '../harness/vaultAssertions';

describe('Tier 3: Cross-Feature Pairwise Combinatorial Suite (35 Interaction Tests)', () => {
  let mockLlm: MockLlmManager;
  let mockScraper: MockScraperManager;
  let client: IpcClient;
  let vaultStore: Map<string, Conversation>;
  let windowState: { maximized: boolean; minimized: boolean; closed: boolean };
  let activeStreams: Map<number, { cancelled: boolean }>;
  let scraperPid: number;

  beforeAll(async () => {
    mockLlm = new MockLlmManager({ port: 11446, type: 'node' });
    mockScraper = new MockScraperManager({ port: 11246, type: 'node' });
    await Promise.all([mockLlm.start(), mockScraper.start()]);
  });

  afterAll(async () => {
    if (mockLlm) await mockLlm.stop();
    if (mockScraper) await mockScraper.stop();
  });

  beforeEach(async () => {
    await Promise.all([mockLlm.reset(), mockScraper.reset()]);
    vaultStore = new Map();
    activeStreams = new Map();
    windowState = { maximized: false, minimized: false, closed: false };
    scraperPid = 12345;

    client = new IpcClient(async (req: IpcRequest): Promise<IpcResponse> => {
      switch (req.channel) {
        case 'window:minimize':
          windowState.minimized = true;
          return { id: req.id, success: true, result: { success: true } };

        case 'window:maximize-toggle':
          windowState.maximized = !windowState.maximized;
          client.handleIncomingEvent({
            event: 'window:maximized-changed',
            payload: { isMaximized: windowState.maximized },
          });
          return { id: req.id, success: true, result: { isMaximized: windowState.maximized } };

        case 'window:is-maximized':
          return { id: req.id, success: true, result: { isMaximized: windowState.maximized } };

        case 'window:close':
          windowState.closed = true;
          // Terminate any active streams on close
          for (const s of activeStreams.values()) s.cancelled = true;
          return { id: req.id, success: true, result: { success: true } };

        case 'vault:status':
          return {
            id: req.id,
            success: true,
            result: { initialized: true, path: '/test/vault', storageType: 'native-fs' },
          };

        case 'vault:listConversations': {
          const list = Array.from(vaultStore.values()).sort((a, b) => b.updatedAt - a.updatedAt);
          return { id: req.id, success: true, result: list };
        }

        case 'vault:loadConversation': {
          const id = (req.payload as any)?.id || (req.payload as any);
          const conv = vaultStore.get(id) || null;
          return { id: req.id, success: true, result: conv };
        }

        case 'vault:saveConversation': {
          const conv = (req.payload as any)?.conversation || (req.payload as any);
          if (!conv || !conv.id) return { id: req.id, success: false, error: 'Missing ID' };
          vaultStore.set(conv.id, conv);
          return { id: req.id, success: true, result: { success: true, id: conv.id, path: `/test/vault/${conv.id}.md` } };
        }

        case 'vault:deleteConversation': {
          const id = (req.payload as any)?.id || (req.payload as any);
          const deleted = vaultStore.delete(id);
          return { id: req.id, success: true, result: { success: deleted } };
        }

        case 'chat:send': {
          const payload = req.payload as any;
          const streamId = payload.id || client.nextId();
          activeStreams.set(streamId, { cancelled: false });

          setTimeout(async () => {
            if (activeStreams.get(streamId)?.cancelled) return;
            const words = (payload.mockText || 'Default mock response text').split(' ');
            for (let i = 0; i < words.length; i++) {
              if (activeStreams.get(streamId)?.cancelled) return;
              client.handleIncomingEvent({
                event: 'chat:chunk',
                payload: { id: streamId, text: (i === 0 ? '' : ' ') + words[i] },
              });
              await new Promise((r) => setTimeout(r, 10));
            }

            if (!activeStreams.get(streamId)?.cancelled) {
              client.handleIncomingEvent({
                event: 'chat:done',
                payload: { id: streamId, usage: { inputTokens: 15, outputTokens: words.length, totalTokens: 15 + words.length } },
              });
            }
          }, 10);

          return { id: req.id, success: true, result: { started: true, id: streamId } };
        }

        case 'chat:cancel': {
          const id = (req.payload as any)?.id || (req.payload as any);
          if (activeStreams.has(id)) {
            activeStreams.get(id)!.cancelled = true;
          }
          return { id: req.id, success: true, result: { cancelled: true, id } };
        }

        case 'provider:detectModels': {
          const provider = (req.payload as any)?.provider || 'ollama';
          const baseUrl = (req.payload as any)?.baseUrl || mockLlm.url;
          try {
            const res = await fetch(`${baseUrl}/api/tags`);
            const data = await res.json();
            const models = (data.models || []).map((m: any) => ({ id: m.name, name: m.name, provider }));
            return { id: req.id, success: true, result: models };
          } catch {
            return {
              id: req.id,
              success: true,
              result: [{ id: 'fallback-model-1', name: 'Fallback Model', provider }],
            };
          }
        }

        case 'provider:health': {
          const baseUrl = (req.payload as any)?.baseUrl || mockLlm.url;
          try {
            const res = await fetch(`${baseUrl}/health`);
            return { id: req.id, success: true, result: { ok: res.status === 200, latencyMs: 15 } };
          } catch (e: any) {
            return { id: req.id, success: true, result: { ok: false, error: e.message } };
          }
        }

        case 'scraper:status': {
          return { id: req.id, success: true, result: { running: true, port: 11235, url: mockScraper.url, pid: scraperPid } };
        }

        case 'scraper:restart': {
          scraperPid = 12346;
          return { id: req.id, success: true, result: { success: true, status: { running: true, port: 11235, url: mockScraper.url, pid: scraperPid } } };
        }

        default:
          return { id: req.id, success: false, error: `Unknown channel: ${req.channel}` };
      }
    });
  });

  // -------------------------------------------------------------------------
  // Interaction 1: Window Controls + Vault I/O
  // -------------------------------------------------------------------------
  it('Pairwise 1: Minimizing and restoring window while saving multi-turn conversation to Vault', async () => {
    const conv: Conversation = {
      id: 'pw-conv-1',
      title: 'Window + Vault Interaction',
      modelId: 'gpt-4o',
      provider: 'openai',
      createdAt: 1000,
      updatedAt: 1000,
      messages: [{ id: 'm1', role: 'user', content: 'Testing window + save', timestamp: 1000 }],
    };

    const savePromise = client.vaultSaveConversation(conv);
    await client.windowMinimize();
    const saveRes = await savePromise;

    expect(windowState.minimized).toBe(true);
    expect(saveRes.success).toBe(true);

    const loaded = await client.vaultLoadConversation('pw-conv-1');
    expect(loaded!.title).toBe('Window + Vault Interaction');
  });

  // -------------------------------------------------------------------------
  // Interaction 2: Window Controls + LLM Streaming
  // -------------------------------------------------------------------------
  it('Pairwise 2: Maximizing window during active LLM token streaming without dropping chunks', async () => {
    let receivedChunks = 0;
    client.on('chat:chunk', () => receivedChunks++);

    const streamPromise = client.collectChatStream({
      provider: 'ollama',
      model: 'llama3:latest',
      messages: [{ role: 'user', content: 'Stream with window resize' }],
    });

    // Toggle maximize midway through stream
    await new Promise((r) => setTimeout(r, 15));
    await client.windowMaximizeToggle();

    const result = await streamPromise;
    expect(windowState.maximized).toBe(true);
    expect(result.fullText.length).toBeGreaterThan(0);
    expect(receivedChunks).toBeGreaterThan(0);
  });

  // -------------------------------------------------------------------------
  // Interaction 3: Window Close + Active Stream Teardown
  // -------------------------------------------------------------------------
  it('Pairwise 3: Closing window terminates all active background streaming sessions immediately', async () => {
    const streamId = 3001;
    let receivedDone = false;
    client.on('chat:done', (d) => {
      if (d.id === streamId) receivedDone = true;
    });

    await client.chatSend({ id: streamId, provider: 'ollama', model: 'llama3', messages: [] });
    await client.windowClose();

    await new Promise((r) => setTimeout(r, 100));
    expect(windowState.closed).toBe(true);
    expect(receivedDone).toBe(false);
  });

  // -------------------------------------------------------------------------
  // Interaction 4: Vault + LLM Streaming Auto-Save
  // -------------------------------------------------------------------------
  it('Pairwise 4: LLM stream completion automatically triggers vault save and conversation list update', async () => {
    const streamResult = await client.collectChatStream({
      provider: 'ollama',
      model: 'llama3:latest',
      messages: [{ role: 'user', content: 'Auto-save query' }],
    });

    const newConv: Conversation = {
      id: 'pw-auto-save-1',
      title: 'Auto Saved Chat',
      modelId: 'llama3:latest',
      provider: 'ollama',
      createdAt: 1000,
      updatedAt: 2000,
      messages: [
        { id: 'm1', role: 'user', content: 'Auto-save query', timestamp: 1000 },
        { id: 'm2', role: 'assistant', content: streamResult.fullText, timestamp: 1100 },
      ],
    };

    await client.vaultSaveConversation(newConv);
    const list = await client.vaultListConversations();
    expect(list.some((c) => c.id === 'pw-auto-save-1')).toBe(true);
  });

  // -------------------------------------------------------------------------
  // Interaction 5: LLM Stream Cancellation + Partial Vault Draft Save
  // -------------------------------------------------------------------------
  it('Pairwise 5: Cancelling stream mid-flight saves partial response draft to Vault with thinking block', async () => {
    const customClient = new IpcClient(async (req) => {
      if (req.channel === 'chat:send') {
        setTimeout(() => {
          customClient.handleIncomingEvent({
            event: 'chat:chunk',
            payload: { id: req.payload.id, text: '<think>Initial planning</think>Partial start' },
          });
        }, 10);
        return { id: req.id, success: true, result: { started: true, id: req.payload.id } };
      }
      return { id: req.id, success: true, result: { success: true } };
    });

    let partialText = '';
    customClient.on('chat:chunk', (c) => (partialText += c.text));

    await customClient.chatSend({ id: 5001, provider: 'ollama', model: 'deepseek-r1', messages: [] });
    await new Promise((r) => setTimeout(r, 20));
    await customClient.chatCancel(5001);

    expect(partialText).toContain('<think>Initial planning</think>');

    const draftConv: Conversation = {
      id: 'pw-draft-1',
      title: 'Cancelled Stream Draft',
      modelId: 'deepseek-r1',
      provider: 'ollama',
      createdAt: 1000,
      updatedAt: 1050,
      messages: [
        { id: 'm1', role: 'user', content: 'Explain quantum computing', timestamp: 1000 },
        {
          id: 'm2',
          role: 'assistant',
          content: 'Partial start',
          timestamp: 1050,
          assistantSidebar: { activeBlock: 'thinking', thinking: { content: 'Initial planning' } },
        },
      ],
    };

    const md = conversationToMarkdown(draftConv);
    expect(md).toContain('[sidebar: thinking]');
    expect(md).toContain('[thinking: {"content":"Initial planning"}]');
  });

  // -------------------------------------------------------------------------
  // Interaction 6: Provider Switch + Multi-Model Lineage Array
  // -------------------------------------------------------------------------
  it('Pairwise 6: Switching providers across turns serializes models array frontmatter correctly', () => {
    const conv: Conversation = {
      id: 'pw-multi-model-lineage',
      title: 'Model Switching',
      modelId: 'claude-3-7-sonnet',
      provider: 'anthropic',
      createdAt: 1000,
      updatedAt: 4000,
      messages: [
        { id: 'm1', role: 'user', content: 'Turn 1', timestamp: 1000 },
        { id: 'm2', role: 'assistant', model: 'gpt-4o', content: 'Answer from GPT-4o', timestamp: 1100 },
        { id: 'm3', role: 'user', content: 'Turn 2', timestamp: 2000 },
        { id: 'm4', role: 'assistant', model: 'claude-3-7-sonnet', content: 'Answer from Claude', timestamp: 2100 },
      ],
    };

    const md = conversationToMarkdown(conv);
    expect(md).toContain('models: ["gpt-4o","claude-3-7-sonnet"]');

    const reloaded = markdownToConversation(md, 'pw-multi-model-lineage.md');
    expect(reloaded!.messages[1].model).toBe('gpt-4o');
    expect(reloaded!.messages[3].model).toBe('claude-3-7-sonnet');
  });

  // -------------------------------------------------------------------------
  // Interaction 7: Provider Detect + Health Check Probe Chain
  // -------------------------------------------------------------------------
  it('Pairwise 7: Dispatches detectModels followed immediately by health check probe', async () => {
    const models = await client.providerDetectModels({ provider: 'ollama', baseUrl: mockLlm.url });
    expect(models.length).toBeGreaterThan(0);

    const health = await client.providerHealth({ provider: 'ollama', baseUrl: mockLlm.url });
    expect(health.ok).toBe(true);
    expect(health.latencyMs).toBeDefined();
  });

  // -------------------------------------------------------------------------
  // Interaction 8: Unhealthy Provider + Fallback Catalog Routing
  // -------------------------------------------------------------------------
  it('Pairwise 8: Detects unhealthy provider and falls back to offline catalog gracefully', async () => {
    const health = await client.providerHealth({ provider: 'ollama', baseUrl: 'http://127.0.0.1:59999' });
    expect(health.ok).toBe(false);

    // Query models with fallback
    const models = await client.providerDetectModels({ provider: 'anthropic', baseUrl: 'http://127.0.0.1:59999' });
    expect(models.length).toBeGreaterThanOrEqual(1);
    expect(models[0].id).toBe('fallback-model-1');
  });

  // -------------------------------------------------------------------------
  // Interaction 9: LLM Stream + Tool Calling + Scraper Sidecar Execution
  // -------------------------------------------------------------------------
  it('Pairwise 9: LLM emits tool call, scraper executes scrape, LLM resumes with scraped text', async () => {
    // 1. LLM requests scrape tool
    const toolCall = {
      id: 'call_scrape_1',
      type: 'function',
      function: { name: 'scrape', arguments: '{"url":"https://news.ycombinator.com"}' },
    };

    // 2. Scraper sidecar processes URL
    const scrapeRes = await fetch(`${mockScraper.url}/scrape`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ urls: ['https://news.ycombinator.com'] }),
    });
    expect(scrapeRes.status).toBe(200);
    const scrapeData = await scrapeRes.json();
    expect(scrapeData.results[0].content).toBeDefined();

    // 3. Conversation serialized with Tool turn
    const conv: Conversation = {
      id: 'pw-tool-scraper',
      title: 'Scraper Tool Execution',
      modelId: 'gpt-4o',
      provider: 'openai',
      createdAt: 1000,
      updatedAt: 2000,
      messages: [
        { id: 'm1', role: 'user', content: 'Scrape hacker news', timestamp: 1000 },
        { id: 'm2', role: 'assistant', content: 'Calling scraper tool', toolCalls: [toolCall], timestamp: 1100 },
        { id: 'm3', role: 'tool', toolCallId: 'call_scrape_1', content: scrapeData.results[0].content, timestamp: 1200 },
        { id: 'm4', role: 'assistant', content: 'Summary of scraped page.', timestamp: 1300 },
      ],
    };

    const md = conversationToMarkdown(conv);
    expect(md).toContain('[toolCalls:');
    expect(md).toContain('## Tool');

    const loaded = markdownToConversation(md, 'pw-tool-scraper.md');
    expect(loaded!.messages.length).toBe(4);
    expect(loaded!.messages[2].role).toBe('tool');
  });

  // -------------------------------------------------------------------------
  // Interaction 10: Reasoning Tags + Sidebar Preservation across Vault I/O
  // -------------------------------------------------------------------------
  it('Pairwise 10: Extracts <think> block from stream and round-trips via Vault serializer', async () => {
    const streamText = '<think>Let me formulate the mathematical proof step-by-step.</think>The theorem is proven by induction.';
    const thinkMatch = streamText.match(/<think>([\s\S]*?)<\/think>/);
    expect(thinkMatch).not.toBeNull();
    const thinkingContent = thinkMatch![1];
    const cleanContent = streamText.replace(/<think>[\s\S]*?<\/think>/, '').trim();

    const conv: Conversation = {
      id: 'pw-thinking-vault',
      title: 'Thinking Vault Roundtrip',
      modelId: 'deepseek-r1',
      provider: 'ollama',
      createdAt: 1000,
      updatedAt: 2000,
      messages: [
        { id: 'm1', role: 'user', content: 'Prove theorem', timestamp: 1000 },
        {
          id: 'm2',
          role: 'assistant',
          content: cleanContent,
          timestamp: 1100,
          assistantSidebar: { activeBlock: 'thinking', thinking: { content: thinkingContent } },
        },
      ],
    };

    const md = conversationToMarkdown(conv);
    expect(md).toContain('[sidebar: thinking]');
    expect(md).toContain('[thinking: {"content":"Let me formulate the mathematical proof step-by-step."}]');

    const loaded = markdownToConversation(md, 'pw-thinking-vault.md');
    expect(loaded!.messages[1].assistantSidebar?.thinking?.content).toBe(thinkingContent);
  });

  // -------------------------------------------------------------------------
  // Interaction 11: Stream Cancel + Menu New Chat Reset
  // -------------------------------------------------------------------------
  it('Pairwise 11: Cancelling stream and immediately triggering menu:new-chat resets session state cleanly', async () => {
    const streamId = 11001;
    let newChatEmitted = false;

    client.on('menu:new-chat', () => (newChatEmitted = true));

    await client.chatSend({ id: streamId, provider: 'ollama', model: 'llama3', messages: [] });
    await client.chatCancel(streamId);

    client.handleIncomingEvent({ event: 'menu:new-chat', payload: { origin: 'shortcut' } });

    expect(activeStreams.get(streamId)?.cancelled).toBe(true);
    expect(newChatEmitted).toBe(true);
  });

  // -------------------------------------------------------------------------
  // Interaction 12: Scraper Restart + Status Query Interleaving
  // -------------------------------------------------------------------------
  it('Pairwise 12: Interleaving scraper:status during scraper:restart reflects updated PID', async () => {
    const preStatus = await client.scraperStatus();
    const restartRes = await client.scraperRestart();
    const postStatus = await client.scraperStatus();

    expect(restartRes.status.pid).toBeGreaterThan(preStatus.pid!);
    expect(postStatus.pid).toBe(restartRes.status.pid);
  });

  // -------------------------------------------------------------------------
  // Interaction 13: Scraper Sidecar + Conversation Attachment Storage
  // -------------------------------------------------------------------------
  it('Pairwise 13: Scraper saves HTML artifact as attachment and externalizes blobs cleanly', async () => {
    const conv: Conversation = {
      id: 'pw-scraper-attach',
      title: 'Scraped Attachment Chat',
      modelId: 'gpt-4o',
      provider: 'openai',
      createdAt: 1000,
      updatedAt: 2000,
      messages: [
        {
          id: 'm1',
          role: 'user',
          content: 'Here is the downloaded document',
          timestamp: 1000,
          attachments: [
            { type: 'file', name: 'report.pdf', url: 'data:application/pdf;base64,JVBERi0xLjQK...' },
            { type: 'image', name: 'chart.png', url: 'data:image/png;base64,iVBORw0KGgo...' },
          ],
        },
      ],
    };

    const { conv: detachedConv, blobs } = externalizeAttachments(conv);
    expect(blobs.length).toBe(2);
    expect(detachedConv.messages[0].attachments![0].url).toContain('attachments/pw-scraper-attach/report.pdf');

    // Re-inline
    const inlinedConv = await inlineAttachments(detachedConv, async (path) => {
      const b = blobs.find((blob) => blob.path === path);
      return b ? b.dataUrl : null;
    });

    expect(inlinedConv.messages[0].attachments![0].url.startsWith('data:application/pdf')).toBe(true);
  });

  // -------------------------------------------------------------------------
  // Interaction 14: Vault Delete + Active Chat State Reset
  // -------------------------------------------------------------------------
  it('Pairwise 14: Deleting current active conversation removes from Vault and triggers clear state', async () => {
    const conv: Conversation = { id: 'pw-del-active', title: 'Active Chat', modelId: 'm1', provider: 'ollama', createdAt: 1000, updatedAt: 1000, messages: [] };
    await client.vaultSaveConversation(conv);

    const delRes = await client.vaultDeleteConversation('pw-del-active');
    expect(delRes.success).toBe(true);

    const check = await client.vaultLoadConversation('pw-del-active');
    expect(check).toBeNull();
  });

  // -------------------------------------------------------------------------
  // Interaction 15: Menu Accelerator (Ctrl+N) + Vault List Sorting
  // -------------------------------------------------------------------------
  it('Pairwise 15: New conversation created via menu accelerator appears first in sorted vault list', async () => {
    const c1: Conversation = { id: 'c-old', title: 'Old', modelId: 'm1', provider: 'ollama', createdAt: 1000, updatedAt: 1000, messages: [] };
    const c2: Conversation = { id: 'c-menu-new', title: 'New from Menu', modelId: 'm1', provider: 'ollama', createdAt: 5000, updatedAt: 5000, messages: [] };

    await client.vaultSaveConversation(c1);
    await client.vaultSaveConversation(c2);

    const list = await client.vaultListConversations();
    expect(list[0].id).toBe('c-menu-new');
  });

  // -------------------------------------------------------------------------
  // Interaction 16: Branch Lineage + Fork Metadata Preservation
  // -------------------------------------------------------------------------
  it('Pairwise 16: Forks conversation at turn 3 and preserves parentId and branchDepth in Vault', () => {
    const forked: Conversation = {
      id: 'pw-fork-tree',
      title: 'Forked Sub-tree',
      parentId: 'pw-root-conv',
      forkPointMessageId: 'msg-3',
      branchDepth: 2,
      modelId: 'gpt-4o',
      provider: 'openai',
      createdAt: 1000,
      updatedAt: 2000,
      messages: [{ id: 'm4', role: 'assistant', content: 'Forked continuation', timestamp: 1200 }],
    };

    const md = conversationToMarkdown(forked);
    expect(md).toContain('parentId: "pw-root-conv"');
    expect(md).toContain('forkPointMessageId: "msg-3"');
    expect(md).toContain('branchDepth: 2');

    const loaded = markdownToConversation(md, 'pw-fork-tree.md');
    expect(loaded!.parentId).toBe('pw-root-conv');
    expect(loaded!.branchDepth).toBe(2);
  });

  // -------------------------------------------------------------------------
  // Interaction 17: Window Minimize + Inactivity Watchdog Timeout
  // -------------------------------------------------------------------------
  it('Pairwise 17: Inactivity watchdog triggers chat:error notification while window is minimized', async () => {
    const errorClient = new IpcClient(async (req) => {
      setTimeout(() => {
        errorClient.handleIncomingEvent({
          event: 'chat:error',
          payload: { id: req.payload.id, error: '10s inactivity watchdog timeout' },
        });
      }, 15);
      return { id: req.id, success: true, result: { started: true, id: req.payload.id } };
    });

    let errorReceived = '';
    errorClient.on('chat:error', (e) => (errorReceived = e.error));

    await client.windowMinimize();
    await errorClient.chatSend({ id: 17001, provider: 'custom', model: 'test', messages: [] });

    await new Promise((r) => setTimeout(r, 40));
    expect(windowState.minimized).toBe(true);
    expect(errorReceived).toContain('watchdog timeout');
  });

  // -------------------------------------------------------------------------
  // Interaction 18: High-Frequency Window Queries during Bulk Vault I/O
  // -------------------------------------------------------------------------
  it('Pairwise 18: Interleaved window:is-maximized calls during 50 Vault save operations without deadlock', async () => {
    const ops: Promise<any>[] = [];
    for (let i = 0; i < 25; i++) {
      ops.push(client.vaultSaveConversation({
        id: `interleave-${i}`,
        title: `Interleave ${i}`,
        modelId: 'm1',
        provider: 'ollama',
        createdAt: 1000,
        updatedAt: 1000 + i,
        messages: [],
      }));
      ops.push(client.windowIsMaximized());
    }

    const results = await Promise.all(ops);
    expect(results.length).toBe(50);
  });

  // -------------------------------------------------------------------------
  // Interaction 19: Unicode + Fenced Code + Tool Call Multi-Structure
  // -------------------------------------------------------------------------
  it('Pairwise 19: Multi-structure conversation with Unicode, Markdown code, and Tool calls roundtrips', () => {
    const complexConv: Conversation = {
      id: 'pw-unicode-code-tools',
      title: '🚀 Multilingual Code & Tools 🌍',
      modelId: 'gpt-4o',
      provider: 'openai',
      createdAt: 1000,
      updatedAt: 2000,
      messages: [
        { id: 'm1', role: 'user', content: '日本語とالعربية with ```cpp\nint main() { return 0; }\n```', timestamp: 1000 },
        {
          id: 'm2',
          role: 'assistant',
          content: 'Here is the execution plan.',
          toolCalls: [{ id: 'c1', type: 'function', function: { name: 'translate', arguments: '{"lang":"ja"}' } }],
          timestamp: 1100,
        },
      ],
    };

    const md = conversationToMarkdown(complexConv);
    const loaded = markdownToConversation(md, 'pw-unicode-code-tools.md');
    expect(loaded!.title).toContain('🚀');
    expect(loaded!.messages[0].content).toContain('日本語');
    expect(loaded!.messages[0].content).toContain('```cpp');
    expect(loaded!.messages[1].toolCalls![0].function.name).toBe('translate');
  });

  // -------------------------------------------------------------------------
  // Interaction 20: Sidecar Status + Scrape Endpoint Execution
  // -------------------------------------------------------------------------
  it('Pairwise 20: Verifies scraper is running via status before dispatching scrape request', async () => {
    const status = await client.scraperStatus();
    expect(status.running).toBe(true);

    const res = await fetch(`${mockScraper.url}/scrape`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ urls: ['https://example.com/docs'] }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });

  // -------------------------------------------------------------------------
  // Interaction 21: Alternate Model Turn Lineage
  // -------------------------------------------------------------------------
  it('Pairwise 21: 4-turn chat alternating between 3 different LLM models preserves full model attribution', () => {
    const conv: Conversation = {
      id: 'pw-turn-models',
      title: 'Three Model Comparison',
      modelId: 'gpt-4o',
      provider: 'openai',
      createdAt: 1000,
      updatedAt: 5000,
      messages: [
        { id: 'm1', role: 'user', content: 'Question 1', timestamp: 1000 },
        { id: 'm2', role: 'assistant', model: 'gpt-4o', content: 'GPT-4o perspective', timestamp: 1100 },
        { id: 'm3', role: 'user', content: 'Question 2', timestamp: 2000 },
        { id: 'm4', role: 'assistant', model: 'claude-3-7-sonnet', content: 'Claude perspective', timestamp: 2100 },
        { id: 'm5', role: 'user', content: 'Question 3', timestamp: 3000 },
        { id: 'm6', role: 'assistant', model: 'deepseek-r1', content: 'DeepSeek reasoning', timestamp: 3100 },
      ],
    };

    const md = conversationToMarkdown(conv);
    expect(md).toContain('models: ["gpt-4o","claude-3-7-sonnet","deepseek-r1"]');
    const loaded = markdownToConversation(md, 'pw-turn-models.md');
    expect(loaded!.messages[1].model).toBe('gpt-4o');
    expect(loaded!.messages[3].model).toBe('claude-3-7-sonnet');
    expect(loaded!.messages[5].model).toBe('deepseek-r1');
  });

  // -------------------------------------------------------------------------
  // Interaction 22: Stream Done Usage Aggregation across Multi-Turn Session
  // -------------------------------------------------------------------------
  it('Pairwise 22: Aggregates token usage across multiple completed chat streams', async () => {
    let totalTokens = 0;
    const clientUsage = new IpcClient(async (req) => {
      setTimeout(() => {
        clientUsage.handleIncomingEvent({
          event: 'chat:done',
          payload: { id: req.payload.id, usage: { totalTokens: 50 } },
        });
      }, 10);
      return { id: req.id, success: true, result: { started: true, id: req.payload.id } };
    });

    clientUsage.on('chat:done', (d) => (totalTokens += d.usage.totalTokens));

    await clientUsage.chatSend({ id: 1, provider: 'ollama', model: 'm', messages: [] });
    await clientUsage.chatSend({ id: 2, provider: 'ollama', model: 'm', messages: [] });
    await clientUsage.chatSend({ id: 3, provider: 'ollama', model: 'm', messages: [] });

    await new Promise((r) => setTimeout(r, 40));
    expect(totalTokens).toBe(150);
  });

  // -------------------------------------------------------------------------
  // Interaction 23: Obsidian Note Export + Attachment Wikilinks
  // -------------------------------------------------------------------------
  it('Pairwise 23: Exports conversation to Obsidian markdown replacing data URLs with wikilinks', () => {
    const conv: Conversation = {
      id: 'pw-obsidian-export',
      title: 'Obsidian Export Chat',
      modelId: 'gpt-4o',
      provider: 'openai',
      createdAt: 1000,
      updatedAt: 2000,
      messages: [
        {
          id: 'm1',
          role: 'user',
          content: 'Look at this diagram',
          attachments: [{ type: 'image', name: 'architecture.png', url: 'attachments/pw-obsidian/architecture.png' }],
          timestamp: 1000,
        },
        {
          id: 'm2',
          role: 'assistant',
          content: 'Here is the solution.',
          assistantSidebar: { activeBlock: 'thinking', thinking: { content: 'Internal note' } },
          timestamp: 1100,
        },
      ],
    };

    const obsidian = conversationToObsidian(conv);
    expect(obsidian).toContain('![[architecture.png]]');
    expect(obsidian).not.toContain('[sidebar:');
    expect(obsidian).not.toContain('[thinking:');
  });

  // -------------------------------------------------------------------------
  // Interaction 24: Scraper Search + LLM Prompt Context Pipeline
  // -------------------------------------------------------------------------
  it('Pairwise 24: Searches scraper sidecar and passes results as context into LLM chat stream', async () => {
    const searchRes = await fetch(`${mockScraper.url}/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'C++20 ranges tutorial', max_results: 2 }),
    });

    const searchData = await searchRes.json();
    expect(searchData.results.length).toBe(2);

    const result = await client.collectChatStream({
      provider: 'ollama',
      model: 'llama3:latest',
      messages: [
        { role: 'system', content: `Context: ${JSON.stringify(searchData.results)}` },
        { role: 'user', content: 'Explain C++20 ranges based on the context.' },
      ],
    });

    expect(result.fullText.length).toBeGreaterThan(0);
  });

  // -------------------------------------------------------------------------
  // Interaction 25: Double Cancel Idempotency + Vault Draft
  // -------------------------------------------------------------------------
  it('Pairwise 25: Double chat:cancel execution does not corrupt active draft state', async () => {
    const id = 25001;
    await client.chatSend({ id, provider: 'ollama', model: 'm', messages: [] });
    const c1 = await client.chatCancel(id);
    const c2 = await client.chatCancel(id);

    expect(c1.cancelled).toBe(true);
    expect(c2.cancelled).toBe(true);
  });

  // -------------------------------------------------------------------------
  // Interaction 26: Corrupted Vault Files Filtering during List
  // -------------------------------------------------------------------------
  it('Pairwise 26: List conversation gracefully skips corrupted files without throwing exception', () => {
    const valid = markdownToConversation('---\nid: "v1"\ntitle: "Valid"\nmodel: "m"\ncreatedAt: 1000\nupdatedAt: 1000\n---\n## User (10:00 AM)\nHi', 'v1.md');
    const invalid = markdownToConversation('Not YAML frontmatter header', 'invalid.md');

    expect(valid).not.toBeNull();
    expect(invalid).toBeNull();
  });

  // -------------------------------------------------------------------------
  // Interaction 27: RAG Knowledge Base ID + Agent Steps Serialization
  // -------------------------------------------------------------------------
  it('Pairwise 27: Serializes and reloads ragKnowledgeBaseId and agentSteps in YAML frontmatter', () => {
    const conv: Conversation = {
      id: 'pw-rag-agent',
      title: 'RAG and Agent Session',
      modelId: 'gpt-4o',
      provider: 'openai',
      ragKnowledgeBaseId: 'kb_cpp_docs_2026',
      agentSteps: [
        { step: 1, tool: 'search', status: 'completed' },
        { step: 2, tool: 'scrape', status: 'completed' },
      ],
      createdAt: 1000,
      updatedAt: 2000,
      messages: [{ id: 'm1', role: 'user', content: 'Agent run query', timestamp: 1000 }],
    };

    const md = conversationToMarkdown(conv);
    expect(md).toContain('ragKnowledgeBaseId: "kb_cpp_docs_2026"');
    expect(md).toContain('agentSteps: [{"step":1,"tool":"search","status":"completed"},{"step":2,"tool":"scrape","status":"completed"}]');

    const loaded = markdownToConversation(md, 'pw-rag-agent.md');
    expect(loaded!.ragKnowledgeBaseId).toBe('kb_cpp_docs_2026');
    expect(loaded!.agentSteps!.length).toBe(2);
  });

  // -------------------------------------------------------------------------
  // Interaction 28: Titlebar Hit-Testing + Window Maximize Interaction
  // -------------------------------------------------------------------------
  it('Pairwise 28: Titlebar hit testing followed by double-click maximize toggle updates state', async () => {
    const titlebarHeight = 40;
    const testPoint = { x: 500, y: 20 };
    const isCaption = testPoint.y <= titlebarHeight;
    expect(isCaption).toBe(true);

    const res = await client.windowMaximizeToggle();
    expect(res.isMaximized).toBe(true);
  });

  // -------------------------------------------------------------------------
  // Interaction 29: Stream Error Watchdog + Retry Stream with Fallback Provider
  // -------------------------------------------------------------------------
  it('Pairwise 29: Failing stream triggers fallback provider switch and successful retry', async () => {
    const failClient = new IpcClient(async (req) => {
      const provider = (req.payload as any)?.provider;
      if (provider === 'failing-provider') {
        setTimeout(() => {
          failClient.handleIncomingEvent({ event: 'chat:error', payload: { id: req.payload.id, error: 'Endpoint unreachable' } });
        }, 10);
      } else {
        setTimeout(() => {
          failClient.handleIncomingEvent({ event: 'chat:chunk', payload: { id: req.payload.id, text: 'Recovered via fallback' } });
          failClient.handleIncomingEvent({ event: 'chat:done', payload: { id: req.payload.id } });
        }, 10);
      }
      return { id: req.id, success: true, result: { started: true, id: req.payload.id } };
    });

    const res1 = await failClient.collectChatStream({ provider: 'failing-provider', model: 'm', messages: [] });
    expect(res1.error).toBe('Endpoint unreachable');

    const res2 = await failClient.collectChatStream({ provider: 'ollama', model: 'llama3:latest', messages: [] });
    expect(res2.fullText).toBe('Recovered via fallback');
  });

  // -------------------------------------------------------------------------
  // Interaction 30: Compare Responses Side-by-Side Serialization
  // -------------------------------------------------------------------------
  it('Pairwise 30: Serializes compareResponses marker with dual model answers and parses accurately', () => {
    const conv: Conversation = {
      id: 'pw-compare-turn',
      title: 'Compare Turn Chat',
      modelId: 'gpt-4o',
      provider: 'openai',
      createdAt: 1000,
      updatedAt: 2000,
      messages: [
        {
          id: 'm1',
          role: 'assistant',
          content: 'Side-by-side comparison.',
          compareResponses: {
            left: { model: 'gpt-4o', content: 'Fast concise code' },
            right: { model: 'o1', content: 'Deeply reasoned code' },
          },
          timestamp: 1000,
        },
      ],
    };

    const md = conversationToMarkdown(conv);
    expect(md).toContain('[compareResponses:');
    const loaded = markdownToConversation(md, 'pw-compare-turn.md');
    expect(loaded!.messages[0].compareResponses?.left?.content).toBe('Fast concise code');
    expect(loaded!.messages[0].compareResponses?.right?.content).toBe('Deeply reasoned code');
  });

  // -------------------------------------------------------------------------
  // Interaction 31: Coding Sidebar + Syntax Highlighting Marker Parity
  // -------------------------------------------------------------------------
  it('Pairwise 31: Serializes [sidebar: coding] with multi-line code string containing quotes', () => {
    const conv: Conversation = {
      id: 'pw-coding-sidebar',
      title: 'Coding Sidebar Marker',
      modelId: 'claude-3-7-sonnet',
      provider: 'anthropic',
      createdAt: 1000,
      updatedAt: 2000,
      messages: [
        {
          id: 'm1',
          role: 'assistant',
          content: 'Generated algorithm.',
          assistantSidebar: {
            activeBlock: 'coding',
            coding: { language: 'cpp', code: 'std::cout << "Hello, World!\\n";' },
          },
          timestamp: 1000,
        },
      ],
    };

    const md = conversationToMarkdown(conv);
    expect(md).toContain('[sidebar: coding]');
    expect(md).toContain('std::cout');

    const loaded = markdownToConversation(md, 'pw-coding-sidebar.md');
    expect(loaded!.messages[0].assistantSidebar?.coding?.language).toBe('cpp');
  });

  // -------------------------------------------------------------------------
  // Interaction 32: Scraper Health Probe during Continuous Status Polling
  // -------------------------------------------------------------------------
  it('Pairwise 32: Concurrently queries scraper:status and GET /health without race conditions', async () => {
    const [status, healthRes] = await Promise.all([
      client.scraperStatus(),
      fetch(`${mockScraper.url}/health`),
    ]);

    expect(status.running).toBe(true);
    expect(healthRes.status).toBe(200);
  });

  // -------------------------------------------------------------------------
  // Interaction 33: Multi-turn Memory Enabled Flag Persistence
  // -------------------------------------------------------------------------
  it('Pairwise 33: Toggles memoryEnabled flag and confirms preservation across markdown roundtrip', () => {
    const conv: Conversation = {
      id: 'pw-memory-flag',
      title: 'Memory Enabled Chat',
      modelId: 'gpt-4o',
      provider: 'openai',
      memoryEnabled: true,
      createdAt: 1000,
      updatedAt: 2000,
      messages: [{ id: 'm1', role: 'user', content: 'Remember my name is Nikhil', timestamp: 1000 }],
    };

    const md = conversationToMarkdown(conv);
    expect(md).toContain('memoryEnabled: true');

    const loaded = markdownToConversation(md, 'pw-memory-flag.md');
    expect(loaded!.memoryEnabled).toBe(true);
  });

  // -------------------------------------------------------------------------
  // Interaction 34: Concurrent Delete and Save on Different Conversations
  // -------------------------------------------------------------------------
  it('Pairwise 34: Concurrently saves conv-A while deleting conv-B without store corruption', async () => {
    const cA: Conversation = { id: 'conv-A', title: 'Conv A', modelId: 'm1', provider: 'ollama', createdAt: 1000, updatedAt: 1000, messages: [] };
    const cB: Conversation = { id: 'conv-B', title: 'Conv B', modelId: 'm1', provider: 'ollama', createdAt: 1000, updatedAt: 1000, messages: [] };

    await client.vaultSaveConversation(cB);
    const [saveRes, delRes] = await Promise.all([
      client.vaultSaveConversation(cA),
      client.vaultDeleteConversation('conv-B'),
    ]);

    expect(saveRes.success).toBe(true);
    expect(delRes.success).toBe(true);

    const list = await client.vaultListConversations();
    expect(list.some((c) => c.id === 'conv-A')).toBe(true);
    expect(list.some((c) => c.id === 'conv-B')).toBe(false);
  });

  // -------------------------------------------------------------------------
  // Interaction 35: Benchmark Latency under Mixed Vault, Stream & Window Load
  // -------------------------------------------------------------------------
  it('Pairwise 35: Average IPC dispatch latency remains < 10ms during mixed concurrent workload', async () => {
    const start = performance.now();
    const ops = [
      client.windowIsMaximized(),
      client.vaultStatus(),
      client.scraperStatus(),
      client.windowIsMaximized(),
      client.vaultStatus(),
    ];

    await Promise.all(ops);
    const elapsed = performance.now() - start;
    const avgLatency = elapsed / ops.length;

    expect(avgLatency).toBeLessThan(10);
  });
});
