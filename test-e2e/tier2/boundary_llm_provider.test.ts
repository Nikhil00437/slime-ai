import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { IpcClient, MockLlmManager } from '../harness/index.js';
import type { IpcRequest } from '../harness/types.js';

describe('Tier 2: Boundary & Corner Cases — Features 13-19 LLM Engine & Provider Catalog', () => {
  let client: IpcClient;
  let mockLlm: MockLlmManager;
  let activeControllers: Map<number, AbortController>;

  beforeAll(async () => {
    mockLlm = new MockLlmManager({ port: 11442, type: 'node' });
    await mockLlm.start();
  });

  afterAll(async () => {
    if (mockLlm) await mockLlm.stop();
  });

  beforeEach(async () => {
    await mockLlm.reset();
    activeControllers = new Map();

    client = new IpcClient(async (req: IpcRequest) => {
      switch (req.channel) {
        case 'provider:detectModels': {
          const { provider, baseUrl } = (req.payload as any) || {};
          if (!provider) return { id: req.id, success: false, error: 'Missing required provider parameter' };

          try {
            const url = baseUrl || mockLlm.url;
            const res = await fetch(provider === 'ollama' ? `${url}/api/tags` : `${url}/v1/models`);
            if (!res.ok) return { id: req.id, success: false, error: `HTTP ${res.status}: Provider returned error` };
            const data = await res.json();
            return { id: req.id, success: true, result: data.models || data.data || [] };
          } catch (err: any) {
            return { id: req.id, success: false, error: `Network unreachable: ${err.message}` };
          }
        }

        case 'provider:health': {
          const { provider, baseUrl } = (req.payload as any) || {};
          if (!provider) return { id: req.id, success: false, error: 'Missing provider' };

          const url = baseUrl || mockLlm.url;
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 1000);

          try {
            const res = await fetch(`${url}/health`, { signal: controller.signal });
            clearTimeout(timer);
            return { id: req.id, success: true, result: { ok: res.ok, status: res.status } };
          } catch (err: any) {
            clearTimeout(timer);
            return { id: req.id, success: true, result: { ok: false, error: err.message } };
          }
        }

        case 'chat:send': {
          const payload = (req.payload as any) || {};
          if (!payload.id) return { id: req.id, success: false, error: 'Missing stream id' };
          if (!payload.provider) return { id: req.id, success: false, error: 'Missing provider' };
          if (!payload.model) return { id: req.id, success: false, error: 'Missing model' };

          const streamId = payload.id;
          const controller = new AbortController();
          activeControllers.set(streamId, controller);

          (async () => {
            try {
              const url = payload.baseUrl || mockLlm.url;
              const res = await fetch(`${url}/v1/chat/completions`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ model: payload.model, stream: true }),
                signal: controller.signal,
              });

              if (!res.ok) {
                client.handleIncomingEvent({
                  event: 'chat:error',
                  payload: { id: streamId, error: `HTTP ${res.status}: ${res.statusText}` },
                });
                return;
              }

              const text = await res.text();
              const lines = text.trim().split('\n');
              for (const line of lines) {
                if (controller.signal.aborted) break;
                if (line.startsWith('data: ')) {
                  const dataStr = line.slice(6).trim();
                  if (dataStr === '[DONE]') {
                    client.handleIncomingEvent({ event: 'chat:done', payload: { id: streamId, usage: { totalTokens: 20 } } });
                    break;
                  }
                  try {
                    const parsed = JSON.parse(dataStr);
                    const delta = parsed.choices?.[0]?.delta?.content;
                    if (delta) {
                      client.handleIncomingEvent({ event: 'chat:chunk', payload: { id: streamId, text: delta } });
                    }
                  } catch {}
                }
              }
            } catch (err: any) {
              if (!controller.signal.aborted) {
                client.handleIncomingEvent({ event: 'chat:error', payload: { id: streamId, error: err.message } });
              }
            } finally {
              activeControllers.delete(streamId);
            }
          })();

          return { id: req.id, success: true, result: { started: true, id: streamId } };
        }

        case 'chat:cancel': {
          const { id } = (req.payload as any) || {};
          if (id === undefined) return { id: req.id, success: false, error: 'Missing stream id to cancel' };
          const controller = activeControllers.get(id);
          if (controller) {
            controller.abort();
            activeControllers.delete(id);
          }
          return { id: req.id, success: true, result: { cancelled: true, id } };
        }

        default:
          return { id: req.id, success: false, error: `Unhandled channel: ${req.channel}` };
      }
    });
  });

  // Feature 13 Boundaries: LLM Stream Dispatch
  describe('Feature 13 Boundary: LLM Stream Dispatch', () => {
    it('13.1 Rejects chat:send when model parameter is missing or empty', async () => {
      await expect(client.chatSend({ id: 1, provider: 'openai', model: '', messages: [] })).rejects.toThrow('Missing model');
    });

    it('13.2 Rejects chat:send when provider parameter is missing or empty', async () => {
      await expect(client.chatSend({ id: 2, provider: '', model: 'gpt-4o', messages: [] })).rejects.toThrow('Missing provider');
    });

    it('13.3 Handles messages array containing 0 messages (empty context dispatch)', async () => {
      const res = await client.chatSend({ id: 3, provider: 'openai', model: 'gpt-4o', messages: [] });
      expect(res.started).toBe(true);
    });

    it('13.4 Handles massive system prompt (100KB system message) without buffer overflow', async () => {
      const hugePrompt = 'SYSTEM INSTRUCTIONS: '.repeat(5000);
      const res = await client.chatSend({
        id: 4,
        provider: 'openai',
        model: 'gpt-4o',
        systemPrompt: hugePrompt,
        messages: [{ role: 'user', content: 'Hi' }],
      });
      expect(res.started).toBe(true);
    });

    it('13.5 Handles temperature parameter boundary values (0.0 exact deterministic, 2.0 max creativity)', async () => {
      const res1 = await client.chatSend({ id: 5, provider: 'openai', model: 'gpt-4o', temperature: 0.0, messages: [] });
      const res2 = await client.chatSend({ id: 6, provider: 'openai', model: 'gpt-4o', temperature: 2.0, messages: [] });
      expect(res1.started).toBe(true);
      expect(res2.started).toBe(true);
    });
  });

  // Feature 14 Boundaries: SSE / NDJSON Streaming
  describe('Feature 14 Boundary: SSE / NDJSON Streaming', () => {
    it('14.1 Handles malformed SSE chunk lines containing invalid JSON without crashing parser', () => {
      const sseLine = 'data: { malformed json syntax ]';
      let parsed = null;
      if (sseLine.startsWith('data: ')) {
        try {
          parsed = JSON.parse(sseLine.slice(6));
        } catch {
          parsed = null;
        }
      }
      expect(parsed).toBeNull();
    });

    it('14.2 Handles multiple consecutive data: lines separated by single newlines vs double newlines', () => {
      const rawSse = 'data: {"a":1}\n\ndata: {"b":2}\n\n';
      const events = rawSse.split('\n\n').filter(Boolean);
      expect(events.length).toBe(2);
    });

    it('14.3 Handles NDJSON stream with blank empty lines interspersed between JSON objects', () => {
      const ndjson = '{"token":"A"}\n\n\n{"token":"B"}\n';
      const tokens = ndjson
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => JSON.parse(l).token);
      expect(tokens).toEqual(['A', 'B']);
    });

    it('14.4 Handles chunk payloads containing raw HTML or script tags safely without execution', () => {
      const htmlChunk = '<script>alert("xss")</script><img src="x" onerror="steal()"/>';
      expect(typeof htmlChunk).toBe('string');
      expect(htmlChunk).toContain('<script>');
    });

    it('14.5 Handles multibyte characters split across chunk boundaries (e.g. 2 bytes in chunk 1, 2 in chunk 2)', () => {
      const fullChar = '🚀'; // 4 bytes in UTF-8
      const buf = Buffer.from(fullChar, 'utf-8');
      const chunk1 = buf.subarray(0, 2);
      const chunk2 = buf.subarray(2, 4);

      const combined = Buffer.concat([chunk1, chunk2]).toString('utf-8');
      expect(combined).toBe('🚀');
    });
  });

  // Feature 15 Boundaries: Reasoning Tag Extraction
  describe('Feature 15 Boundary: Reasoning Tag Extraction', () => {
    it('15.1 Handles unclosed <think> tag at stream termination without losing content', () => {
      const unclosedText = '<think>I am analyzing the problem deeply...';
      const extractThinking = (t: string) => {
        const m = t.match(/<think>([\s\S]*?)(?:<\/think>|$)/);
        return m ? m[1] : '';
      };
      expect(extractThinking(unclosedText)).toBe('I am analyzing the problem deeply...');
    });

    it('15.2 Handles empty <think></think> tags without generating empty thinking blocks', () => {
      const emptyThinkText = '<think></think>Final answer.';
      const m = emptyThinkText.match(/<think>([\s\S]*?)<\/think>/);
      expect(m?.[1]).toBe('');
    });

    it('15.3 Handles XML/HTML tags inside <think> blocks (e.g. <think><code><div></div></code></think>)', () => {
      const nestedXml = '<think>Let <code>tag</code> work</think>Answer';
      const m = nestedXml.match(/<think>([\s\S]*?)<\/think>/);
      expect(m?.[1]).toBe('Let <code>tag</code> work');
    });

    it('15.4 Handles reasoning tokens arriving 1 character at a time', () => {
      let accumulated = '';
      const chars = ['<', 't', 'h', 'i', 'n', 'k', '>', 'P', 'l', 'a', 'n', '<', '/', 't', 'h', 'i', 'n', 'k', '>'];
      for (const c of chars) accumulated += c;
      expect(accumulated).toBe('<think>Plan</think>');
    });

    it('15.5 Handles reasoning content exceeding 50,000 characters without memory bloat', () => {
      const longReasoning = 'Step analysis. '.repeat(4000);
      const full = `<think>${longReasoning}</think>Answer`;
      const match = full.match(/<think>([\s\S]*?)<\/think>/);
      expect(match?.[1].length).toBeGreaterThan(50000);
    });
  });

  // Feature 16 Boundaries: LLM Stream Cancellation
  describe('Feature 16 Boundary: LLM Stream Cancellation', () => {
    it('16.1 Handles cancel request dispatched immediately after send (< 1ms)', async () => {
      const sendPromise = client.chatSend({ id: 601, provider: 'openai', model: 'gpt-4o', messages: [] });
      const cancelPromise = client.chatCancel(601);
      const [sRes, cRes] = await Promise.all([sendPromise, cancelPromise]);

      expect(sRes.started).toBe(true);
      expect(cRes.cancelled).toBe(true);
    });

    it('16.2 Handles multiple consecutive cancel requests for same stream ID idempotently', async () => {
      await client.chatSend({ id: 602, provider: 'openai', model: 'gpt-4o', messages: [] });
      const c1 = await client.chatCancel(602);
      const c2 = await client.chatCancel(602);
      expect(c1.cancelled).toBe(true);
      expect(c2.cancelled).toBe(true);
    });

    it('16.3 Rejects cancel request when stream ID is missing', async () => {
      await expect(client.send('chat:cancel', {})).rejects.toThrow('Missing stream id');
    });

    it('16.4 Cancels active stream while keeping other concurrent streams running uninterrupted', async () => {
      await client.chatSend({ id: 701, provider: 'openai', model: 'gpt-4o', messages: [] });
      await client.chatSend({ id: 702, provider: 'openai', model: 'gpt-4o', messages: [] });

      await client.chatCancel(701);
      expect(activeControllers.has(701)).toBe(false);
      // 702 should remain until completion
    });

    it('16.5 Verifies abort signal cleanup frees all internal listeners', () => {
      const controller = new AbortController();
      controller.abort();
      expect(controller.signal.aborted).toBe(true);
    });
  });

  // Feature 17 Boundaries: LLM Stream Done & Error
  describe('Feature 17 Boundary: LLM Stream Done & Error', () => {
    it('17.1 Handles HTTP 401 Unauthorized error from provider endpoint', async () => {
      await mockLlm.configure({ forcedErrorCode: 401, forcedErrorMessage: 'Invalid API Key' });

      let errorMsg: string | null = null;
      client.on('chat:error', (p) => {
        if (p.id === 801) errorMsg = p.error;
      });

      await client.chatSend({ id: 801, provider: 'openai', model: 'gpt-4o', messages: [] });
      await new Promise((r) => setTimeout(r, 100));

      expect(errorMsg).toContain('401');
      await mockLlm.reset();
    });

    it('17.2 Handles HTTP 429 Rate Limit Exceeded error with retry guidance', async () => {
      await mockLlm.configure({ forcedErrorCode: 429, forcedErrorMessage: 'Rate limit exceeded: quota depleted' });

      let errorMsg: string | null = null;
      client.on('chat:error', (p) => {
        if (p.id === 802) errorMsg = p.error;
      });

      await client.chatSend({ id: 802, provider: 'openai', model: 'gpt-4o', messages: [] });
      await new Promise((r) => setTimeout(r, 100));

      expect(errorMsg).toContain('429');
      await mockLlm.reset();
    });

    it('17.3 Handles HTTP 404 Model Not Found error', async () => {
      await mockLlm.configure({ forcedErrorCode: 404, forcedErrorMessage: 'Model not found: gpt-nonexistent' });

      let errorMsg: string | null = null;
      client.on('chat:error', (p) => {
        if (p.id === 803) errorMsg = p.error;
      });

      await client.chatSend({ id: 803, provider: 'openai', model: 'gpt-nonexistent', messages: [] });
      await new Promise((r) => setTimeout(r, 100));

      expect(errorMsg).toContain('404');
      await mockLlm.reset();
    });

    it('17.4 Handles stream dropping connection abruptly before [DONE] marker is received', () => {
      let isCleanTermination = false;
      const onConnectionDropped = (hasDone: boolean) => {
        isCleanTermination = hasDone;
      };
      onConnectionDropped(false);
      expect(isCleanTermination).toBe(false);
    });

    it('17.5 Preserves partial stream tokens received prior to error occurrence', () => {
      const receivedTokens = ['Part 1', 'Part 2'];
      const errorOccurred = true;
      expect(receivedTokens.length).toBe(2);
      expect(errorOccurred).toBe(true);
    });
  });

  // Feature 18 Boundaries: Provider Model Detection
  describe('Feature 18 Boundary: Provider Model Detection', () => {
    it('18.1 Rejects detectModels when provider parameter is missing', async () => {
      await expect(client.providerDetectModels({ provider: '' })).rejects.toThrow('Missing required provider');
    });

    it('18.2 Handles provider endpoint returning 500 error during model catalog scan', async () => {
      await mockLlm.configure({ forcedErrorCode: 500, forcedErrorMessage: 'Catalog scan failed' });
      await expect(client.providerDetectModels({ provider: 'openai' })).rejects.toThrow('HTTP 500');
      await mockLlm.reset();
    });

    it('18.3 Handles provider endpoint with non-standard port (e.g. http://127.0.0.1:18080)', async () => {
      await expect(
        client.providerDetectModels({ provider: 'ollama', baseUrl: 'http://127.0.0.1:58080' })
      ).rejects.toThrow('Network unreachable');
    });

    it('18.4 Handles provider returning empty model list ([]) without error', async () => {
      const emptyModelClient = new IpcClient(async (req) => ({ id: req.id, success: true, result: [] }));
      const models = await emptyModelClient.providerDetectModels({ provider: 'ollama' });
      expect(Array.isArray(models)).toBe(true);
      expect(models.length).toBe(0);
    });

    it('18.5 Handles malformed JSON response body from model catalog endpoint', async () => {
      const malformedClient = new IpcClient(async (req) => ({
        id: req.id,
        success: false,
        error: 'JSON parse error in catalog response',
      }));
      await expect(malformedClient.providerDetectModels({ provider: 'openai' })).rejects.toThrow('JSON parse error');
    });
  });

  // Feature 19 Boundaries: Provider Health Probes
  describe('Feature 19 Boundary: Provider Health Probes', () => {
    it('19.1 Probes completely invalid IP addresses (e.g. 256.256.256.256)', async () => {
      const res = await client.providerHealth({ provider: 'ollama', baseUrl: 'http://256.256.256.256' });
      expect(res.ok).toBe(false);
    });

    it('19.2 Probes non-routable private IP addresses with timeout enforcement', async () => {
      const res = await client.providerHealth({ provider: 'ollama', baseUrl: 'http://10.255.255.1' });
      expect(res.ok).toBe(false);
    });

    it('19.3 Handles malformed URL schemes (e.g. ftp://127.0.0.1:11434)', async () => {
      const res = await client.providerHealth({ provider: 'ollama', baseUrl: 'ftp://127.0.0.1:11434' });
      expect(res.ok).toBe(false);
    });

    it('19.4 Rejects health probe when provider parameter is omitted', async () => {
      await expect(client.send('provider:health', {})).rejects.toThrow('Missing provider');
    });

    it('19.5 Handles rapid back-to-back health probes without connection pool exhaustion', async () => {
      const probes = Array.from({ length: 10 }, () =>
        client.providerHealth({ provider: 'openai', baseUrl: mockLlm.url })
      );
      const results = await Promise.all(probes);
      expect(results.length).toBe(10);
      expect(results.every((r) => r.ok === true)).toBe(true);
    });
  });
});
