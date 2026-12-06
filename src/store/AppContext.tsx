/**
 * src/store/AppContext.tsx
 *
 * Backward-compatibility Facade for Slime-AI State Architecture.
 * Aggregates all domain slices (Providers, Settings, Vault, Tools, Chat, Loop)
 * into the legacy AppContextType shape with zero state duplication (<200 lines).
 */

import React, { createContext, useContext, useMemo, useState, useCallback } from 'react';
import {
  Provider, ProviderType, ModelInfo, Conversation, AppSettings,
  LoopConfig, LoopState, ProcessingStep, CodeBlock, SidebarBlockType,
  ToolLevel, ToolDefinition,
} from '../types';
import { Attachment } from '../components/AttachmentInput';
import { ModelMemory, UserMemory } from '../api/vault';
import { useProviders, type ProviderContextType } from './ProviderContext';
import { useSettings, type SettingsContextType } from './SettingsContext';
import { useVault, type VaultContextType } from './VaultContext';
import { useTools, type ToolContextType } from './ToolContext';
import { useConversations, type ConversationContextType } from './ConversationContext';
import { useChat, type ChatContextType } from './ChatContext';
import { useLoop, type LoopContextType } from './LoopContext';
import {
  TOOL_DEFINITIONS,
  AVAILABLE_TOOLS,
  getEnabledTools,
  executeToolWithSettings,
  cancelToolExecution,
  executeToolsParallel,
  handleToolExecution,
} from '../api/tools/toolDispatcher';
import { buildPrintDocument } from '../utils/printHtml';

export interface VaultState {
  vaultConnected: boolean;
  vaultName: string | null;
  lastSyncTime: number | null;
  isSyncing: boolean;
  isFallbackMode?: boolean;
}

export interface ToolSettingsState {
  enabledTools: Record<string, boolean>;
}

export interface ToolLevelsState {
  levels: Record<string, ToolLevel>;
}

export interface AppState {
  providers: Provider[];
  conversations: Conversation[];
  activeConversationId: string | null;
  activeModel: ModelInfo | null;
  settings: AppSettings;
  isLoading: boolean;
  error: string | null;
  isSidebarOpen: boolean;
  showSettings: boolean;
  vault: VaultState;
  modelMemories: ModelMemory[];
  userMemory: UserMemory | null;
  isExecutingTool: boolean;
  activeTools: string[];
  inputHistory: string[];
  inputHistoryIndex: number;
  searchQuery: string;
  searchResults: string[];
  toolSettings: ToolSettingsState;
  toolLevels: ToolLevelsState;
  loopState: LoopState | null;
  loopPaused: boolean;
  isCompareMode: boolean;
  compareModels: string[];
}

export interface AppContextType extends
  AppState,
  Omit<ProviderContextType, 'providers' | 'activeModel'>,
  Omit<SettingsContextType, 'settings' | 'isSidebarOpen' | 'showSettings' | 'isCompareMode' | 'compareModels' | 'isLoading' | 'error' | 'pendingWebSearch' | 'inputHistory' | 'inputHistoryIndex'>,
  Omit<VaultContextType, 'vault' | 'modelMemories' | 'userMemory' | 'updateModelMemory'>,
  Omit<ToolContextType, 'toolSettings' | 'toolLevels' | 'toolRules' | 'isExecutingTool' | 'activeTools' | 'toolApprovalState' | 'executeTool' | 'cancelExecution'>,
  Omit<ConversationContextType, 'conversations' | 'activeConversationId' | 'activeConversation' | 'searchConversation'>,
  Omit<ChatContextType, 'isStreaming' | 'isLoading' | 'statusText' | 'pendingApproval' | 'handleToolApprove' | 'handleToolDeny'>,
  Omit<LoopContextType, 'loopState' | 'loopPaused'> {
  updateModelMemory: (modelId: string, provider: ProviderType, context: string) => Promise<void>;
  searchConversation: (query: string) => void;
  exportConversation: (id: string, format: 'markdown' | 'pdf') => Promise<void>;
  importData: (data: string) => Promise<void>;
  exportAllData: () => Promise<string>;
}

export type { ToolDefinition };
export {
  TOOL_DEFINITIONS, AVAILABLE_TOOLS, getEnabledTools,
  executeToolWithSettings, cancelToolExecution, executeToolsParallel, handleToolExecution,
};

const AppContext = createContext<AppContextType | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const providers = useProviders();
  const settings = useSettings();
  const vault = useVault();
  const tools = useTools();
  const convs = useConversations();
  const chat = useChat();
  const loop = useLoop();

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<string[]>([]);

  const searchConversation = useCallback((query: string) => {
    setSearchQuery(query);
    const conv = convs.conversations.find((c) => c.id === convs.activeConversationId);
    if (!conv || !query.trim()) {
      setSearchResults([]);
      return;
    }
    setSearchResults(conv.messages.filter((m) => m.content.toLowerCase().includes(query.toLowerCase())).map((m) => m.id));
  }, [convs.activeConversationId, convs.conversations]);

  const exportConversation = useCallback(async (id: string, format: 'markdown' | 'pdf') => {
    const conv = convs.conversations.find((c) => c.id === id);
    if (!conv) return;
    if (format === 'markdown') {
      const md = convs.exportConversationMarkdown ? convs.exportConversationMarkdown(id) : '';
      if (!md) return;
      const blob = new Blob([md], { type: 'text/markdown' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${conv.title.replace(/[^a-z0-9]/gi, '_')}.md`;
      a.click();
      URL.revokeObjectURL(url);
    } else {
      let content = `# ${conv.title}\n\n` + conv.messages.map((m) => `${m.role === 'user' ? 'You' : 'Assistant'}: ${m.content}`).join('\n\n');
      const printWindow = window.open('', '_blank');
      if (printWindow) {
        printWindow.document.write(buildPrintDocument(conv.title, content));
        printWindow.document.close();
        printWindow.print();
      }
    }
  }, [convs]);

  const importData = useCallback(async (data: string) => {
    try {
      const parsed = JSON.parse(data);
      if (parsed.conversations) convs.importConversationsFromJson(parsed.conversations);
      if (parsed.settings) settings.setSettings((prev) => ({ ...prev, ...parsed.settings }));
    } catch {
      settings.setError('Failed to import data');
    }
  }, [convs, settings]);

  const exportAllData = useCallback(async (): Promise<string> => {
    return JSON.stringify({ conversations: convs.exportConversationsAsJson().conversations, settings: settings.settings, exportedAt: Date.now() }, null, 2);
  }, [convs, settings.settings]);

  const value = useMemo<AppContextType>(() => ({
    ...providers,
    ...settings,
    ...vault,
    ...tools,
    ...convs,
    ...chat,
    ...loop,
    settings: settings.settings,
    isLoading: chat.isLoading || settings.isLoading,
    updateModelMemory: vault.updateModelMemory as (modelId: string, provider: ProviderType, context: string) => Promise<void>,
    searchQuery,
    searchResults,
    searchConversation,
    exportConversation,
    importData,
    exportAllData,
    executeToolWithSettings,
    cancelToolExecution,
    executeToolsParallel,
  }), [providers, settings, vault, tools, convs, chat, loop, searchQuery, searchResults, searchConversation, exportConversation, importData, exportAllData]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useAppContext(): AppContextType {
  const context = useContext(AppContext);
  if (!context) throw new Error('useAppContext must be used within AppProvider');
  return context;
}
