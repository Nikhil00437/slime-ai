/**
 * IPC Client & Bridge Harness
 * 
 * Provides type-safe programmatic access to all Slime-AI native host IPC channels
 * as specified in PROJECT.md § Interface Contracts.
 */

import EventEmitter from 'node:events';
import type {
  Conversation,
  ModelInfo,
  IpcRequest,
  IpcResponse,
  IpcEvent,
  ScraperStatusResult,
} from './types.js';

export interface StreamCollectorResult {
  fullText: string;
  chunks: string[];
  thinkingBlocks: string[];
  toolCalls: any[];
  usage?: { inputTokens: number; outputTokens: number; totalTokens: number };
  error?: string;
  durationMs: number;
}

export type IpcTransport = (req: IpcRequest) => Promise<IpcResponse>;

export class IpcClient extends EventEmitter {
  private seq = 0;
  private pendingRequests = new Map<number | string, { resolve: (res: any) => void; reject: (err: any) => void; timeout: NodeJS.Timeout }>();
  private customTransport: IpcTransport | null = null;

  constructor(transport?: IpcTransport) {
    super();
    if (transport) {
      this.customTransport = transport;
    }
  }

  setTransport(transport: IpcTransport) {
    this.customTransport = transport;
  }

  nextId(): number {
    return ++this.seq;
  }

  /**
   * Dispatch an IPC request and await typed response
   */
  async send<TResult = unknown, TPayload = unknown>(
    channel: string,
    payload?: TPayload,
    timeoutMs = 10000
  ): Promise<TResult> {
    const id = this.nextId();
    const req: IpcRequest<TPayload> = { id, channel, payload };

    if (this.customTransport) {
      const response = await this.customTransport(req);
      if (!response.success) {
        throw new Error(response.error || `IPC channel error: ${channel}`);
      }
      return response.result as TResult;
    }

    return new Promise<TResult>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingRequests.delete(id);
        reject(new Error(`IPC request timeout after ${timeoutMs}ms on channel ${channel}`));
      }, timeoutMs);

      this.pendingRequests.set(id, { resolve, reject, timeout });
      this.emit('dispatch', req);
    });
  }

  /**
   * Receive raw response from host/bridge
   */
  handleIncomingResponse(response: IpcResponse) {
    const pending = this.pendingRequests.get(response.id);
    if (!pending) return;

    clearTimeout(pending.timeout);
    this.pendingRequests.delete(response.id);

    if (response.success) {
      pending.resolve(response.result);
    } else {
      pending.reject(new Error(response.error || 'IPC call failed with unknown error'));
    }
  }

  /**
   * Receive event emitted from host
   */
  handleIncomingEvent(event: IpcEvent) {
    this.emit(event.event, event.payload);
    this.emit('*', event);
  }

  // --- Strongly Typed IPC Channel Methods ---

  async vaultStatus(): Promise<{ initialized: boolean; path: string; storageType: string }> {
    return this.send('vault:status');
  }

  async vaultListConversations(): Promise<Conversation[]> {
    return this.send('vault:listConversations');
  }

  async vaultLoadConversation(id: string): Promise<Conversation> {
    return this.send('vault:loadConversation', { id });
  }

  async vaultSaveConversation(conversation: Conversation): Promise<{ success: boolean; id: string; path: string }> {
    return this.send('vault:saveConversation', { conversation });
  }

  async vaultDeleteConversation(id: string): Promise<{ success: boolean }> {
    return this.send('vault:deleteConversation', { id });
  }

  async providerDetectModels(payload: { provider: string; baseUrl?: string; apiKey?: string }): Promise<ModelInfo[]> {
    return this.send('provider:detectModels', payload);
  }

  async providerHealth(payload: { provider: string; baseUrl?: string; apiKey?: string }): Promise<{ ok: boolean; latencyMs?: number; error?: string }> {
    return this.send('provider:health', payload);
  }

  async chatSend(payload: {
    id: number;
    provider: string;
    model: string;
    messages: any[];
    baseUrl?: string;
    apiKey?: string;
    systemPrompt?: string;
    temperature?: number;
    maxTokens?: number;
    config?: Record<string, any>;
  }): Promise<{ started: boolean; id: number }> {
    return this.send('chat:send', payload);
  }

  async chatCancel(id: number): Promise<{ cancelled: boolean; id: number }> {
    return this.send('chat:cancel', { id });
  }

  async scraperStatus(): Promise<ScraperStatusResult> {
    return this.send('scraper:status');
  }

  async scraperRestart(): Promise<{ success: boolean; status: ScraperStatusResult }> {
    return this.send('scraper:restart');
  }

  async windowMinimize(): Promise<{ success: boolean }> {
    return this.send('window:minimize');
  }

  async windowMaximizeToggle(): Promise<{ isMaximized: boolean }> {
    return this.send('window:maximize-toggle');
  }

  async windowClose(): Promise<{ success: boolean }> {
    return this.send('window:close');
  }

  async windowIsMaximized(): Promise<{ isMaximized: boolean }> {
    return this.send('window:is-maximized');
  }

  /**
   * Helper: Collect a complete streaming response with chunks and thinking blocks
   */
  async collectChatStream(
    payload: {
      provider: string;
      model: string;
      messages: any[];
      baseUrl?: string;
      apiKey?: string;
      systemPrompt?: string;
      temperature?: number;
      maxTokens?: number;
      config?: Record<string, any>;
    },
    timeoutMs = 15000
  ): Promise<StreamCollectorResult> {
    const streamId = this.nextId();
    const chunks: string[] = [];
    const thinkingBlocks: string[] = [];
    const toolCalls: any[] = [];
    let fullText = '';
    const startTime = Date.now();

    return new Promise<StreamCollectorResult>(async (resolve, reject) => {
      let resolved = false;

      const timer = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          cleanup();
          reject(new Error(`Stream collection timed out after ${timeoutMs}ms for stream #${streamId}`));
        }
      }, timeoutMs);

      const onChunk = (data: { id: number; text: string }) => {
        if (data.id !== streamId) return;
        chunks.push(data.text);
        fullText += data.text;

        // Check thinking tag extraction from accumulated text
        const matches = Array.from(fullText.matchAll(/<think>([\s\S]*?)<\/think>/g));
        for (const match of matches) {
          if (!thinkingBlocks.includes(match[1])) {
            thinkingBlocks.push(match[1]);
          }
        }
      };

      const onDone = (data: { id: number; usage?: any }) => {
        if (data.id !== streamId) return;
        if (!resolved) {
          resolved = true;
          cleanup();
          resolve({
            fullText,
            chunks,
            thinkingBlocks,
            toolCalls,
            usage: data.usage,
            durationMs: Date.now() - startTime,
          });
        }
      };

      const onError = (data: { id: number; error: string }) => {
        if (data.id !== streamId) return;
        if (!resolved) {
          resolved = true;
          cleanup();
          resolve({
            fullText,
            chunks,
            thinkingBlocks,
            toolCalls,
            error: data.error,
            durationMs: Date.now() - startTime,
          });
        }
      };

      const cleanup = () => {
        clearTimeout(timer);
        this.off('chat:chunk', onChunk);
        this.off('chat:done', onDone);
        this.off('chat:error', onError);
      };

      this.on('chat:chunk', onChunk);
      this.on('chat:done', onDone);
      this.on('chat:error', onError);

      try {
        await this.chatSend({ ...payload, id: streamId });
      } catch (err) {
        cleanup();
        reject(err);
      }
    });
  }
}
