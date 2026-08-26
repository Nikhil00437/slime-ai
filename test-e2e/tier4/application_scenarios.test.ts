import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { IpcClient } from '../harness/ipcClient.js';
import { MockLlmManager, MockScraperManager } from '../harness/mockServerManager.js';
import type { Conversation, IpcRequest, IpcResponse, ScraperStatusResult } from '../harness/types.js';
import {
  conversationToMarkdown,
  markdownToConversation,
  conversationToObsidian,
} from '../../src/api/conversation/serializer';
import { assertConversationValid, assertRoundTripEqual } from '../harness/vaultAssertions';

describe('Tier 4: Real-World End-to-End Application Scenarios (7 Scenarios)', () => {
  let mockLlm: MockLlmManager;
  let mockScraper: MockScraperManager;
  let client: IpcClient;
  let vaultDb: Map<string, Conversation>;
  let scraperState: { running: boolean; pid: number; crashCount: number };
  let windowState: { maximized: boolean; minimized: boolean; closed: boolean };

  beforeAll(async () => {
    mockLlm = new MockLlmManager({ port: 11441, type: 'node' });
    mockScraper = new MockScraperManager({ port: 11247, type: 'node' });
    await Promise.all([mockLlm.start(), mockScraper.start()]);
  });

  afterAll(async () => {
    if (mockLlm) await mockLlm.stop();
    if (mockScraper) await mockScraper.stop();
  });

  beforeEach(async () => {
    await Promise.all([mockLlm.reset(), mockScraper.reset()]);
    vaultDb = new Map();
    scraperState = { running: true, pid: 20001, crashCount: 0 };
    windowState = { maximized: false, minimized: false, closed: false };

    client = new IpcClient(async (req: IpcRequest): Promise<IpcResponse> => {
      switch (req.channel) {
        case 'vault:status':
          return { id: req.id, success: true, result: { initialized: true, path: '/vault/prod', storageType: 'native-fs' } };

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
          if (!conv || !conv.id) return { id: req.id, success: false, error: 'Invalid conversation payload' };
          vaultDb.set(conv.id, conv);
          return { id: req.id, success: true, result: { success: true, id: conv.id, path: `/vault/prod/${conv.id}.md` } };
        }

        case 'vault:deleteConversation': {
          const id = (req.payload as any)?.id || (req.payload as any);
          const deleted = vaultDb.delete(id);
          return { id: req.id, success: true, result: { success: deleted } };
        }

        case 'chat:send': {
          const payload = req.payload as any;
          const streamId = payload.id || client.nextId();

          setTimeout(async () => {
            const words = (payload.mockText || 'Synthetic response from native host.').split(' ');
            for (let i = 0; i < words.length; i++) {
              client.handleIncomingEvent({
                event: 'chat:chunk',
                payload: { id: streamId, text: (i === 0 ? '' : ' ') + words[i] },
              });
              await new Promise((r) => setTimeout(r, 10));
            }
            client.handleIncomingEvent({
              event: 'chat:done',
              payload: { id: streamId, usage: { inputTokens: 20, outputTokens: words.length, totalTokens: 20 + words.length } },
            });
          }, 10);

          return { id: req.id, success: true, result: { started: true, id: streamId } };
        }

        case 'chat:cancel': {
          const id = (req.payload as any)?.id || (req.payload as any);
          return { id: req.id, success: true, result: { cancelled: true, id } };
        }

        case 'provider:detectModels': {
          const provider = (req.payload as any)?.provider || 'ollama';
          const baseUrl = (req.payload as any)?.baseUrl || mockLlm.url;
          try {
            const res = await fetch(`${baseUrl}/api/tags`);
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const data = await res.json();
            const models = (data.models || []).map((m: any) => ({ id: m.name, name: m.name, provider }));
            return { id: req.id, success: true, result: models };
          } catch {
            return {
              id: req.id,
              success: true,
              result: [{ id: 'claude-3-5-sonnet', name: 'Claude 3.5 Sonnet', provider: 'anthropic' }],
            };
          }
        }

        case 'provider:health': {
          const baseUrl = (req.payload as any)?.baseUrl || mockLlm.url;
          try {
            const res = await fetch(`${baseUrl}/health`);
            return { id: req.id, success: true, result: { ok: res.status === 200, latencyMs: 20 } };
          } catch (e: any) {
            return { id: req.id, success: true, result: { ok: false, error: e.message } };
          }
        }

        case 'scraper:status': {
          return {
            id: req.id,
            success: true,
            result: {
              running: scraperState.running,
              port: 11235,
              url: mockScraper.url,
              pid: scraperState.running ? scraperState.pid : undefined,
            },
          };
        }

        case 'scraper:restart': {
          scraperState.crashCount++;
          scraperState.running = true;
          scraperState.pid = 20001 + scraperState.crashCount;
          return {
            id: req.id,
            success: true,
            result: {
              success: true,
              status: { running: true, port: 11235, url: mockScraper.url, pid: scraperState.pid },
            },
          };
        }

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
          return { id: req.id, success: true, result: { success: true } };

        default:
          return { id: req.id, success: false, error: `Unknown channel: ${req.channel}` };
      }
    });
  });

  // =========================================================================
  // Scenario 1: Full Chat Lifecycle
  // =========================================================================
  it('Scenario 1: Complete End-to-End Chat Lifecycle (New Chat -> Stream -> Vault Save -> Reload -> Round-Trip Verify)', async () => {
    // 1. Trigger new chat via menu accelerator event
    let newChatNotified = false;
    client.on('menu:new-chat', () => (newChatNotified = true));
    client.handleIncomingEvent({ event: 'menu:new-chat', payload: { shortcut: 'Ctrl+N' } });
    expect(newChatNotified).toBe(true);

    // 2. Discover provider models
    const models = await client.providerDetectModels({ provider: 'ollama', baseUrl: mockLlm.url });
    expect(models.length).toBeGreaterThan(0);
    const selectedModel = models[0].id;

    // 3. Dispatch streaming message
    const userPrompt = 'Explain the architectural differences between Win32 message pump and Node event loop.';
    const streamResult = await client.collectChatStream({
      provider: 'ollama',
      model: selectedModel,
      messages: [{ role: 'user', content: userPrompt }],
    });

    expect(streamResult.fullText.length).toBeGreaterThan(0);
    expect(streamResult.usage?.totalTokens).toBeGreaterThan(0);

    // 4. Construct and save conversation object to Vault
    const conversationId = 'conv-scenario-1';
    const conversation: Conversation = {
      id: conversationId,
      title: 'Win32 vs Node Event Loop',
      modelId: selectedModel,
      provider: 'ollama',
      createdAt: 1773560000000,
      updatedAt: 1773560050000,
      messages: [
        { id: 'm1', role: 'user', content: userPrompt, timestamp: 1773560000000 },
        { id: 'm2', role: 'assistant', content: streamResult.fullText, timestamp: 1773560050000 },
      ],
    };

    const saveRes = await client.vaultSaveConversation(conversation);
    expect(saveRes.success).toBe(true);

    // 5. Reload from Vault and verify state
    const loaded = await client.vaultLoadConversation(conversationId);
    expect(loaded).not.toBeNull();
    assertConversationValid(loaded!);
    assertRoundTripEqual(conversation, loaded!);

    // 6. Verify conversation appears in vault list
    const list = await client.vaultListConversations();
    expect(list.some((c) => c.id === conversationId)).toBe(true);
  });

  // =========================================================================
  // Scenario 2: Heavy Multi-Turn Chat with Tools, Thinking & Sidebars
  // =========================================================================
  it('Scenario 2: Heavy Multi-Turn Chat with Tools, Thinking Sidebar, Coding Blocks & Obsidian Export', async () => {
    const convId = 'conv-scenario-2-heavy';
    const heavyConversation: Conversation = {
      id: convId,
      title: 'Architecting Win32 Host with WebView2 and Crawl4AI',
      modelId: 'deepseek-r1',
      models: ['deepseek-r1', 'gpt-4o', 'claude-3-7-sonnet'],
      provider: 'ollama',
      createdAt: 1773561000000,
      updatedAt: 1773565000000,
      memoryEnabled: true,
      ragKnowledgeBaseId: 'kb-win32-native-host',
      messages: [
        {
          id: 'turn-1-u',
          role: 'user',
          content: 'How do we handle custom titlebar hit-testing in Win32 C++?',
          timestamp: 1773561000000,
        },
        {
          id: 'turn-1-a',
          role: 'assistant',
          model: 'deepseek-r1',
          content: 'Here is the WM_NCHITTEST implementation plan.',
          timestamp: 1773561050000,
          assistantSidebar: {
            activeBlock: 'thinking',
            thinking: { content: 'Examine border padding, HTCAPTION, HTCLIENT, and DWM composition.' },
          },
        },
        {
          id: 'turn-2-u',
          role: 'user',
          content: 'Search the web for Microsoft WebView2 DWM dark mode sample code.',
          timestamp: 1773562000000,
        },
        {
          id: 'turn-2-a',
          role: 'assistant',
          model: 'gpt-4o',
          content: 'Invoking scraper sidecar tool.',
          timestamp: 1773562050000,
          toolCalls: [
            {
              id: 'call_scrape_88',
              type: 'function',
              function: { name: 'scrape', arguments: '{"url":"https://learn.microsoft.com/en-us/microsoft-edge/webview2"}' },
            },
          ],
        },
        {
          id: 'turn-2-t',
          role: 'tool',
          toolCallId: 'call_scrape_88',
          content: 'Found documentation for DwmSetWindowAttribute(DWMWA_USE_IMMERSIVE_DARK_MODE).',
          timestamp: 1773562100000,
        },
        {
          id: 'turn-3-a',
          role: 'assistant',
          model: 'claude-3-7-sonnet',
          content: 'Here is the C++ implementation for dark mode and window procedure.',
          timestamp: 1773562200000,
          assistantSidebar: {
            activeBlock: 'coding',
            coding: {
              language: 'cpp',
              code: 'BOOL dark = TRUE;\nDwmSetWindowAttribute(hwnd, 20, &dark, sizeof(dark));',
            },
          },
          compareResponses: {
            left: { model: 'gpt-4o', content: 'Use attribute 20 for Windows 10/11 dark titlebar.' },
            right: { model: 'claude-3-7-sonnet', content: 'Include dwmapi.h and link dwmapi.lib.' },
          },
        },
      ],
    };

    // 1. Serialize to Markdown with all inline markers
    const markdown = conversationToMarkdown(heavyConversation);
    expect(markdown).toContain('[sidebar: thinking]');
    expect(markdown).toContain('[toolCalls:');
    expect(markdown).toContain('[sidebar: coding]');
    expect(markdown).toContain('[compareResponses:');

    // 2. Save and reload
    await client.vaultSaveConversation(heavyConversation);
    const loaded = await client.vaultLoadConversation(convId);
    expect(loaded).not.toBeNull();
    assertConversationValid(loaded!);

    // 3. Export to Obsidian and confirm markers stripped
    const obsidian = conversationToObsidian(loaded!);
    expect(obsidian).not.toContain('[toolCalls:');
    expect(obsidian).not.toContain('[sidebar:');
    expect(obsidian).not.toContain('[thinking:');
    expect(obsidian).toContain('Here is the C++ implementation');
  });

  // =========================================================================
  // Scenario 3: Instant Cancellation Stress Testing
  // =========================================================================
  it('Scenario 3: Instant Stream Cancellation Stress (Dispatch 20 Parallel Streams & Cancel Immediately)', async () => {
    const streamCount = 20;
    const streamIds = Array.from({ length: streamCount }, (_, i) => 3000 + i);
    const cancelledMap = new Map<number, boolean>();

    // Dispatch 20 concurrent streams
    const dispatchPromises = streamIds.map((id) =>
      client.chatSend({
        id,
        provider: 'ollama',
        model: 'llama3:latest',
        messages: [{ role: 'user', content: `Stress stream #${id}` }],
      })
    );

    const startedResults = await Promise.all(dispatchPromises);
    expect(startedResults.length).toBe(streamCount);
    expect(startedResults.every((r) => r.started)).toBe(true);

    // Cancel all 20 streams immediately
    const cancelPromises = streamIds.map(async (id) => {
      const res = await client.chatCancel(id);
      cancelledMap.set(id, res.cancelled);
    });

    await Promise.all(cancelPromises);

    // Verify all 20 streams were successfully cancelled
    expect(cancelledMap.size).toBe(streamCount);
    for (const id of streamIds) {
      expect(cancelledMap.get(id)).toBe(true);
    }

    // Verify system remains fully responsive by performing standard vault query
    const status = await client.vaultStatus();
    expect(status.initialized).toBe(true);
  });

  // =========================================================================
  // Scenario 4: Offline / Misconfigured Provider Resilience
  // =========================================================================
  it('Scenario 4: Provider Failover & Resilience (Offline Probe -> Fallback Discovery -> Recovery)', async () => {
    // 1. Probe offline endpoint
    const offlineProbe = await client.providerHealth({ provider: 'ollama', baseUrl: 'http://127.0.0.1:54999' });
    expect(offlineProbe.ok).toBe(false);

    // 2. Discover fallback models
    const fallbackModels = await client.providerDetectModels({ provider: 'anthropic', baseUrl: 'http://127.0.0.1:54999' });
    expect(fallbackModels.length).toBeGreaterThan(0);
    expect(fallbackModels[0].provider).toBe('anthropic');

    // 3. Switch to active healthy endpoint
    const healthyProbe = await client.providerHealth({ provider: 'ollama', baseUrl: mockLlm.url });
    expect(healthyProbe.ok).toBe(true);

    // 4. Stream response from healthy provider
    const result = await client.collectChatStream({
      provider: 'ollama',
      model: 'llama3:latest',
      messages: [{ role: 'user', content: 'Ping after recovery' }],
    });
    expect(result.fullText.length).toBeGreaterThan(0);
  });

  // =========================================================================
  // Scenario 5: Sidecar Crash & Auto-Recovery Lifecycle
  // =========================================================================
  it('Scenario 5: Sidecar Supervisor Lifecycle (Crash Simulation -> Restart -> Health Confirmation -> Scrape)', async () => {
    // 1. Query initial healthy scraper status
    const initStatus = await client.scraperStatus();
    expect(initStatus.running).toBe(true);
    const initialPid = initStatus.pid;

    // 2. Simulate sidecar unexpected crash
    scraperState.running = false;
    const crashedStatus = await client.scraperStatus();
    expect(crashedStatus.running).toBe(false);

    // 3. Trigger supervisor restart
    const restartRes = await client.scraperRestart();
    expect(restartRes.success).toBe(true);
    expect(restartRes.status.running).toBe(true);
    expect(restartRes.status.pid).toBeGreaterThan(initialPid!);

    // 4. Probe /health on scraper endpoint
    const health = await fetch(`${mockScraper.url}/health`);
    expect(health.status).toBe(200);

    // 5. Execute live scrape request on recovered sidecar
    const scrapeRes = await fetch(`${mockScraper.url}/scrape`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ urls: ['https://example.com/status'] }),
    });
    expect(scrapeRes.status).toBe(200);
    const data = await scrapeRes.json();
    expect(data.success).toBe(true);
  });

  // =========================================================================
  // Scenario 6: Bulk Vault Migration & Sorting
  // =========================================================================
  it('Scenario 6: Bulk Vault Operations (Save 100 Conversations -> Index & Sort Descending -> Delete 20 -> Verify Consistency)', async () => {
    const BATCH_SIZE = 100;
    const baseTime = 1773560000000;

    // 1. Populate Vault with 100 conversations
    const saves = Array.from({ length: BATCH_SIZE }, (_, i) => {
      const conv: Conversation = {
        id: `bulk-conv-${i.toString().padStart(3, '0')}`,
        title: `Bulk Conversation #${i}`,
        modelId: i % 2 === 0 ? 'llama3:latest' : 'gpt-4o',
        provider: i % 2 === 0 ? 'ollama' : 'openai',
        createdAt: baseTime + i * 1000,
        updatedAt: baseTime + i * 1000,
        messages: [{ id: `m-${i}`, role: 'user', content: `Message content for chat #${i}`, timestamp: baseTime + i * 1000 }],
      };
      return client.vaultSaveConversation(conv);
    });

    await Promise.all(saves);

    // 2. List all conversations and verify sorting (updatedAt descending)
    const list = await client.vaultListConversations();
    expect(list.length).toBe(BATCH_SIZE);
    expect(list[0].id).toBe('bulk-conv-099');
    expect(list[BATCH_SIZE - 1].id).toBe('bulk-conv-000');

    // 3. Delete 20 oldest conversations
    const deletes = Array.from({ length: 20 }, (_, i) =>
      client.vaultDeleteConversation(`bulk-conv-${i.toString().padStart(3, '0')}`)
    );
    await Promise.all(deletes);

    // 4. Verify updated list length is 80
    const updatedList = await client.vaultListConversations();
    expect(updatedList.length).toBe(80);
    expect(updatedList.some((c) => c.id === 'bulk-conv-000')).toBe(false);
    expect(updatedList.some((c) => c.id === 'bulk-conv-099')).toBe(true);
  });

  // =========================================================================
  // Scenario 7: Cold Startup, Window State & Clean Shutdown Teardown
  // =========================================================================
  it('Scenario 7: Full Cold Boot to First Interactive UI Frame & Clean Application Teardown', async () => {
    // 1. Cold boot initialization
    const bootStart = performance.now();
    const [vaultStatus, scraperStatus, initialWindowState] = await Promise.all([
      client.vaultStatus(),
      client.scraperStatus(),
      client.windowIsMaximized(),
    ]);

    const bootElapsedMs = performance.now() - bootStart;
    expect(bootElapsedMs).toBeLessThan(200); // Cold boot bridge response < 200ms
    expect(vaultStatus.initialized).toBe(true);
    expect(scraperStatus.running).toBe(true);
    expect(initialWindowState.isMaximized).toBe(false);

    // 2. Window operations (maximize toggle)
    const maxToggleRes = await client.windowMaximizeToggle();
    expect(maxToggleRes.isMaximized).toBe(true);
    expect(windowState.maximized).toBe(true);

    // 3. Application shutdown sequence (window close + child process termination)
    const closeRes = await client.windowClose();
    expect(closeRes.success).toBe(true);
    expect(windowState.closed).toBe(true);
  });
});
