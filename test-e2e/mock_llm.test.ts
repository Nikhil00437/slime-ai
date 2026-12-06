import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { createServer } from 'node:net';
import { MockLlmManager } from './harness/mockServerManager';

async function getFreePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const server = createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

describe('Mock LLM Server (Node & Python)', () => {
  let nodeManager: MockLlmManager;
  let pythonManager: MockLlmManager | null = null;

  beforeAll(async () => {
    // Ephemeral ports: the suite must not depend on (or collide with) a
    // locally running Ollama on 11434 or anything else on 11435.
    nodeManager = new MockLlmManager({ port: 0, type: 'node' });
    await nodeManager.start();

    try {
      const pythonPort = await getFreePort();
      pythonManager = new MockLlmManager({ port: pythonPort, type: 'python' });
      await pythonManager.start();
    } catch (e) {
      console.warn('Python mock LLM server could not start (Python may not be configured in PATH):', e);
      pythonManager = null;
    }
  });

  afterAll(async () => {
    if (nodeManager) await nodeManager.stop();
    if (pythonManager) await pythonManager.stop();
  });

  beforeEach(async () => {
    if (nodeManager) await nodeManager.reset();
    if (pythonManager) await pythonManager.reset();
  });

  describe('Node.js Implementation', () => {
    it('handles /health and returns valid status and stats', async () => {
      const res = await fetch(`${nodeManager.url}/health`);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.status).toBe('ok');
      expect(data.stats.totalRequests).toBeGreaterThanOrEqual(1);
    });

    it('emulates Ollama /api/tags and model discovery', async () => {
      const res = await fetch(`${nodeManager.url}/api/tags`);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(Array.isArray(data.models)).toBe(true);
      expect(data.models.some((m: any) => m.name === 'llama3:latest')).toBe(true);
    });

    it('emulates Ollama /api/chat with streaming NDJSON and thinking tags', async () => {
      const res = await fetch(`${nodeManager.url}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'llama3:latest',
          messages: [{ role: 'user', content: 'Please think carefully about this.' }],
          stream: true,
        }),
      });

      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('application/x-ndjson');

      const text = await res.text();
      const lines = text.trim().split('\n');
      expect(lines.length).toBeGreaterThanOrEqual(3);

      const parsedLines = lines.map((l) => JSON.parse(l));
      const hasDone = parsedLines.some((p) => p.done === true);
      expect(hasDone).toBe(true);

      const combinedContent = parsedLines.map((p) => p.message?.content || '').join('');
      expect(combinedContent).toContain('<think>');
      expect(combinedContent).toContain('</think>');
    });

    it('emulates OpenAI /v1/models catalog discovery', async () => {
      const res = await fetch(`${nodeManager.url}/v1/models`);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(Array.isArray(data.data)).toBe(true);
      expect(data.data.some((m: any) => m.id === 'gpt-4o')).toBe(true);
    });

    it('emulates OpenAI /v1/chat/completions with SSE and tool calls delta', async () => {
      const res = await fetch(`${nodeManager.url}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'gpt-4o',
          messages: [{ role: 'user', content: 'Search and think about this.' }],
          tools: [{ type: 'function', function: { name: 'search', description: 'Search web' } }],
          stream: true,
        }),
      });

      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('text/event-stream');

      const bodyText = await res.text();
      expect(bodyText).toContain('data: ');
      expect(bodyText).toContain('[DONE]');
      expect(bodyText).toContain('reasoning_content');
      expect(bodyText).toContain('tool_calls');
    });

    it('emulates Anthropic /v1/messages streaming event lifecycle', async () => {
      const res = await fetch(`${nodeManager.url}/v1/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'claude-3-7-sonnet-20250219',
          messages: [{ role: 'user', content: 'Hello Claude' }],
          stream: true,
        }),
      });

      expect(res.status).toBe(200);
      const bodyText = await res.text();
      expect(bodyText).toContain('event: message_start');
      expect(bodyText).toContain('event: content_block_start');
      expect(bodyText).toContain('event: content_block_delta');
      expect(bodyText).toContain('event: message_stop');
    });

    it('emulates Gemini streamGenerateContent', async () => {
      const res = await fetch(`${nodeManager.url}/models/gemini-2.0-flash:streamGenerateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: 'Hello Gemini' }] }],
        }),
      });

      expect(res.status).toBe(200);
      const bodyText = await res.text();
      expect(bodyText).toContain('candidates');
      expect(bodyText).toContain('Gemini');
    });

    it('supports dynamic error simulation via /mock/configure', async () => {
      await nodeManager.configure({ forcedErrorCode: 503, forcedErrorMessage: 'Provider overloaded' });

      const res = await fetch(`${nodeManager.url}/v1/models`);
      expect(res.status).toBe(503);
      const data = await res.json();
      expect(data.error).toBe('Provider overloaded');

      // Reset and verify recovery
      await nodeManager.reset();
      const okRes = await fetch(`${nodeManager.url}/v1/models`);
      expect(okRes.status).toBe(200);
    });

    it('tracks aborted connections in /mock/aborts', async () => {
      const controller = new AbortController();
      const reqPromise = fetch(`${nodeManager.url}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'llama3:latest', stream: true }),
        signal: controller.signal,
      });

      // Abort immediately after receiving headers
      await new Promise((r) => setTimeout(r, 10));
      controller.abort();

      try {
        await reqPromise;
      } catch (e) {
        // Expected abort error
      }

      await new Promise((r) => setTimeout(r, 50));
      const aborts = await nodeManager.getAborts();
      expect(Array.isArray(aborts)).toBe(true);
    });
  });

  describe('Python Implementation', () => {
    it('handles Python /health if available', async () => {
      if (!pythonManager) return;
      const res = await fetch(`${pythonManager.url}/health`);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.status).toBe('ok');
    });

    it('emulates OpenAI SSE stream with reasoning in Python', async () => {
      if (!pythonManager) return;
      const res = await fetch(`${pythonManager.url}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'gpt-4o',
          messages: [{ role: 'user', content: 'Think about this in Python.' }],
          stream: true,
        }),
      });

      expect(res.status).toBe(200);
      const bodyText = await res.text();
      expect(bodyText).toContain('data: ');
      expect(bodyText).toContain('reasoning_content');
      expect(bodyText).toContain('[DONE]');
    });
  });
});
