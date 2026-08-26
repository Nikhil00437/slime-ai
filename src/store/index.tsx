/**
 * src/store/index.tsx
 *
 * Root Composed Store Provider for Slime-AI.
 * Mounts all domain slices in strict Directed Acyclic Graph (DAG) hierarchy,
 * wrapping the legacy AppContext facade for 100% backward compatibility.
 */

import React from 'react';
import { ProviderProvider, useProviders, type ProviderContextType } from './ProviderContext';
import { ConversationProvider, useConversations, type ConversationContextType } from './ConversationContext';
import { SettingsProvider, useSettings, type SettingsContextType } from './SettingsContext';
import { VaultProvider, useVault, type VaultContextType } from './VaultContext';
import { ToolProvider, useTools, type ToolContextType } from './ToolContext';
import { MemoryProvider, useMemory, type MemoryContextType } from './MemoryContext';
import { RagProvider, useRag, type RagContextType } from './RagContext';
import { ChatProvider, useChat, type ChatContextType } from './ChatContext';
import { LoopProvider, useLoop, type LoopContextType } from './LoopContext';
import { AnalyticsProvider, useAnalytics, type AnalyticsContextType } from './AnalyticsContext';
import { ReminderProvider, useReminders, type ReminderContextType } from './ReminderContext';
import { AppProvider as LegacyAppProvider, useAppContext, type AppContextType } from './AppContext';
import { DEFAULT_PROVIDERS } from '../types';

export interface AppProviderProps {
  children: React.ReactNode;
}

/**
 * Root Composed Provider
 * Strict hierarchy DAG ensuring no circular dependencies:
 * 1. ProviderProvider (Leaf)
 * 2. ConversationProvider (Leaf)
 * 3. SettingsProvider (Leaf)
 * 4. VaultProvider (Leaf)
 * 5. ToolProvider (Leaf)
 * 6. MemoryProvider (Leaf)
 * 7. RagProvider (Leaf)
 * 8. ChatProvider (consumes Provider, Conversation, Settings, Vault, Tool, RAG)
 * 9. LoopProvider (State machine)
 * 10. AnalyticsProvider (consumes Conversation)
 * 11. ReminderProvider (Timer loop)
 * 12. LegacyAppProvider (Facade)
 */
export function AppProvider({ children }: AppProviderProps) {
  return (
    <ProviderProvider initialProviders={DEFAULT_PROVIDERS}>
      <ConversationProvider>
        <SettingsProvider>
          <VaultProvider>
            <ToolProvider>
              <MemoryProvider>
                <RagProvider>
                  <ChatProvider>
                    <LoopProvider>
                      <AnalyticsProvider>
                        <ReminderProvider>
                          <LegacyAppProvider>
                            {children}
                          </LegacyAppProvider>
                        </ReminderProvider>
                      </AnalyticsProvider>
                    </LoopProvider>
                  </ChatProvider>
                </RagProvider>
              </MemoryProvider>
            </ToolProvider>
          </VaultProvider>
        </SettingsProvider>
      </ConversationProvider>
    </ProviderProvider>
  );
}

// Re-export all domain providers and hooks
export {
  ProviderProvider,
  useProviders,
  ConversationProvider,
  useConversations,
  SettingsProvider,
  useSettings,
  VaultProvider,
  useVault,
  ToolProvider,
  useTools,
  MemoryProvider,
  useMemory,
  RagProvider,
  useRag,
  ChatProvider,
  useChat,
  LoopProvider,
  useLoop,
  AnalyticsProvider,
  useAnalytics,
  ReminderProvider,
  useReminders,
  LegacyAppProvider,
  useAppContext,
};

// Re-export all context types
export type {
  ProviderContextType,
  ConversationContextType,
  SettingsContextType,
  VaultContextType,
  ToolContextType,
  MemoryContextType,
  RagContextType,
  ChatContextType,
  LoopContextType,
  AnalyticsContextType,
  ReminderContextType,
  AppContextType,
};