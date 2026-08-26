/**
 * Type definitions for E2E Test Harness, Mock Servers, and IPC Bridge.
 */

export type ProviderType =
  | 'ollama'
  | 'lmstudio'
  | 'openrouter'
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'grok'
  | 'omniroute'
  | 'nvidia'
  | 'custom';

export type SidebarBlockType = 'thinking' | 'processing' | 'coding';

export interface ToolCallDefinition {
  id?: string;
  type?: string;
  function: {
    name: string;
    arguments: string;
  };
}

export interface AssistantSidebarData {
  activeBlock: SidebarBlockType;
  thinking?: { content: string };
  processing?: { stage: string; progress: number };
  coding?: { language: string; code: string };
}

export interface AttachmentItem {
  type: 'image' | 'file' | 'audio' | 'video';
  name: string;
  url: string;
  mimeType?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'tool' | 'model';
  content: string;
  model?: string;
  provider?: ProviderType;
  timestamp: number;
  toolCalls?: ToolCallDefinition[];
  toolCallId?: string;
  assistantSidebar?: AssistantSidebarData;
  compareResponses?: {
    left?: { model: string; content: string };
    right?: { model: string; content: string };
  };
  attachments?: AttachmentItem[];
}

export interface Conversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
  modelId: string;
  provider: ProviderType;
  modelIds?: string[];
  parentId?: string;
  forkPointMessageId?: string;
  branchDepth?: number;
  memoryEnabled?: boolean;
  ragKnowledgeBaseId?: string;
  agentSteps?: Array<{ step: number; tool: string; status: string }>;
  sidebarData?: Record<string, unknown>;
}

export interface ModelInfo {
  id: string;
  name: string;
  provider: ProviderType;
  parameters?: string;
  capabilities?: {
    text: boolean;
    image: boolean;
    audio: boolean;
    video: boolean;
    fileUpload: boolean;
    maxContextTokens?: number;
    maxOutputTokens?: number;
  };
}

export interface IpcRequest<T = unknown> {
  id: number | string;
  channel: string;
  payload?: T;
}

export interface IpcResponse<T = unknown> {
  id: number | string;
  success: boolean;
  result?: T;
  error?: string | null;
}

export interface IpcEvent<T = unknown> {
  event: string;
  payload: T;
}

export interface MockServerOptions {
  port?: number;
  host?: string;
  type?: 'node' | 'python';
  chunkDelayMs?: number;
}

export interface MockLlmStats {
  totalRequests: number;
  activeStreams: number;
  completedStreams: number;
  abortedStreams: number;
  requestsByEndpoint: Record<string, number>;
}

export interface MockScraperStats {
  totalRequests: number;
  scrapesCompleted: number;
  searchesCompleted: number;
  errorsEmitted: number;
}

export interface ScraperStatusResult {
  running: boolean;
  port: number;
  url?: string;
  pid?: number;
  error?: string;
}
