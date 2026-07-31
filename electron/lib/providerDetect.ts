import {
  detectOllamaModels,
  detectLMStudioModels,
  detectOpenRouterModels,
  detectOpenAIModels,
  detectAnthropicModels,
  detectGeminiModels,
  detectGrokModels,
} from '../../src/api/providers';
import type { ModelInfo, ProviderType } from '../../src/types';

/**
 * Maps a provider id to the correct model-detection seam from the shared
 * `providers.ts` module. Keeps the Electron IPC layer free of provider
 * branching. Returns `[]` for unknown providers instead of throwing.
 */
export async function detectProviderModels(
  provider: string,
  baseUrl: string,
  apiKey?: string,
): Promise<ModelInfo[]> {
  switch (provider as ProviderType) {
    case 'ollama':
      return detectOllamaModels(baseUrl);
    case 'lmstudio':
      return detectLMStudioModels(baseUrl);
    case 'openrouter':
      return detectOpenRouterModels(apiKey ?? '');
    case 'openai':
      return detectOpenAIModels(apiKey ?? '');
    case 'anthropic':
      return detectAnthropicModels(apiKey ?? '');
    case 'gemini':
      return detectGeminiModels(apiKey ?? '');
    case 'grok':
      return detectGrokModels(apiKey ?? '');
    default:
      return [];
  }
}
