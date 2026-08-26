/**
 * src/store/MemoryContext.tsx
 *
 * Domain Slice for Perpetual Memory, Working Memory Buffer,
 * Automated Extraction, and Conservative Audit Safeguards.
 */

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { MemoryEntry, MemoryCategory } from '../types';
import { recordSlimeEvent } from '../utils/slimeProgress';
import {
  loadMemory,
  saveMemoryEntry,
  deleteMemoryEntry,
  searchMemory,
  getWorkingMemory,
  addToWorkingMemory,
  markImportant,
  removeFromWorkingMemory,
  clearWorkingMemory,
  setWorkingMemorySettings,
  WorkingMemoryState,
  WorkingMemoryItem,
  getContextWindow,
  searchWorkingMemory,
} from '../api/memory';
import { extractAndStore, ExtractOutcome, ChatMessageLike, LlmCaller } from '../api/memory/extract';
import { auditMemories, AuditOutcome } from '../api/memory/audit';
import { createMemoryStore } from '../api/memory/store';

export interface MemoryContextType {
  // Perpetual Memory State
  durableMemories: MemoryEntry[];
  isLoadingMemories: boolean;
  filterCategory: MemoryCategory | 'all';
  searchQuery: string;
  searchResults: MemoryEntry[];
  lastExtractOutcome: ExtractOutcome | null;
  lastAuditOutcome: AuditOutcome | null;
  isExtracting: boolean;
  isAuditing: boolean;

  // Perpetual Memory Operations
  loadMemories: (category?: MemoryCategory) => Promise<void>;
  addMemory: (content: string, category?: MemoryCategory, chatId?: string) => Promise<MemoryEntry>;
  updateMemory: (id: string, updates: Partial<MemoryEntry>) => Promise<void>;
  deleteMemory: (id: string) => Promise<void>;
  clearMemories: (category?: MemoryCategory) => Promise<void>;
  searchMemories: (query: string, maxResults?: number) => Promise<MemoryEntry[]>;
  setFilterCategory: (category: MemoryCategory | 'all') => void;
  setSearchQuery: (query: string) => void;

  // Automated Pipelines & Safeguards
  triggerMemoryExtraction: (messages: readonly ChatMessageLike[], llmCaller?: LlmCaller) => Promise<ExtractOutcome>;
  triggerMemoryAudit: (llmCaller?: LlmCaller, force?: boolean) => Promise<AuditOutcome>;
  runAuditSafeguard: (llmCaller?: LlmCaller) => Promise<AuditOutcome>;

  // Working Memory State & Operations (Zero-Polling)
  workingMemory: WorkingMemoryState;
  addWorkingMemoryItem: (content: string, important?: boolean) => void;
  markWorkingMemoryImportant: (id: string) => void;
  removeWorkingMemoryItem: (id: string) => void;
  clearWorkingMemoryState: () => void;
  updateWorkingMemorySettings: (settings: Partial<WorkingMemoryState>) => void;
  searchWorkingMemoryItems: (query: string) => WorkingMemoryItem[];
  getWorkingMemoryContext: () => { context: string; tokenCount: number; remaining: number };
}

const MemoryContext = createContext<MemoryContextType | null>(null);

export function MemoryProvider({ children }: { children: React.ReactNode }) {
  const [durableMemories, setDurableMemories] = useState<MemoryEntry[]>([]);
  const [isLoadingMemories, setIsLoadingMemories] = useState(true);
  const [filterCategory, setFilterCategory] = useState<MemoryCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<MemoryEntry[]>([]);
  const [isExtracting, setIsExtracting] = useState(false);
  const [isAuditing, setIsAuditing] = useState(false);
  const [lastExtractOutcome, setLastExtractOutcome] = useState<ExtractOutcome | null>(null);
  const [lastAuditOutcome, setLastAuditOutcome] = useState<AuditOutcome | null>(null);

  // Reactive Working Memory state (mirrors api/memory.ts without polling)
  const [workingMemory, setWorkingMemory] = useState<WorkingMemoryState>(() => getWorkingMemory());

  // Load perpetual memories on mount
  const loadMemories = useCallback(async (category?: MemoryCategory) => {
    setIsLoadingMemories(true);
    try {
      const entries = await loadMemory(category);
      setDurableMemories(entries);
    } catch (err) {
      console.error('[MemoryContext] Failed to load memories:', err);
    } finally {
      setIsLoadingMemories(false);
    }
  }, []);

  useEffect(() => {
    loadMemories();
  }, [loadMemories]);

  // Search perpetual memories when query changes
  useEffect(() => {
    if (!searchQuery.trim()) {
      setSearchResults([]);
      return;
    }
    let cancelled = false;
    searchMemory(searchQuery, 10).then((results) => {
      if (!cancelled) setSearchResults(results);
    });
    return () => {
      cancelled = true;
    };
  }, [searchQuery]);

  // Add a new memory entry
  const addMemory = useCallback(
    async (
      content: string,
      category: MemoryCategory = 'periodically',
      chatId?: string
    ): Promise<MemoryEntry> => {
      const entry: MemoryEntry = {
        id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        content: content.trim(),
        category,
        createdAt: Date.now(),
        lastAccessed: Date.now(),
        chatId,
      };
      await saveMemoryEntry(entry);
      setDurableMemories((prev) => [entry, ...prev.filter((e) => e.id !== entry.id)]);
      // Crystallizing vault knowledge advances the "Forge Vault Memory" quest.
      recordSlimeEvent('memory_saved');
      return entry;
    },
    []
  );

  // Update an existing memory
  const updateMemory = useCallback(async (id: string, updates: Partial<MemoryEntry>) => {
    setDurableMemories((prev) => {
      const target = prev.find((e) => e.id === id);
      if (!target) return prev;
      const updated = { ...target, ...updates, lastAccessed: Date.now() };
      saveMemoryEntry(updated).catch(console.error);
      return prev.map((e) => (e.id === id ? updated : e));
    });
  }, []);

  // Delete a single memory
  const deleteMemory = useCallback(async (id: string) => {
    await deleteMemoryEntry(id);
    setDurableMemories((prev) => prev.filter((e) => e.id !== id));
  }, []);

  // Clear memories by category or all
  const clearMemories = useCallback(async (category?: MemoryCategory) => {
    const entries = await loadMemory(category);
    for (const e of entries) {
      await deleteMemoryEntry(e.id);
    }
    if (category) {
      setDurableMemories((prev) => prev.filter((e) => e.category !== category));
    } else {
      setDurableMemories([]);
    }
  }, []);

  // Search memories helper
  const searchMemories = useCallback(async (query: string, maxResults = 5): Promise<MemoryEntry[]> => {
    return searchMemory(query, maxResults);
  }, []);

  // Trigger automated extraction pipeline
  const triggerMemoryExtraction = useCallback(
    async (messages: readonly ChatMessageLike[], llmCaller?: LlmCaller): Promise<ExtractOutcome> => {
      setIsExtracting(true);
      try {
        const store = createMemoryStore('indexeddb');
        const caller: LlmCaller = llmCaller ?? (async () => '[]');
        const outcome = await extractAndStore(messages, {
          store,
          llm: caller,
          generateId: () => `mem-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
          now: () => Date.now(),
        });
        setLastExtractOutcome(outcome);
        if (outcome.added > 0) {
          await loadMemories();
        }
        return outcome;
      } finally {
        setIsExtracting(false);
      }
    },
    [loadMemories]
  );

  // Trigger conservative memory audit
  const triggerMemoryAudit = useCallback(
    async (llmCaller?: LlmCaller, force = false): Promise<AuditOutcome> => {
      setIsAuditing(true);
      try {
        const store = createMemoryStore('indexeddb');
        const caller: LlmCaller = llmCaller ?? (async () => '[]');
        const kv = {
          get: (k: string) => {
            try {
              return force ? null : localStorage.getItem(k);
            } catch {
              return null;
            }
          },
          set: (k: string, v: string) => {
            try {
              localStorage.setItem(k, v);
            } catch {
              // ignore
            }
          },
        };
        const outcome = await auditMemories({
          store,
          llm: caller,
          kv,
          generateId: () => `mem-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
          now: () => Date.now(),
        });
        setLastAuditOutcome(outcome);
        if (!outcome.skipped && !outcome.unsafe) {
          await loadMemories();
        }
        return outcome;
      } finally {
        setIsAuditing(false);
      }
    },
    [loadMemories]
  );

  // Run audit safeguard (forced audit pass)
  const runAuditSafeguard = useCallback(
    async (llmCaller?: LlmCaller): Promise<AuditOutcome> => {
      return triggerMemoryAudit(llmCaller, true);
    },
    [triggerMemoryAudit]
  );

  // ── Working Memory Actions (Reactive) ──
  const addWorkingMemoryItem = useCallback((content: string, important = false) => {
    addToWorkingMemory(content, important);
    setWorkingMemory({ ...getWorkingMemory() });
  }, []);

  const markWorkingMemoryImportant = useCallback((id: string) => {
    markImportant(id);
    setWorkingMemory({ ...getWorkingMemory() });
  }, []);

  const removeWorkingMemoryItem = useCallback((id: string) => {
    removeFromWorkingMemory(id);
    setWorkingMemory({ ...getWorkingMemory() });
  }, []);

  const clearWorkingMemoryState = useCallback(() => {
    clearWorkingMemory();
    setWorkingMemory({ ...getWorkingMemory() });
  }, []);

  const updateWorkingMemorySettings = useCallback((settings: Partial<WorkingMemoryState>) => {
    setWorkingMemorySettings(settings);
    setWorkingMemory({ ...getWorkingMemory() });
  }, []);

  const searchWorkingMemoryItems = useCallback((query: string): WorkingMemoryItem[] => {
    return searchWorkingMemory(query);
  }, []);

  const getWorkingMemoryContext = useCallback(() => {
    return getContextWindow();
  }, []);

  return (
    <MemoryContext.Provider
      value={{
        durableMemories,
        isLoadingMemories,
        filterCategory,
        searchQuery,
        searchResults,
        lastExtractOutcome,
        lastAuditOutcome,
        isExtracting,
        isAuditing,
        loadMemories,
        addMemory,
        updateMemory,
        deleteMemory,
        clearMemories,
        searchMemories,
        setFilterCategory,
        setSearchQuery,
        triggerMemoryExtraction,
        triggerMemoryAudit,
        runAuditSafeguard,
        workingMemory,
        addWorkingMemoryItem,
        markWorkingMemoryImportant,
        removeWorkingMemoryItem,
        clearWorkingMemoryState,
        updateWorkingMemorySettings,
        searchWorkingMemoryItems,
        getWorkingMemoryContext,
      }}
    >
      {children}
    </MemoryContext.Provider>
  );
}

export function useMemory(): MemoryContextType {
  const context = useContext(MemoryContext);
  if (!context) {
    throw new Error('useMemory must be used within a MemoryProvider');
  }
  return context;
}
