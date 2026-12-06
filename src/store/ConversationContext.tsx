import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { Conversation, ChatMessage, SidebarBlockType, ProcessingStep, CodeBlock } from '../types';
import { Attachment } from '../components/AttachmentInput';
import { forkConversation } from '../api/conversation/fork';
import { conversationToObsidian } from '../api/conversation/serializer';
import { loadConversationsFromVault, saveConversationToVault, deleteConversationFromVault, isVaultConnected } from '../api/vault';

export interface ConversationContextType {
  conversations: Conversation[];
  activeConversationId: string | null;
  activeConversation: Conversation | null;
  createConversation: (modelId?: string, provider?: string) => string;
  setActiveConversation: (id: string | null) => void;
  deleteConversation: (id: string) => void;
  clearAllConversations: () => void;
  clearConversationMessages: (id: string) => void;
  togglePinConversation: (id: string) => void;
  duplicateConversation: (id: string) => void;
  renameConversation: (id: string, newTitle: string) => void;
  branchConversation: (messageId: string) => void;
  searchConversation: (query: string) => string[];
  addMessage: (conversationId: string, message: ChatMessage) => void;
  updateMessage: (conversationId: string, messageId: string, updates: Partial<ChatMessage>) => void;
  exportConversationMarkdown: (id: string) => string | null;
  exportConversationObsidian: (id: string) => string | null;
  exportConversationsAsJson: () => { conversations: Conversation[] };
  importConversationsFromJson: (incoming: Conversation[]) => void;
  toggleMemoryEnabled: (id: string) => void;
  copyMessageToClipboard: (content: string) => Promise<void>;
  setMessageSidebarActiveBlock: (messageId: string, block: SidebarBlockType) => void;
  setConversations: React.Dispatch<React.SetStateAction<Conversation[]>>;
  updateMessageThinking: (messageId: string, content: string, isStreaming?: boolean) => void;
  updateMessageProcessing: (messageId: string, steps: ProcessingStep[]) => void;
  updateMessageCoding: (messageId: string, blocks: CodeBlock[]) => void;
  reloadVaultConversations: () => Promise<void>;
  isVaultSyncing: boolean;
}

const ConversationContext = createContext<ConversationContextType | null>(null);

export function ConversationProvider({ children, initialConversations }: { children: React.ReactNode; initialConversations?: Conversation[] }) {
  const [conversations, setConversations] = useState<Conversation[]>(() => {
    if (initialConversations && initialConversations.length > 0) return initialConversations;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const saved = localStorage.getItem('slime_conversations');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            return parsed;
          }
        }
      }
    } catch (e) {
      console.warn('[ConversationContext] Failed to load cached conversations from localStorage:', e);
    }
    return [];
  });

  const [activeConversationId, setActiveConversationId] = useState<string | null>(() => {
    if (conversations.length > 0) return conversations[0].id;
    return null;
  });

  const [isVaultSyncing, setIsVaultSyncing] = useState(false);

  const activeConversation = conversations.find(c => c.id === activeConversationId) || null;

  // Debounced persistence to localStorage (avoiding serialization during streaming)
  useEffect(() => {
    const isAnyStreaming = conversations.some(c => c.messages.some(m => m.isStreaming));
    if (isAnyStreaming) return;

    const timer = setTimeout(() => {
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          const clean = conversations.map(c => ({
            ...c,
            messages: c.messages.map(m => ({ ...m, isStreaming: false })),
          }));
          localStorage.setItem('slime_conversations', JSON.stringify(clean));
        }
      } catch (e) {
        console.warn('[ConversationContext] Failed to persist conversations to localStorage:', e);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [conversations]);

  // Load / Reload conversations from Obsidian vault or IndexedDB fallback
  const reloadVaultConversations = useCallback(async () => {
    setIsVaultSyncing(true);
    try {
      const vaultConvs = await loadConversationsFromVault();
      if (vaultConvs && vaultConvs.length > 0) {
        setConversations(prev => {
          const map = new Map<string, Conversation>();
          // Existing in-memory
          prev.forEach(c => map.set(c.id, c));
          // Merge vault conversations (vault version or newer timestamp wins)
          vaultConvs.forEach(c => {
            const existing = map.get(c.id);
            if (!existing || (c.updatedAt || 0) >= (existing.updatedAt || 0)) {
              map.set(c.id, c);
            }
          });
          const merged = Array.from(map.values()).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
          return merged;
        });

        // Set active conversation if none selected
        setActiveConversationId(curr => curr || vaultConvs[0]?.id || null);
      }
    } catch (err) {
      console.warn('[ConversationContext] Failed to load conversations from vault:', err);
    } finally {
      setIsVaultSyncing(false);
    }
  }, []);

  // Auto-sync on mount, window focus, and vault change events
  useEffect(() => {
    reloadVaultConversations();

    const handleFocus = () => {
      reloadVaultConversations();
    };
    const handleVaultChanged = () => {
      reloadVaultConversations();
    };

    window.addEventListener('focus', handleFocus);
    window.addEventListener('slime:vault-changed', handleVaultChanged);
    return () => {
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('slime:vault-changed', handleVaultChanged);
    };
  }, [reloadVaultConversations]);

  const createConversation = useCallback((modelId?: string, provider?: string): string => {
    const id = `conv-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const newConv: Conversation = {
      id,
      title: 'New Conversation',
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      modelId: modelId || '',
      provider: (provider || 'ollama') as any,
      isPinned: false,
    };
    setConversations(prev => [newConv, ...prev]);
    setActiveConversationId(id);

    // Save to vault if connected
    if (isVaultConnected()) {
      saveConversationToVault(newConv).catch(console.error);
    }

    return id;
  }, []);

  const setActiveConversation = useCallback((id: string | null) => {
    setActiveConversationId(id);
  }, []);

  const deleteConversation = useCallback((id: string) => {
    const target = conversations.find(c => c.id === id);
    setConversations(prev => prev.filter(c => c.id !== id));
    if (activeConversationId === id) {
      setActiveConversationId(conversations.find(c => c.id !== id)?.id || null);
    }
    // The local state is immediate, but the vault copy (and trash) must be
    // removed too, otherwise the conversation comes back on reload/sync.
    if (target && isVaultConnected()) {
      deleteConversationFromVault(target).catch(console.error);
    }
  }, [activeConversationId, conversations]);

  const clearAllConversations = useCallback(() => {
    if (isVaultConnected()) {
      conversations.forEach(c => deleteConversationFromVault(c).catch(console.error));
    }
    setConversations([]);
    setActiveConversationId(null);
  }, [conversations]);

  const clearConversationMessages = useCallback((id: string) => {
    setConversations(prev => prev.map(c => {
      if (c.id !== id) return c;
      const updated = { ...c, messages: [], updatedAt: Date.now() };
      if (isVaultConnected()) {
        saveConversationToVault(updated).catch(console.error);
      }
      return updated;
    }));
  }, []);

  const togglePinConversation = useCallback((id: string) => {
    setConversations(prev => prev.map(c => {
      if (c.id !== id) return c;
      const updated = { ...c, isPinned: !c.isPinned };
      if (isVaultConnected()) {
        saveConversationToVault(updated).catch(console.error);
      }
      return updated;
    }));
  }, []);

  const duplicateConversation = useCallback((id: string) => {
    const original = conversations.find(c => c.id === id);
    if (!original) return;
    const newId = `conv-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const duplicate: Conversation = {
      ...original,
      id: newId,
      title: `${original.title} (Copy)`,
      messages: [...original.messages],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    setConversations(prev => [duplicate, ...prev]);
    if (isVaultConnected()) {
      saveConversationToVault(duplicate).catch(console.error);
    }
  }, [conversations]);

  const renameConversation = useCallback((id: string, newTitle: string) => {
    setConversations(prev => prev.map(c => {
      if (c.id !== id) return c;
      const updated = { ...c, title: newTitle, updatedAt: Date.now() };
      if (isVaultConnected()) {
        saveConversationToVault(updated).catch(console.error);
      }
      return updated;
    }));
  }, []);

  const branchConversation = useCallback((messageId: string) => {
    const parent = conversations.find(c => c.messages.some(m => m.id === messageId));
    if (!parent) return;
    const newId = `conv-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const branchNumber =
      conversations.filter(c => c.parentId === parent.id).length + 1;
    const branched = forkConversation(parent, messageId, { newId, branchNumber });
    if (!branched) return;
    setConversations(prev => [branched, ...prev]);
    setActiveConversationId(newId);
    if (isVaultConnected()) {
      saveConversationToVault(branched).catch(console.error);
    }
  }, [conversations]);

  const searchConversation = useCallback((query: string): string[] => {
    const results: string[] = [];
    conversations.forEach(c => {
      c.messages.forEach(m => {
        if (m.content.toLowerCase().includes(query.toLowerCase())) {
          results.push(`${c.title}: ${m.content.slice(0, 100)}...`);
        }
      });
    });
    return results;
  }, [conversations]);

  const addMessage = useCallback((conversationId: string, message: ChatMessage) => {
    setConversations(prev => prev.map(c => {
      if (c.id !== conversationId) return c;
      const updated = { ...c, messages: [...c.messages, message], updatedAt: Date.now() };
      if (isVaultConnected() && !message.isStreaming) {
        saveConversationToVault(updated).catch(console.error);
      }
      return updated;
    }));
  }, []);

  const updateMessage = useCallback((conversationId: string, messageId: string, updates: Partial<ChatMessage>) => {
    setConversations(prev => prev.map(c => {
      if (c.id !== conversationId) return c;
      const updated = {
        ...c,
        messages: c.messages.map(m => m.id === messageId ? { ...m, ...updates } : m),
        updatedAt: Date.now(),
      };
      if (isVaultConnected() && updates.isStreaming === false) {
        saveConversationToVault(updated).catch(console.error);
      }
      return updated;
    }));
  }, []);

  const exportConversationMarkdown = useCallback((id: string): string | null => {
    const conv = conversations.find(c => c.id === id);
    if (!conv) return null;
    let content = `# ${conv.title}\n\n`;
    content += `Created: ${new Date(conv.createdAt).toLocaleString()}\n\n`;
    for (const msg of conv.messages) {
      const role = msg.role === 'user' ? '**You**' : '**Assistant**';
      content += `${role}:\n${msg.content}\n\n---\n\n`;
    }
    return content;
  }, [conversations]);

  const exportConversationObsidian = useCallback((id: string): string | null => {
    const conv = conversations.find(c => c.id === id);
    if (!conv) return null;
    return conversationToObsidian(conv);
  }, [conversations]);

  const exportConversationsAsJson = useCallback((): { conversations: Conversation[] } => {
    return {
      conversations: conversations.map(c => ({
        ...c,
        messages: c.messages.map(m => ({ ...m, isStreaming: false })),
      })),
    };
  }, [conversations]);

  const importConversationsFromJson = useCallback((incoming: Conversation[]) => {
    if (!incoming || incoming.length === 0) return;
    setConversations(prev => {
      const existingIds = new Set(prev.map(c => c.id));
      const fresh = incoming.filter(c => !existingIds.has(c.id));
      const merged = [...fresh, ...prev];
      if (isVaultConnected()) {
        fresh.forEach(c => saveConversationToVault(c).catch(console.error));
      }
      return merged;
    });
  }, []);

  const toggleMemoryEnabled = useCallback((id: string) => {
    setConversations(prev => prev.map(c => {
      if (c.id !== id) return c;
      const updated = { ...c, memoryEnabled: !c.memoryEnabled, updatedAt: Date.now() };
      if (isVaultConnected()) {
        saveConversationToVault(updated).catch(console.error);
      }
      return updated;
    }));
  }, []);

  const copyMessageToClipboard = useCallback(async (content: string) => {
    try {
      await navigator.clipboard.writeText(content);
    } catch (err) {
      console.error('Failed to copy message to clipboard:', err);
    }
  }, []);

  const setMessageSidebarActiveBlock = useCallback((messageId: string, block: SidebarBlockType) => {
    setConversations(prev => prev.map(conv => ({
      ...conv,
      messages: conv.messages.map(msg => {
        if (msg.id !== messageId) return msg;
        return {
          ...msg,
          assistantSidebar: {
            ...(msg.assistantSidebar ?? { activeBlock: null }),
            activeBlock: block,
          },
        };
      }),
    })));
  }, []);

  const updateMessageThinking = useCallback((messageId: string, content: string, isStreaming?: boolean) => {
    setConversations(prev => prev.map(conv => ({
      ...conv,
      messages: conv.messages.map(msg => {
        if (msg.id !== messageId) return msg;
        const existing = msg.assistantSidebar;
        return {
          ...msg,
          assistantSidebar: {
            ...(existing ?? { activeBlock: 'thinking' as SidebarBlockType }),
            activeBlock: 'thinking' as SidebarBlockType,
            thinking: { content, isStreaming: isStreaming ?? false, timestamp: Date.now() },
          },
        };
      }),
    })));
  }, []);

  const updateMessageProcessing = useCallback((messageId: string, steps: ProcessingStep[]) => {
    setConversations(prev => prev.map(conv => ({
      ...conv,
      messages: conv.messages.map(msg => {
        if (msg.id !== messageId) return msg;
        const existing = msg.assistantSidebar;
        return {
          ...msg,
          assistantSidebar: {
            ...(existing ?? { activeBlock: 'processing' as SidebarBlockType }),
            activeBlock: 'processing' as SidebarBlockType,
            processing: { steps, timestamp: Date.now() },
          },
        };
      }),
    })));
  }, []);

  const updateMessageCoding = useCallback((messageId: string, blocks: CodeBlock[]) => {
    setConversations(prev => prev.map(conv => ({
      ...conv,
      messages: conv.messages.map(msg => {
        if (msg.id !== messageId) return msg;
        const existing = msg.assistantSidebar;
        return {
          ...msg,
          assistantSidebar: {
            ...(existing ?? { activeBlock: 'coding' as SidebarBlockType }),
            activeBlock: 'coding' as SidebarBlockType,
            coding: { blocks, timestamp: Date.now() },
          },
        };
      }),
    })));
  }, []);

  return (
    <ConversationContext.Provider value={{
      conversations,
      activeConversationId,
      activeConversation,
      createConversation,
      setActiveConversation,
      deleteConversation,
      clearAllConversations,
      clearConversationMessages,
      togglePinConversation,
      duplicateConversation,
      renameConversation,
      branchConversation,
      searchConversation,
      addMessage,
      updateMessage,
      exportConversationMarkdown,
      exportConversationObsidian,
      exportConversationsAsJson,
      importConversationsFromJson,
      toggleMemoryEnabled,
      copyMessageToClipboard,
      setMessageSidebarActiveBlock,
      setConversations,
      updateMessageThinking,
      updateMessageProcessing,
      updateMessageCoding,
      reloadVaultConversations,
      isVaultSyncing,
    }}>
      {children}
    </ConversationContext.Provider>
  );
}

export function useConversations() {
  const context = useContext(ConversationContext);
  if (!context) throw new Error('useConversations must be used within ConversationProvider');
  return context;
}