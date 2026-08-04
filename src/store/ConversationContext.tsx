import React, { createContext, useContext, useState, useCallback } from 'react';
import { Conversation, ChatMessage, SidebarBlockType, ProcessingStep, CodeBlock } from '../types';
import { Attachment } from '../components/AttachmentInput';
import { forkConversation } from '../api/conversation/fork';
import { conversationToObsidian } from '../api/conversation/serializer';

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
  /**
   * Render a single conversation as a Markdown string. Returns `null`
   * when no conversation with the given id exists. The caller is
   * responsible for any file-download/Blob wiring.
   */
  exportConversationMarkdown: (id: string) => string | null;
  /**
   * Render a single conversation as an Obsidian-compatible Markdown
   * note (wikilink images, Slime markers stripped). Returns `null`
   * when no conversation with the given id exists.
   */
  exportConversationObsidian: (id: string) => string | null;
  /**
   * Serialise the current conversations list (with streaming flags
   * cleared) into a plain JSON-serialisable shape. Used for the
   * "Export all" data-dump.
   */
  exportConversationsAsJson: () => { conversations: Conversation[] };
  /**
   * Append conversations that are not already present (by id). The
   * caller is responsible for parsing the JSON and for any merge of
   * settings — this method only touches the conversation list.
   */
  importConversationsFromJson: (incoming: Conversation[]) => void;
  /**
   * Toggle the per-conversation "memory enabled" flag. Bumps
   * `updatedAt` so persistence (Vault) re-writes the conversation.
   */
  toggleMemoryEnabled: (id: string) => void;
  /**
   * Best-effort clipboard write. Swallows the error so callers
   * don't need a try/catch — they just want the copy button to
   * feel responsive even when the browser denies clipboard access.
   */
  copyMessageToClipboard: (content: string) => Promise<void>;
  /**
   * Set the per-message `activeBlock` on a conversation's
   * `assistantSidebar`. Used by the Block State Machine to
   * surface thinking/processing/coding panels in the right
   * sidebar. Walks all conversations and messages, applying only
   * to the matching messageId.
   */
  setMessageSidebarActiveBlock: (messageId: string, block: SidebarBlockType) => void;
  /**
   * Raw setter for the conversations list. Exposed so the
   * chat-orchestrator (and consumers that don't yet have a
   * purpose-built reducer action) can stream-patch many fields at
   * once. New code should prefer the specific mutators above.
   */
  setConversations: React.Dispatch<React.SetStateAction<Conversation[]>>;
  /**
   * Append streaming thinking content to a single message. Used
   * by the chat orchestrator while the model is reasoning. Creates
   * the `assistantSidebar` if the message doesn't have one yet.
   */
  updateMessageThinking: (messageId: string, content: string, isStreaming?: boolean) => void;
  /**
   * Replace the list of processing steps (multi-step tool calls)
   * on a single message.
   */
  updateMessageProcessing: (messageId: string, steps: ProcessingStep[]) => void;
  /**
   * Replace the list of code blocks on a single message.
   */
  updateMessageCoding: (messageId: string, blocks: CodeBlock[]) => void;
}

const ConversationContext = createContext<ConversationContextType | null>(null);

export function ConversationProvider({ children, initialConversations }: { children: React.ReactNode; initialConversations?: Conversation[] }) {
  const [conversations, setConversations] = useState<Conversation[]>(initialConversations || []);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);

  const activeConversation = conversations.find(c => c.id === activeConversationId) || null;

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
    return id;
  }, []);

  const setActiveConversation = useCallback((id: string | null) => {
    setActiveConversationId(id);
  }, []);

  const deleteConversation = useCallback((id: string) => {
    setConversations(prev => prev.filter(c => c.id !== id));
    if (activeConversationId === id) {
      setActiveConversationId(conversations.find(c => c.id !== id)?.id || null);
    }
  }, [activeConversationId, conversations]);

  const clearAllConversations = useCallback(() => {
    setConversations([]);
    setActiveConversationId(null);
  }, []);

  const clearConversationMessages = useCallback((id: string) => {
    setConversations(prev => prev.map(c => c.id === id ? { ...c, messages: [], updatedAt: Date.now() } : c));
  }, []);

  const togglePinConversation = useCallback((id: string) => {
    setConversations(prev => prev.map(c => c.id === id ? { ...c, isPinned: !c.isPinned } : c));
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
  }, [conversations]);

  const renameConversation = useCallback((id: string, newTitle: string) => {
    setConversations(prev => prev.map(c => c.id === id ? { ...c, title: newTitle, updatedAt: Date.now() } : c));
  }, []);

  const branchConversation = useCallback((messageId: string) => {
    const parent = conversations.find(c => c.messages.some(m => m.id === messageId));
    if (!parent) return;
    const newId = `conv-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    // Number among the parent's existing forks so sibling titles dedupe.
    const branchNumber =
      conversations.filter(c => c.parentId === parent.id).length + 1;
    const branched = forkConversation(parent, messageId, { newId, branchNumber });
    if (!branched) return;
    setConversations(prev => [branched, ...prev]);
    setActiveConversationId(newId);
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
    setConversations(prev => prev.map(c => 
      c.id === conversationId 
        ? { ...c, messages: [...c.messages, message], updatedAt: Date.now() } 
        : c
    ));
  }, []);

  const updateMessage = useCallback((conversationId: string, messageId: string, updates: Partial<ChatMessage>) => {
    setConversations(prev => prev.map(c =>
      c.id === conversationId
        ? { ...c, messages: c.messages.map(m => m.id === messageId ? { ...m, ...updates } : m), updatedAt: Date.now() }
        : c
    ));
  }, []);

  /**
   * Build a Markdown rendering of a single conversation. Returns
   * `null` when the id is unknown. Pure: no IO, no state mutation.
   */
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

  /**
   * Obsidian export of a single conversation. Pure: no IO.
   */
  const exportConversationObsidian = useCallback((id: string): string | null => {
    const conv = conversations.find(c => c.id === id);
    if (!conv) return null;
    return conversationToObsidian(conv);
  }, [conversations]);

  /**
   * Serialise the conversations list for the full-data export. Clears
   * `isStreaming` on every message because the consumer of the export
   * is not the same tab that was streaming.
   */
  const exportConversationsAsJson = useCallback((): { conversations: Conversation[] } => {
    return {
      conversations: conversations.map(c => ({
        ...c,
        messages: c.messages.map(m => ({ ...m, isStreaming: false })),
      })),
    };
  }, [conversations]);

  /**
   * Append conversations whose id is not already in the list. Used by
   * the data-import flow. No file IO; the caller parses the JSON.
   */
  const importConversationsFromJson = useCallback((incoming: Conversation[]) => {
    if (!incoming || incoming.length === 0) return;
    setConversations(prev => {
      const existingIds = new Set(prev.map(c => c.id));
      const fresh = incoming.filter(c => !existingIds.has(c.id));
      return [...fresh, ...prev];
    });
  }, []);

  const toggleMemoryEnabled = useCallback((id: string) => {
    setConversations(prev => prev.map(c => {
      if (c.id !== id) return c;
      return { ...c, memoryEnabled: !c.memoryEnabled, updatedAt: Date.now() };
    }));
  }, []);

  const copyMessageToClipboard = useCallback(async (content: string) => {
    try {
      await navigator.clipboard.writeText(content);
    } catch (err) {
      // Best-effort: the caller's copy button should still feel
      // responsive even when the browser denies clipboard access.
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