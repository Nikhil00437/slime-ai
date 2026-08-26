/**
 * Mock LLM Server (Node.js)
 * 
 * Supports multi-provider protocol emulation:
 * - Ollama (/api/tags, /api/chat, /api/generate)
 * - OpenAI / LMStudio / OpenRouter / Custom (/v1/models, /v1/chat/completions)
 * - Anthropic (/v1/models, /v1/messages)
 * - Gemini (/v1beta/models, /models/...:streamGenerateContent)
 * 
 * Features:
 * - Streaming SSE & NDJSON chunks with configurable delay
 * - Thinking tags / reasoning extraction (<think>...</think> and delta reasoning fields)
 * - Tool calls delta streaming
 * - Connection abort / cancellation tracking
 * - Health probes and provider model discovery
 * - Dynamic configuration & error simulation via /mock/configure
 * - Standalone CLI execution + programmatic module exports
 */

import http from 'node:http';
import { URL } from 'node:url';

export class MockLlmServer {
  constructor(options = {}) {
    this.port = options.port || 11434;
    this.host = options.host || '127.0.0.1';
    this.defaultChunkDelayMs = options.chunkDelayMs ?? 15;
    this.server = null;

    // State & Statistics
    this.stats = {
      totalRequests: 0,
      activeStreams: 0,
      completedStreams: 0,
      abortedStreams: 0,
      requestsByEndpoint: {},
    };
    this.abortLog = [];
    this.config = {
      defaultDelayMs: this.defaultChunkDelayMs,
      forcedErrorCode: null,
      forcedErrorMessage: null,
      simulatedLatencyMs: 0,
      hangForever: false,
      dropConnectionAfterChunks: 0,
    };
  }

  resetStats() {
    this.stats = {
      totalRequests: 0,
      activeStreams: 0,
      completedStreams: 0,
      abortedStreams: 0,
      requestsByEndpoint: {},
    };
    this.abortLog = [];
    this.config = {
      defaultDelayMs: this.defaultChunkDelayMs,
      forcedErrorCode: null,
      forcedErrorMessage: null,
      simulatedLatencyMs: 0,
      hangForever: false,
      dropConnectionAfterChunks: 0,
    };
  }

  async start() {
    return new Promise((resolve, reject) => {
      this.server = http.createServer(async (req, res) => {
        await this.handleRequest(req, res);
      });

      this.server.on('error', (err) => {
        reject(err);
      });

      this.server.listen(this.port, this.host, () => {
        const addr = this.server.address();
        this.port = typeof addr === 'object' && addr ? addr.port : this.port;
        resolve({ host: this.host, port: this.port, url: `http://${this.host}:${this.port}` });
      });
    });
  }

  async stop() {
    return new Promise((resolve) => {
      if (!this.server) return resolve();
      this.server.close(() => {
        this.server = null;
        resolve();
      });
    });
  }

  getUrl() {
    return `http://${this.host}:${this.port}`;
  }

  async handleRequest(req, res) {
    this.stats.totalRequests++;
    const parsedUrl = new URL(req.url, `http://${req.headers.host || `${this.host}:${this.port}`}`);
    const pathname = parsedUrl.pathname;
    const method = req.method?.toUpperCase() || 'GET';

    this.stats.requestsByEndpoint[pathname] = (this.stats.requestsByEndpoint[pathname] || 0) + 1;

    // CORS headers
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, PUT, DELETE');
    res.setHeader('Access-Control-Allow-Headers', '*');

    if (method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    // Read body if POST/PUT
    let body = null;
    if (method === 'POST' || method === 'PUT') {
      body = await this.readRequestBody(req);
    }

    // Route matching for mock controls & configuration (must run before forced errors)
    try {
      if (pathname === '/mock/stats') {
        return this.jsonResponse(res, 200, this.stats);
      }

      if (pathname === '/mock/aborts') {
        return this.jsonResponse(res, 200, this.abortLog);
      }

      if (pathname === '/mock/reset' && method === 'POST') {
        this.resetStats();
        return this.jsonResponse(res, 200, { success: true });
      }

      if (pathname === '/mock/configure' && method === 'POST') {
        if (body) {
          Object.assign(this.config, body);
        }
        return this.jsonResponse(res, 200, { success: true, config: this.config });
      }

      // Check forced error for API and health routes
      if (this.config.forcedErrorCode) {
        res.writeHead(this.config.forcedErrorCode, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: this.config.forcedErrorMessage || 'Simulated Server Error' }));
        return;
      }

      // 1. Health & Mock Introspection
      if (pathname === '/health' || pathname === '/api/health') {
        return this.jsonResponse(res, 200, {
          status: 'ok',
          uptime: process.uptime(),
          stats: this.stats,
        });
      }

      // 2. Ollama routes
      if (pathname === '/api/tags' || pathname === '/tags') {
        return this.jsonResponse(res, 200, {
          models: [
            { name: 'llama3:latest', details: { parameter_size: '8B', family: 'llama' } },
            { name: 'mistral:latest', details: { parameter_size: '7B', family: 'mistral' } },
            { name: 'qwen2.5:latest', details: { parameter_size: '14B', family: 'qwen' } },
            { name: 'deepseek-r1:latest', details: { parameter_size: '8B', family: 'deepseek' } },
          ],
        });
      }

      if (pathname === '/api/chat') {
        return await this.handleOllamaChat(req, res, body);
      }

      if (pathname === '/api/generate') {
        return await this.handleOllamaGenerate(req, res, body);
      }

      // 3. OpenAI / LMStudio / OpenRouter / Grok / Nvidia routes
      if (
        pathname === '/v1/models' ||
        pathname === '/models' ||
        pathname === '/api/v1/models' ||
        pathname === '/api/models'
      ) {
        return this.jsonResponse(res, 200, {
          object: 'list',
          data: [
            { id: 'gpt-4o', object: 'model', name: 'GPT-4o', owned_by: 'openai' },
            { id: 'gpt-4o-mini', object: 'model', name: 'GPT-4o Mini', owned_by: 'openai' },
            { id: 'o1', object: 'model', name: 'o1', owned_by: 'openai' },
            { id: 'o3-mini', object: 'model', name: 'o3-mini', owned_by: 'openai' },
            { id: 'deepseek-r1', object: 'model', name: 'DeepSeek R1', owned_by: 'deepseek' },
            { id: 'claude-3-7-sonnet', object: 'model', name: 'Claude 3.7 Sonnet', owned_by: 'anthropic' },
          ],
        });
      }

      if (
        pathname === '/v1/chat/completions' ||
        pathname === '/chat/completions'
      ) {
        return await this.handleOpenAIChatCompletions(req, res, body);
      }

      // 4. Anthropic routes
      if (pathname === '/v1/messages' || pathname === '/messages') {
        return await this.handleAnthropicMessages(req, res, body);
      }

      // 5. Gemini routes
      if (pathname === '/v1beta/models' || pathname.startsWith('/v1beta/models')) {
        if (pathname.includes(':streamGenerateContent') || pathname.includes(':generateContent')) {
          return await this.handleGeminiGenerateContent(req, res, body, pathname);
        }
        return this.jsonResponse(res, 200, {
          models: [
            { name: 'models/gemini-2.0-flash', displayName: 'Gemini 2.0 Flash' },
            { name: 'models/gemini-2.0-flash-lite', displayName: 'Gemini 2.0 Flash Lite' },
            { name: 'models/gemini-1.5-pro', displayName: 'Gemini 1.5 Pro' },
            { name: 'models/gemini-1.5-flash', displayName: 'Gemini 1.5 Flash' },
          ],
        });
      }

      if (pathname.includes(':streamGenerateContent') || pathname.includes(':generateContent')) {
        return await this.handleGeminiGenerateContent(req, res, body, pathname);
      }

      // Fallback 404
      return this.jsonResponse(res, 404, {
        error: `Endpoint not found on Mock LLM Server: ${pathname}`,
      });
    } catch (err) {
      console.error('[MockLLM] Error handling request:', err);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message || 'Internal Server Error' }));
      }
    }
  }

  async readRequestBody(req) {
    return new Promise((resolve) => {
      let data = '';
      req.on('data', (chunk) => {
        data += chunk;
      });
      req.on('end', () => {
        if (!data) return resolve({});
        try {
          resolve(JSON.parse(data));
        } catch {
          resolve({ rawText: data });
        }
      });
      req.on('error', () => resolve({}));
    });
  }

  jsonResponse(res, statusCode, data) {
    res.writeHead(statusCode, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(data));
  }

  // --- Handlers for Provider Protocols ---

  async handleOllamaChat(req, res, body) {
    const isStream = body?.stream !== false;
    const model = body?.model || 'llama3:latest';
    const lastUserMsg = (body?.messages || []).filter((m) => m.role === 'user').pop()?.content || 'Hello';
    const promptText = typeof lastUserMsg === 'string' ? lastUserMsg : JSON.stringify(lastUserMsg);

    const hasThinking = promptText.toLowerCase().includes('think') || promptText.toLowerCase().includes('reason');
    const hasTool = promptText.toLowerCase().includes('tool') || promptText.toLowerCase().includes('search');

    if (!isStream) {
      return this.jsonResponse(res, 200, {
        model,
        created_at: new Date().toISOString(),
        message: {
          role: 'assistant',
          content: hasThinking 
            ? '<think>Analyzing Ollama request...</think> This is a complete Ollama response.'
            : 'This is a complete Ollama response.',
        },
        done: true,
        total_duration: 120000000,
        load_duration: 2000000,
        prompt_eval_count: 15,
        eval_count: 25,
      });
    }

    // Streaming NDJSON
    res.writeHead(200, {
      'Content-Type': 'application/x-ndjson',
      'Transfer-Encoding': 'chunked',
    });

    this.stats.activeStreams++;
    const streamId = `ollama-${Date.now()}`;
    let aborted = false;
    let chunksSent = 0;

    req.on('close', () => {
      if (!res.writableEnded) {
        aborted = true;
        this.stats.abortedStreams++;
        this.stats.activeStreams = Math.max(0, this.stats.activeStreams - 1);
        this.abortLog.push({ id: streamId, timestamp: Date.now(), chunksSent, provider: 'ollama' });
      }
    });

    const tokens = [];
    if (hasThinking) {
      tokens.push('<think>Thinking in Ollama...');
      tokens.push(' Processing logic step by step...</think>');
    }
    tokens.push('Hello! ');
    tokens.push('This is a ');
    tokens.push('streaming response ');
    tokens.push('from Mock Ollama.');

    for (const token of tokens) {
      if (aborted || res.destroyed) break;
      await new Promise((r) => setTimeout(r, this.config.defaultDelayMs));
      if (aborted || res.destroyed) break;

      res.write(JSON.stringify({
        model,
        created_at: new Date().toISOString(),
        message: { role: 'assistant', content: token },
        done: false,
      }) + '\n');
      chunksSent++;

      if (this.config.dropConnectionAfterChunks > 0 && chunksSent >= this.config.dropConnectionAfterChunks) {
        req.destroy();
        return;
      }
    }

    if (!aborted && !res.destroyed) {
      res.write(JSON.stringify({
        model,
        created_at: new Date().toISOString(),
        message: { role: 'assistant', content: '' },
        done: true,
        prompt_eval_count: 18,
        eval_count: 42,
      }) + '\n');
      res.end();
      this.stats.completedStreams++;
      this.stats.activeStreams = Math.max(0, this.stats.activeStreams - 1);
    }
  }

  async handleOllamaGenerate(req, res, body) {
    const isStream = body?.stream !== false;
    const model = body?.model || 'llama3:latest';

    if (!isStream) {
      return this.jsonResponse(res, 200, {
        model,
        created_at: new Date().toISOString(),
        response: 'Generated Ollama text.',
        done: true,
        prompt_eval_count: 10,
        eval_count: 20,
      });
    }

    res.writeHead(200, {
      'Content-Type': 'application/x-ndjson',
      'Transfer-Encoding': 'chunked',
    });

    this.stats.activeStreams++;
    let aborted = false;

    req.on('close', () => {
      if (!res.writableEnded) {
        aborted = true;
        this.stats.abortedStreams++;
        this.stats.activeStreams = Math.max(0, this.stats.activeStreams - 1);
      }
    });

    const parts = ['Generate ', 'token ', 'stream ', 'complete.'];
    for (const p of parts) {
      if (aborted || res.destroyed) break;
      await new Promise((r) => setTimeout(r, this.config.defaultDelayMs));
      if (aborted || res.destroyed) break;

      res.write(JSON.stringify({
        model,
        response: p,
        done: false,
      }) + '\n');
    }

    if (!aborted && !res.destroyed) {
      res.write(JSON.stringify({
        model,
        response: '',
        done: true,
        prompt_eval_count: 10,
        eval_count: 20,
      }) + '\n');
      res.end();
      this.stats.completedStreams++;
      this.stats.activeStreams = Math.max(0, this.stats.activeStreams - 1);
    }
  }

  async handleOpenAIChatCompletions(req, res, body) {
    const isStream = body?.stream === true;
    const model = body?.model || 'gpt-4o';
    const lastUserMsg = (body?.messages || []).filter((m) => m.role === 'user').pop()?.content || 'Hello';
    const promptText = typeof lastUserMsg === 'string' ? lastUserMsg : JSON.stringify(lastUserMsg);

    const hasThinking = promptText.toLowerCase().includes('think') || promptText.toLowerCase().includes('reason') || model.includes('o1') || model.includes('r1');
    const hasTool = promptText.toLowerCase().includes('tool') || promptText.toLowerCase().includes('search') || (body?.tools && body.tools.length > 0);

    if (!isStream) {
      const responseMsg = {
        role: 'assistant',
        content: 'This is a non-streamed response from Mock OpenAI.',
      };
      if (hasTool && body?.tools?.length > 0) {
        responseMsg.tool_calls = [
          {
            id: 'call_mock_123',
            type: 'function',
            function: {
              name: body.tools[0].function?.name || 'search',
              arguments: JSON.stringify({ query: 'slime AI' }),
            },
          },
        ];
      }

      return this.jsonResponse(res, 200, {
        id: `chatcmpl-${Date.now()}`,
        object: 'chat.completion',
        created: Math.floor(Date.now() / 1000),
        model,
        choices: [
          {
            index: 0,
            message: responseMsg,
            finish_reason: hasTool ? 'tool_calls' : 'stop',
          },
        ],
        usage: { prompt_tokens: 22, completion_tokens: 35, total_tokens: 57 },
      });
    }

    // SSE Streaming
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    });

    this.stats.activeStreams++;
    const streamId = `openai-${Date.now()}`;
    let aborted = false;
    let chunksSent = 0;

    req.on('close', () => {
      if (!res.writableEnded) {
        aborted = true;
        this.stats.abortedStreams++;
        this.stats.activeStreams = Math.max(0, this.stats.activeStreams - 1);
        this.abortLog.push({ id: streamId, timestamp: Date.now(), chunksSent, provider: 'openai' });
      }
    });

    const sendSse = (data) => {
      if (aborted || res.destroyed) return;
      res.write(`data: ${JSON.stringify(data)}\n\n`);
      chunksSent++;
    };

    // Initial role chunk
    sendSse({
      id: streamId,
      object: 'chat.completion.chunk',
      created: Math.floor(Date.now() / 1000),
      model,
      choices: [{ index: 0, delta: { role: 'assistant' }, finish_reason: null }],
    });

    // 1. Thinking / reasoning chunks
    if (hasThinking) {
      const reasoningDeltas = [
        'Considering prompt context... ',
        'Evaluating logical constraints... ',
        'Synthesizing optimal output.',
      ];
      for (const rd of reasoningDeltas) {
        if (aborted || res.destroyed) break;
        await new Promise((r) => setTimeout(r, this.config.defaultDelayMs));
        sendSse({
          id: streamId,
          object: 'chat.completion.chunk',
          created: Math.floor(Date.now() / 1000),
          model,
          choices: [{ index: 0, delta: { reasoning_content: rd }, finish_reason: null }],
        });
      }
    }

    // 2. Tool calls delta
    if (hasTool && body?.tools?.length > 0) {
      await new Promise((r) => setTimeout(r, this.config.defaultDelayMs));
      sendSse({
        id: streamId,
        object: 'chat.completion.chunk',
        created: Math.floor(Date.now() / 1000),
        model,
        choices: [
          {
            index: 0,
            delta: {
              tool_calls: [
                {
                  index: 0,
                  id: 'call_mock_123',
                  type: 'function',
                  function: { name: body.tools[0].function?.name || 'search', arguments: '{"query":' },
                },
              ],
            },
            finish_reason: null,
          },
        ],
      });
      await new Promise((r) => setTimeout(r, this.config.defaultDelayMs));
      sendSse({
        id: streamId,
        object: 'chat.completion.chunk',
        created: Math.floor(Date.now() / 1000),
        model,
        choices: [
          {
            index: 0,
            delta: {
              tool_calls: [
                {
                  index: 0,
                  function: { arguments: '"slime AI"}' },
                },
              ],
            },
            finish_reason: null,
          },
        ],
      });
    }

    // 3. Regular content chunks
    const contentDeltas = ['Hello ', 'from ', 'Mock ', 'OpenAI ', 'streaming!'];
    for (const cd of contentDeltas) {
      if (aborted || res.destroyed) break;
      await new Promise((r) => setTimeout(r, this.config.defaultDelayMs));
      sendSse({
        id: streamId,
        object: 'chat.completion.chunk',
        created: Math.floor(Date.now() / 1000),
        model,
        choices: [{ index: 0, delta: { content: cd }, finish_reason: null }],
      });

      if (this.config.dropConnectionAfterChunks > 0 && chunksSent >= this.config.dropConnectionAfterChunks) {
        req.destroy();
        return;
      }
    }

    // 4. Final finish chunk with usage
    if (!aborted && !res.destroyed) {
      sendSse({
        id: streamId,
        object: 'chat.completion.chunk',
        created: Math.floor(Date.now() / 1000),
        model,
        choices: [{ index: 0, delta: {}, finish_reason: hasTool ? 'tool_calls' : 'stop' }],
        usage: { prompt_tokens: 25, completion_tokens: 45, total_tokens: 70 },
      });
      res.write('data: [DONE]\n\n');
      res.end();
      this.stats.completedStreams++;
      this.stats.activeStreams = Math.max(0, this.stats.activeStreams - 1);
    }
  }

  async handleAnthropicMessages(req, res, body) {
    const isStream = body?.stream === true;
    const model = body?.model || 'claude-3-7-sonnet-20250219';

    if (!isStream) {
      return this.jsonResponse(res, 200, {
        id: `msg_${Date.now()}`,
        type: 'message',
        role: 'assistant',
        model,
        content: [{ type: 'text', text: 'Non-streaming Anthropic response.' }],
        stop_reason: 'end_turn',
        usage: { input_tokens: 30, output_tokens: 20 },
      });
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    });

    this.stats.activeStreams++;
    let aborted = false;

    req.on('close', () => {
      if (!res.writableEnded) {
        aborted = true;
        this.stats.abortedStreams++;
        this.stats.activeStreams = Math.max(0, this.stats.activeStreams - 1);
      }
    });

    const sendEvent = (event, data) => {
      if (aborted || res.destroyed) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    sendEvent('message_start', {
      type: 'message_start',
      message: {
        id: `msg_${Date.now()}`,
        type: 'message',
        role: 'assistant',
        model,
        usage: { input_tokens: 32, output_tokens: 1 },
      },
    });

    sendEvent('content_block_start', {
      type: 'content_block_start',
      index: 0,
      content_block: { type: 'text', text: '' },
    });

    const tokens = ['Hello ', 'from ', 'Mock ', 'Claude!'];
    for (const t of tokens) {
      if (aborted || res.destroyed) break;
      await new Promise((r) => setTimeout(r, this.config.defaultDelayMs));
      sendEvent('content_block_delta', {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: t },
      });
    }

    sendEvent('content_block_stop', {
      type: 'content_block_stop',
      index: 0,
    });

    sendEvent('message_delta', {
      type: 'message_delta',
      delta: { stop_reason: 'end_turn' },
      usage: { output_tokens: 24 },
    });

    sendEvent('message_stop', {
      type: 'message_stop',
      usage: { input_tokens: 32, output_tokens: 25 },
    });

    if (!aborted && !res.destroyed) {
      res.end();
      this.stats.completedStreams++;
      this.stats.activeStreams = Math.max(0, this.stats.activeStreams - 1);
    }
  }

  async handleGeminiGenerateContent(req, res, body, pathname) {
    const isStream = pathname.includes(':streamGenerateContent');
    const model = pathname.split('/models/')[1]?.split(':')[0] || 'gemini-2.0-flash';

    if (!isStream) {
      return this.jsonResponse(res, 200, {
        candidates: [
          {
            content: {
              parts: [{ text: 'Non-streaming Gemini response.' }],
              role: 'model',
            },
            finishReason: 'STOP',
          },
        ],
        usageMetadata: { promptTokenCount: 15, candidatesTokenCount: 20, totalTokenCount: 35 },
      });
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    });

    this.stats.activeStreams++;
    let aborted = false;

    req.on('close', () => {
      if (!res.writableEnded) {
        aborted = true;
        this.stats.abortedStreams++;
        this.stats.activeStreams = Math.max(0, this.stats.activeStreams - 1);
      }
    });

    const parts = ['Gemini ', 'stream ', 'chunk ', 'verified.'];
    for (const p of parts) {
      if (aborted || res.destroyed) break;
      await new Promise((r) => setTimeout(r, this.config.defaultDelayMs));
      res.write(`data: ${JSON.stringify({
        candidates: [
          {
            content: {
              parts: [{ text: p }],
              role: 'model',
            },
          },
        ],
      })}\n\n`);
    }

    if (!aborted && !res.destroyed) {
      res.end();
      this.stats.completedStreams++;
      this.stats.activeStreams = Math.max(0, this.stats.activeStreams - 1);
    }
  }
}

// CLI Execution Support
if (process.argv[1] && process.argv[1].endsWith('mock_llm.js')) {
  const portArg = process.argv.indexOf('--port');
  const port = portArg !== -1 && process.argv[portArg + 1] ? parseInt(process.argv[portArg + 1], 10) : 11434;
  const hostArg = process.argv.indexOf('--host');
  const host = hostArg !== -1 && process.argv[hostArg + 1] ? process.argv[hostArg + 1] : '127.0.0.1';

  const server = new MockLlmServer({ port, host });
  server.start().then((info) => {
    console.log(`[MockLLM] Server running at ${info.url}`);
  }).catch((err) => {
    console.error('[MockLLM] Failed to start server:', err);
    process.exit(1);
  });
}
