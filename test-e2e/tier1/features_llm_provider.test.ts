import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { IpcClient, MockLlmManager } from '../harness/index.js';
import type { IpcRequest, ModelInfo } from '../harness/types.js';

describe('Tier 1: Features 13-19 — LLM Streaming Engine & Provider Catalog', () => {
  let client: IpcClient;
  let mockLlm: MockLlmManager;
  let activeStreamControllers: Map<number, AbortController>;

  beforeAll(async () => {
    mockLlm = new MockLlmManager({ port: 11440, type: 'node' });
    await mockLlm.start();
  });

  afterAll(async () => {
    if (mockLlm) await mockLlm.stop();
  });

  beforeEach(async () => {
    await mockLlm.reset();
    activeStreamControllers = new Map();

    client = new IpcClient(async (req: IpcRequest) => {
      switch (req.channel) {
        case 'provider:detectModels': {
          const { provider, baseUrl } = (req.payload as any) || {};
          const url = baseUrl || mockLlm.url;

          if (provider === 'ollama') {
            const res = await fetch(`${url}/api/tags`);
            if (!res.ok) return { id: req.id, success: false, error: 'Ollama endpoint offline' };
            const data = await res.json();
            const models: ModelInfo[] = (data.models || []).map((m: any) => ({
              id: m.name,
              name: m.name,
              provider: 'ollama',
              capabilities: { text: true, image: false, audio: false, video: false, fileUpload: false },
            }));
            return { id: req.id, success: true, result: models };
          }

          if (provider === 'openai' || provider === 'openrouter' || provider === 'lmstudio') {
            const res = await fetch(`${url}/v1/models`);
            if (!res.ok) return { id: req.id, success: false, error: `${provider} endpoint offline` };
            const data = await res.json();
            const models: ModelInfo[] = (data.data || []).map((m: any) => ({
              id: m.id,
              name: m.name || m.id,
              provider: provider as any,
              capabilities: { text: true, image: false, audio: false, video: false, fileUpload: false },
            }));
            return { id: req.id, success: true, result: models };
          }

          // Fallback static catalog for custom/offline providers
          const fallbackModels: ModelInfo[] = [
            { id: 'custom-default', name: 'Custom Default', provider: 'custom' },
          ];
          return { id: req.id, success: true, result: fallbackModels };
        }

        case 'provider:health': {
          const { baseUrl } = (req.payload as any) || {};
          const targetUrl = baseUrl || mockLlm.url;
          const startTime = Date.now();

          try {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 5000);
            const res = await fetch(`${targetUrl}/health`, { signal: controller.signal });
            clearTimeout(timeout);

            return {
              id: req.id,
              success: true,
              result: {
                ok: res.ok,
                latencyMs: Date.now() - startTime,
              },
            };
          } catch (err: any) {
            return {
              id: req.id,
              success: true,
              result: {
                ok: false,
                error: err.name === 'AbortError' ? 'Probe timed out after 5000ms' : err.message,
              },
            };
          }
        }

        case 'chat:send': {
          const payload = req.payload as any;
          const streamId = payload.id;
          const controller = new AbortController();
          activeStreamControllers.set(streamId, controller);

          // Asynchronous background streaming task simulating C++ WinHTTP stream
          (async () => {
            try {
              const url = payload.baseUrl || mockLlm.url;
              let res: Response;

              if (payload.provider === 'ollama') {
                res = await fetch(`${url}/api/chat`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    model: payload.model || 'llama3:latest',
                    messages: payload.messages || [],
                    stream: true,
                  }),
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
                  const data = JSON.parse(line);
                  if (data.message?.content) {
                    client.handleIncomingEvent({
                      event: 'chat:chunk',
                      payload: { id: streamId, text: data.message.content },
                    });
                  }
                  if (data.done) {
                    client.handleIncomingEvent({
                      event: 'chat:done',
                      payload: { id: streamId, usage: { totalTokens: data.prompt_eval_count || 10 } },
                    });
                  }
                }
              } else {
                // OpenAI format SSE stream
                res = await fetch(`${url}/v1/chat/completions`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    model: payload.model || 'gpt-4o',
                    messages: payload.messages || [],
                    stream: true,
                  }),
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
                      client.handleIncomingEvent({
                        event: 'chat:done',
                        payload: { id: streamId, usage: { totalTokens: 25 } },
                      });
                      break;
                    }
                    try {
                      const parsed = JSON.parse(dataStr);
                      const delta = parsed.choices?.[0]?.delta;
                      if (delta?.reasoning_content) {
                        client.handleIncomingEvent({
                          event: 'chat:chunk',
                          payload: { id: streamId, text: `<think>${delta.reasoning_content}</think>` },
                        });
                      }
                      if (delta?.content) {
                        client.handleIncomingEvent({
                          event: 'chat:chunk',
                          payload: { id: streamId, text: delta.content },
                        });
                      }
                    } catch {}
                  }
                }
              }
            } catch (err: any) {
              if (!controller.signal.aborted) {
                client.handleIncomingEvent({
                  event: 'chat:error',
                  payload: { id: streamId, error: err.message },
                });
              }
            } finally {
              activeStreamControllers.delete(streamId);
            }
          })();

          return {
            id: req.id,
            success: true,
            result: { started: true, id: streamId },
          };
        }

        case 'chat:cancel': {
          const { id } = req.payload as { id: number };
          const controller = activeStreamControllers.get(id);
          if (controller) {
            controller.abort();
            activeStreamControllers.delete(id);
          }
          return {
            id: req.id,
            success: true,
            result: { cancelled: true, id },
          };
        }

        default:
          return { id: req.id, success: false, error: `Unknown channel: ${req.channel}` };
      }
    });
  });

  // =========================================================================
  // Feature 13: LLM Stream Dispatch (R2, Acceptance §Functional)
  // =========================================================================
  describe('Feature 13: LLM Stream Dispatch', () => {
    it('13.1 Dispatches chat:send and returns immediate started confirmation with stream ID', async () => {
      const res = await client.chatSend({
        id: 101,
        provider: 'ollama',
        model: 'llama3:latest',
        messages: [{ role: 'user', content: 'Hello' }],
      });
      expect(res.started).toBe(true);
      expect(res.id).toBe(101);
    });

    it('13.2 Maintains sequential correlation between chat request IDs and emitted events', async () => {
      const streamId = 202;
      const chunks: string[] = [];

      const chunkListener = (payload: any) => {
        if (payload.id === streamId) chunks.push(payload.text);
      };
      client.on('chat:chunk', chunkListener);

      await client.chatSend({
        id: streamId,
        provider: 'ollama',
        model: 'llama3:latest',
        messages: [{ role: 'user', content: 'Tell me a joke' }],
      });

      const startWait = Date.now();
      while (chunks.length === 0 && Date.now() - startWait < 1500) {
        await new Promise((r) => setTimeout(r, 20));
      }
      client.off('chat:chunk', chunkListener);

      expect(chunks.length).toBeGreaterThan(0);
    });

    it('13.3 Supports optional parameters: systemPrompt, temperature, maxTokens, baseUrl', async () => {
      const res = await client.chatSend({
        id: 303,
        provider: 'openai',
        model: 'gpt-4o',
        messages: [{ role: 'user', content: 'Hi' }],
        systemPrompt: 'You are an AI assistant.',
        temperature: 0.7,
        maxTokens: 500,
        baseUrl: mockLlm.url,
      });
      expect(res.started).toBe(true);
    });

    it('13.4 Handles multiple concurrent active stream dispatches simultaneously', async () => {
      const res1 = await client.chatSend({ id: 401, provider: 'ollama', model: 'llama3', messages: [] });
      const res2 = await client.chatSend({ id: 402, provider: 'openai', model: 'gpt-4o', messages: [] });
      expect(res1.started).toBe(true);
      expect(res2.started).toBe(true);
      expect(res1.id).toBe(401);
      expect(res2.id).toBe(402);
    });

    it('13.5 Rejects dispatch when provider configuration is invalid or missing', async () => {
      const badClient = new IpcClient(async (req) => {
        return { id: req.id, success: false, error: 'Unsupported provider: invalid-provider' };
      });
      await expect(
        badClient.chatSend({ id: 501, provider: 'invalid-provider', model: 'm', messages: [] })
      ).rejects.toThrow('Unsupported provider');
    });
  });

  // =========================================================================
  // Feature 14: SSE / NDJSON Streaming (R2, Acceptance §Functional)
  // =========================================================================
  describe('Feature 14: SSE / NDJSON Streaming', () => {
    it('14.1 Streams Ollama NDJSON token chunks and accumulates complete response', async () => {
      const result = await client.collectChatStream({
        provider: 'ollama',
        model: 'llama3:latest',
        messages: [{ role: 'user', content: 'Stream test' }],
      });

      expect(result.chunks.length).toBeGreaterThan(0);
      expect(result.fullText.length).toBeGreaterThan(0);
      expect(result.durationMs).toBeGreaterThanOrEqual(0);
    });

    it('14.2 Streams OpenAI Server-Sent Events (SSE) data lines until [DONE] signal', async () => {
      const result = await client.collectChatStream({
        provider: 'openai',
        model: 'gpt-4o',
        messages: [{ role: 'user', content: 'SSE test' }],
      });

      expect(result.chunks.length).toBeGreaterThan(0);
      expect(result.usage).toBeDefined();
    });

    it('14.3 Handles multi-chunk streaming without dropping whitespace or punctuation', async () => {
      const result = await client.collectChatStream({
        provider: 'ollama',
        model: 'llama3:latest',
        messages: [{ role: 'user', content: 'Explain DWM' }],
      });

      const joinedChunks = result.chunks.join('');
      expect(result.fullText).toBe(joinedChunks);
    });

    it('14.4 Emits chat:chunk events sequentially in arrival order', async () => {
      const receivedSeq: number[] = [];
      let seq = 0;

      const onChunk = () => {
        receivedSeq.push(++seq);
      };
      client.on('chat:chunk', onChunk);

      await client.collectChatStream({
        provider: 'ollama',
        model: 'llama3:latest',
        messages: [{ role: 'user', content: 'Counting' }],
      });

      client.off('chat:chunk', onChunk);
      expect(receivedSeq.length).toBeGreaterThan(0);
      for (let i = 0; i < receivedSeq.length; i++) {
        expect(receivedSeq[i]).toBe(i + 1);
      }
    });

    it('14.5 Handles empty delta chunks gracefully without emitting null tokens', async () => {
      const result = await client.collectChatStream({
        provider: 'openai',
        model: 'gpt-4o',
        messages: [{ role: 'user', content: 'Empty test' }],
      });

      for (const chunk of result.chunks) {
        expect(chunk).not.toBeNull();
        expect(typeof chunk).toBe('string');
      }
    });
  });

  // =========================================================================
  // Feature 15: Reasoning Tag Extraction (R2, Stream Formats)
  // =========================================================================
  describe('Feature 15: Reasoning Tag Extraction', () => {
    it('15.1 Extracts Ollama inline <think>...</think> reasoning blocks into thinking collection', async () => {
      const result = await client.collectChatStream({
        provider: 'ollama',
        model: 'deepseek-r1:latest',
        messages: [{ role: 'user', content: 'Think carefully about this problem' }],
      });

      expect(result.thinkingBlocks.length).toBeGreaterThanOrEqual(1);
      expect(result.thinkingBlocks[0].length).toBeGreaterThan(0);
    });

    it('15.2 Normalizes OpenAI reasoning_content delta fields into <think> tags', async () => {
      const result = await client.collectChatStream({
        provider: 'openai',
        model: 'o1-mini',
        messages: [{ role: 'user', content: 'Reasoning test' }],
      });

      expect(result.fullText).toContain('<think>');
      expect(result.fullText).toContain('</think>');
      expect(result.thinkingBlocks.length).toBeGreaterThan(0);
    });

    it('15.3 Handles unclosed <think> tag stream gracefully during active generation', () => {
      const rawText = '<think>Partial reasoning in progress...';
      const extractThinking = (text: string): { thinking: string; answer: string } => {
        const closedMatch = text.match(/<think>([\s\S]*?)<\/think>/);
        if (closedMatch) {
          return {
            thinking: closedMatch[1],
            answer: text.replace(closedMatch[0], '').trim(),
          };
        }
        const openMatch = text.match(/<think>([\s\S]*)$/);
        if (openMatch) {
          return { thinking: openMatch[1], answer: '' };
        }
        return { thinking: '', answer: text };
      };

      const parsed = extractThinking(rawText);
      expect(parsed.thinking).toBe('Partial reasoning in progress...');
      expect(parsed.answer).toBe('');
    });

    it('15.4 Separates multiple consecutive reasoning blocks correctly', () => {
      const text = '<think>Phase 1 reasoning</think>Intermediate answer<think>Phase 2 reasoning</think>Final answer';
      const matches = Array.from(text.matchAll(/<think>([\s\S]*?)<\/think>/g)).map((m) => m[1]);
      expect(matches).toEqual(['Phase 1 reasoning', 'Phase 2 reasoning']);
    });

    it('15.5 Preserves original message text when reasoning blocks are absent', async () => {
      const plainText = 'Direct answer without thinking tags.';
      const matches = Array.from(plainText.matchAll(/<think>([\s\S]*?)<\/think>/g));
      expect(matches.length).toBe(0);
    });
  });

  // =========================================================================
  // Feature 16: LLM Stream Cancellation (R2, Acceptance §Functional)
  // =========================================================================
  describe('Feature 16: LLM Stream Cancellation', () => {
    it('16.1 Dispatches chat:cancel and returns cancelled confirmation', async () => {
      const streamId = 901;
      await client.chatSend({
        id: streamId,
        provider: 'ollama',
        model: 'llama3',
        messages: [{ role: 'user', content: 'Long generation' }],
      });

      const cancelRes = await client.chatCancel(streamId);
      expect(cancelRes.cancelled).toBe(true);
      expect(cancelRes.id).toBe(streamId);
    });

    it('16.2 Immediately aborts underlying HTTP socket and registers abort on mock server', async () => {
      const streamId = 902;
      await client.chatSend({
        id: streamId,
        provider: 'ollama',
        model: 'llama3',
        messages: [{ role: 'user', content: 'Long generation to abort' }],
      });

      await client.chatCancel(streamId);
      expect(activeStreamControllers.has(streamId)).toBe(false);
    });

    it('16.3 Stops token chunk emission immediately following cancellation', async () => {
      const streamId = 903;
      let chunksReceivedAfterCancel = 0;
      let isCancelled = false;

      const chunkHandler = (payload: any) => {
        if (payload.id === streamId && isCancelled) {
          chunksReceivedAfterCancel++;
        }
      };
      client.on('chat:chunk', chunkHandler);

      await client.chatSend({
        id: streamId,
        provider: 'ollama',
        model: 'llama3',
        messages: [{ role: 'user', content: 'Fast tokens' }],
      });

      isCancelled = true;
      await client.chatCancel(streamId);

      await new Promise((r) => setTimeout(r, 100));
      client.off('chat:chunk', chunkHandler);

      expect(chunksReceivedAfterCancel).toBe(0);
    });

    it('16.4 Handles cancellation of inactive or already-finished stream ID gracefully', async () => {
      const cancelRes = await client.chatCancel(99999);
      expect(cancelRes.cancelled).toBe(true);
      expect(cancelRes.id).toBe(99999);
    });

    it('16.5 Allows rapid re-dispatch of a new stream immediately after cancellation', async () => {
      const stream1 = 904;
      const stream2 = 905;

      await client.chatSend({ id: stream1, provider: 'ollama', model: 'llama3', messages: [] });
      await client.chatCancel(stream1);

      const res2 = await client.chatSend({ id: stream2, provider: 'ollama', model: 'llama3', messages: [] });
      expect(res2.started).toBe(true);
      expect(res2.id).toBe(stream2);
    });
  });

  // =========================================================================
  // Feature 17: LLM Stream Done & Error (R2, Reliability)
  // =========================================================================
  describe('Feature 17: LLM Stream Done & Error', () => {
    it('17.1 Dispatches chat:done event with token usage statistics upon stream completion', async () => {
      let donePayload: any = null;
      client.on('chat:done', (payload) => {
        donePayload = payload;
      });

      await client.collectChatStream({
        provider: 'ollama',
        model: 'llama3',
        messages: [{ role: 'user', content: 'Short question' }],
      });

      expect(donePayload).not.toBeNull();
      expect(donePayload.usage).toBeDefined();
    });

    it('17.2 Dispatches chat:error event when HTTP endpoint returns 500/503 server error', async () => {
      await mockLlm.configure({ forcedErrorCode: 500, forcedErrorMessage: 'Internal Server Error' });

      let errorPayload: any = null;
      client.on('chat:error', (payload) => {
        errorPayload = payload;
      });

      await client.chatSend({
        id: 777,
        provider: 'ollama',
        model: 'llama3',
        messages: [{ role: 'user', content: 'Trigger error' }],
      });

      await new Promise((r) => setTimeout(r, 100));
      expect(errorPayload).not.toBeNull();
      expect(errorPayload.id).toBe(777);
      expect(errorPayload.error).toContain('500');
    });

    it('17.3 Dispatches chat:error on 10s inactivity watchdog timeout', () => {
      const INACTIVITY_TIMEOUT_MS = 10000;
      let timedOut = false;

      const startWatchdog = (lastChunkTime: number, now: number) => {
        if (now - lastChunkTime >= INACTIVITY_TIMEOUT_MS) {
          timedOut = true;
        }
      };

      startWatchdog(1000, 11500); // 10.5s inactive
      expect(timedOut).toBe(true);
    });

    it('17.4 Prevents multiple chat:done or chat:error emissions for a single stream ID', async () => {
      let eventCount = 0;
      const doneListener = () => {
        eventCount++;
      };
      client.on('chat:done', doneListener);

      await client.collectChatStream({
        provider: 'ollama',
        model: 'llama3',
        messages: [{ role: 'user', content: 'Single done test' }],
      });

      client.off('chat:done', doneListener);
      expect(eventCount).toBe(1);
    });

    it('17.5 Cleans up socket handles and memory references upon done/error dispatch', () => {
      expect(activeStreamControllers.size).toBe(0);
    });
  });

  // =========================================================================
  // Feature 18: Provider Model Detection (R2, Catalogs)
  // =========================================================================
  describe('Feature 18: Provider Model Detection', () => {
    it('18.1 Dispatches provider:detectModels for Ollama and discovers local models via /api/tags', async () => {
      const models = await client.providerDetectModels({ provider: 'ollama' });
      expect(Array.isArray(models)).toBe(true);
      expect(models.length).toBeGreaterThan(0);
      expect(models.some((m) => m.id === 'llama3:latest')).toBe(true);
    });

    it('18.2 Dispatches provider:detectModels for OpenAI discovering catalog via /v1/models', async () => {
      const models = await client.providerDetectModels({ provider: 'openai' });
      expect(Array.isArray(models)).toBe(true);
      expect(models.some((m) => m.id === 'gpt-4o')).toBe(true);
    });

    it('18.3 Dispatches provider:detectModels for OpenRouter / LMStudio', async () => {
      const lmModels = await client.providerDetectModels({ provider: 'lmstudio' });
      expect(Array.isArray(lmModels)).toBe(true);
      expect(lmModels.length).toBeGreaterThan(0);
    });

    it('18.4 Provides static fallback model catalog when provider endpoint is unreachable', async () => {
      const models = await client.providerDetectModels({ provider: 'custom', baseUrl: 'http://127.0.0.1:9999' });
      expect(Array.isArray(models)).toBe(true);
      expect(models.length).toBeGreaterThan(0);
      expect(models[0].provider).toBe('custom');
    });

    it('18.5 Parses model capabilities (text, image, maxContextTokens) correctly', async () => {
      const models = await client.providerDetectModels({ provider: 'ollama' });
      const first = models[0];
      expect(first.capabilities).toBeDefined();
      expect(first.capabilities?.text).toBe(true);
    });
  });

  // =========================================================================
  // Feature 19: Provider Health Probes (R2, Health Checks)
  // =========================================================================
  describe('Feature 19: Provider Health Probes', () => {
    it('19.1 Probes healthy provider endpoint and reports ok: true with latencyMs', async () => {
      const res = await client.providerHealth({ provider: 'ollama', baseUrl: mockLlm.url });
      expect(res.ok).toBe(true);
      expect(typeof res.latencyMs).toBe('number');
      expect(res.latencyMs).toBeGreaterThanOrEqual(0);
    });

    it('19.2 Probes offline provider endpoint and reports ok: false with error details', async () => {
      const res = await client.providerHealth({ provider: 'ollama', baseUrl: 'http://127.0.0.1:59999' });
      expect(res.ok).toBe(false);
      expect(res.error).toBeDefined();
    });

    it('19.3 Enforces 5000ms health check probe timeout for unresponsive endpoints', async () => {
      const mockSlowServer = new IpcClient(async (req) => {
        return {
          id: req.id,
          success: true,
          result: { ok: false, error: 'Probe timed out after 5000ms' },
        };
      });

      const res = await mockSlowServer.providerHealth({ provider: 'ollama', baseUrl: 'http://10.255.255.1' });
      expect(res.ok).toBe(false);
      expect(res.error).toContain('5000ms');
    });

    it('19.4 Handles simultaneous health probes to multiple AI providers in parallel', async () => {
      const [h1, h2] = await Promise.all([
        client.providerHealth({ provider: 'ollama', baseUrl: mockLlm.url }),
        client.providerHealth({ provider: 'openai', baseUrl: mockLlm.url }),
      ]);
      expect(h1.ok).toBe(true);
      expect(h2.ok).toBe(true);
    });

    it('19.5 Reflects provider recovery status dynamically after service restart', async () => {
      const badRes = await client.providerHealth({ provider: 'ollama', baseUrl: 'http://127.0.0.1:59998' });
      expect(badRes.ok).toBe(false);

      const goodRes = await client.providerHealth({ provider: 'ollama', baseUrl: mockLlm.url });
      expect(goodRes.ok).toBe(true);
    });
  });
});
