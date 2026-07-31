import { streamChatCompletion } from '../../src/api/providers';
import type { ChatMessage, ProviderType } from '../../src/types';

export interface ChatRequest {
  provider: ProviderType;
  baseUrl: string;
  modelId: string;
  messages: ChatMessage[];
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
  apiKey?: string;
}

export interface ChatUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface ChatHandlers {
  onChunk: (text: string) => void;
  onDone: (usage?: ChatUsage) => void;
  onError: (error: string) => void;
}

/**
 * Thin adapter that drives the shared LLM seam (`streamChatCompletion`) from
 * the Electron main process. Keeps the renderer free of any provider/network
 * knowledge — it only speaks IPC.
 */
export async function runChat(req: ChatRequest, handlers: ChatHandlers): Promise<void> {
  await streamChatCompletion(
    req.provider,
    req.baseUrl,
    req.modelId,
    req.messages,
    req.systemPrompt,
    req.temperature,
    req.maxTokens,
    req.apiKey,
    {
      onChunk: handlers.onChunk,
      onComplete: handlers.onDone,
      onError: handlers.onError,
    },
  );
}
