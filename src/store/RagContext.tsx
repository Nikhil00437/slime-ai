/**
 * RAG Context Provider
 *
 * Manages document ingestion, chunking, storage, and semantic search
 * for Retrieval-Augmented Generation within Slime-AI.
 */

import React, { createContext, useContext, useState, useCallback, useRef, useEffect } from 'react';
import { RagDocument, KnowledgeBase, ChunkResult, RagSearchOptions } from '../types/rag';
import { createRagStore, RagStore, RagStoreSnapshot, snapshotStore, restoreSnapshot } from '../api/rag/store';
import { chunkText } from '../api/rag/chunker';
import { Embedder, MockEmbedder, findClosestChunks } from '../api/rag/embedding';
import { buildRagContext } from '../api/rag/retrieve';

// ─── Context Type ─────────────────────────────────────────────────────────

export interface RagContextType {
  documents: RagDocument[];
  knowledgeBases: KnowledgeBase[];
  isProcessing: boolean;
  error: string | null;

  importDocument: (file: File) => Promise<void>;
  importText: (filename: string, content: string) => Promise<void>;
  removeDocument: (id: string) => Promise<void>;
  /** One-click ingest: import scraped pages from the vault into RAG. */
  ingestScrapesToRag: () => Promise<number>;

  createKnowledgeBase: (name: string, description: string, documentIds: string[]) => Promise<void>;
  deleteKnowledgeBase: (id: string) => Promise<void>;

  search: (query: string, options?: Partial<RagSearchOptions>) => Promise<ChunkResult[]>;
  /**
   * Retrieve the top chunks of an attached knowledge base and format
   * them into the RAG context block for the system prompt. Returns
   * null when the KB is missing/empty or nothing matches.
   */
  retrieveKnowledgeBase: (kbId: string, query: string, options?: Partial<RagSearchOptions>) => Promise<string | null>;
  /** Full store snapshot for vault backup. */
  snapshotBackup: () => Promise<RagStoreSnapshot>;
  /** Restore the store from a backup snapshot. */
  restoreBackup: (snapshot: RagStoreSnapshot) => Promise<void>;
}

const RagContext = createContext<RagContextType | null>(null);

// ─── Helpers ──────────────────────────────────────────────────────────────

let _idCounter = 0;
function generateId(): string {
  _idCounter++;
  return `rag-${Date.now()}-${_idCounter}`;
}

// ─── Provider ─────────────────────────────────────────────────────────────

interface RagProviderProps {
  children: React.ReactNode;
  /** For testing: inject a store and embedder */
  _store?: RagStore;
  _embedder?: Embedder;
}

export function RagProvider({ children, _store, _embedder }: RagProviderProps) {
  const storeRef = useRef<RagStore>(_store ?? createRagStore('memory'));
  const [documents, setDocuments] = useState<RagDocument[]>([]);
  const [knowledgeBases, setKnowledgeBases] = useState<KnowledgeBase[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isRestored, setIsRestored] = useState(false);

  const embedderRef = useRef<Embedder>(_embedder ?? new MockEmbedder(128));

  // ── Refresh state from store ─────────────────────────────────────────

  const refreshDocuments = useCallback(async () => {
    const docs = await storeRef.current.listDocuments();
    setDocuments(docs);
  }, []);

  const refreshKnowledgeBases = useCallback(async () => {
    const kbs = await storeRef.current.listKnowledgeBases();
    setKnowledgeBases(kbs);
  }, []);

  // Restore snapshot on mount
  useEffect(() => {
    const restore = async () => {
      try {
        const saved = localStorage.getItem('slime_ai_rag_store');
        if (saved) {
          const snapshot = JSON.parse(saved);
          const { restoreSnapshot } = await import('../api/rag/store');
          await restoreSnapshot(storeRef.current, snapshot);
          await refreshDocuments();
          await refreshKnowledgeBases();
        }
      } catch (err) {
        console.error('Failed to restore RAG store snapshot:', err);
      } finally {
        setIsRestored(true);
      }
    };
    restore();
  }, [refreshDocuments, refreshKnowledgeBases]);

  // Save snapshot on changes
  useEffect(() => {
    if (!isRestored) return;
    const save = async () => {
      try {
        const { snapshotStore } = await import('../api/rag/store');
        const snapshot = await snapshotStore(storeRef.current);
        localStorage.setItem('slime_ai_rag_store', JSON.stringify(snapshot));
      } catch (err) {
        console.error('Failed to save RAG store snapshot:', err);
      }
    };
    save();
  }, [documents, knowledgeBases, isRestored]);

  // ── Import text ──────────────────────────────────────────────────────

  const importText = useCallback(async (filename: string, content: string): Promise<void> => {
    setIsProcessing(true);
    setError(null);

    try {
      const rawChunks = chunkText(content);
      const docId = generateId();

      const doc: RagDocument = {
        id: docId,
        filename,
        content,
        mimeType: 'text/plain',
        size: content.length,
        importedAt: Date.now(),
        chunkCount: rawChunks.length,
      };

      const chunks = rawChunks.map((text, index) => ({
        id: `${docId}-chunk-${index}`,
        documentId: docId,
        content: text,
        index,
      }));

      await storeRef.current.addDocument(doc, chunks);
      await refreshDocuments();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Import failed';
      setError(message);
    } finally {
      setIsProcessing(false);
    }
  }, [refreshDocuments]);

  // ── Import file ──────────────────────────────────────────────────────

  const importDocument = useCallback(async (file: File): Promise<void> => {
    const text = await file.text();
    await importText(file.name, text);
  }, [importText]);

  // ── Remove document ──────────────────────────────────────────────────

  const removeDocument = useCallback(async (id: string): Promise<void> => {
    await storeRef.current.deleteDocument(id);
    await refreshDocuments();
  }, [refreshDocuments]);

  // ── Knowledge bases ──────────────────────────────────────────────────

  const createKnowledgeBase = useCallback(async (
    name: string,
    description: string,
    documentIds: string[],
  ): Promise<void> => {
    const kb: KnowledgeBase = {
      id: generateId(),
      name,
      description,
      documentIds,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await storeRef.current.createKnowledgeBase(kb);
    await refreshKnowledgeBases();
  }, [refreshKnowledgeBases]);

  const deleteKnowledgeBase = useCallback(async (id: string): Promise<void> => {
    await storeRef.current.deleteKnowledgeBase(id);
    await refreshKnowledgeBases();
  }, [refreshKnowledgeBases]);

  // ── Search ───────────────────────────────────────────────────────────

  const search = useCallback(async (
    query: string,
    options?: Partial<RagSearchOptions>,
  ): Promise<ChunkResult[]> => {
    const allChunks = await storeRef.current.getAllChunks();
    if (allChunks.length === 0) {
      return [];
    }

    return findClosestChunks(query, allChunks, embedderRef.current, options);
  }, []);

  // ── Per-conversation retrieval ─────────────────────────────────────

  const retrieveKnowledgeBase = useCallback(async (
    kbId: string,
    query: string,
    options?: Partial<RagSearchOptions>,
  ): Promise<string | null> => {
    const kb = await storeRef.current.getKnowledgeBase(kbId);
    if (!kb) return null;
    const allChunks = await storeRef.current.getAllChunks();
    return buildRagContext(kb, allChunks, query, embedderRef.current, options);
  }, []);

  // ── Scrape ingest (manifest-driven, idempotent) ────────────────────

  const ingestScrapesToRag = useCallback(async (): Promise<number> => {
    try {
      const [
        { loadScrapedPagesFromVault, getScrapeManifest, markScrapesIngested },
      ] = await Promise.all([
        import('../api/vault'),
      ]);
      const [scrapedData, manifest] = await Promise.all([
        loadScrapedPagesFromVault(),
        getScrapeManifest(),
      ]);
      const ingested = new Set(manifest.ingested);
      const toIngest = scrapedData.filter((s) => !ingested.has(s.fileName));
      let count = 0;
      for (const batch of toIngest) {
        for (const page of batch.pages) {
          if (!page.content.trim()) continue;
          const safeName = `${batch.query.slice(0, 40)}_${page.title.slice(0, 40)}`.replace(/[^\w\s-]/g, '');
          await importText(`${safeName}.md`, page.content);
          count++;
        }
        await markScrapesIngested([batch.fileName]);
      }
      return count;
    } catch (err) {
      console.error('Failed to ingest scrapes into RAG:', err);
      setError(err instanceof Error ? err.message : 'Scrape ingest failed');
      return 0;
    }
  }, [importText]);

  // ── Backup / restore ────────────────────────────────────────────────

  const snapshotBackup = useCallback(async (): Promise<RagStoreSnapshot> => {
    return snapshotStore(storeRef.current);
  }, []);

  const restoreBackup = useCallback(async (snapshot: RagStoreSnapshot): Promise<void> => {
    await restoreSnapshot(storeRef.current, snapshot);
    await refreshDocuments();
    await refreshKnowledgeBases();
  }, [refreshDocuments, refreshKnowledgeBases]);

  // ── Render ───────────────────────────────────────────────────────────

  return (
    <RagContext.Provider value={{
      documents,
      knowledgeBases,
      isProcessing,
      error,
      importDocument,
      importText,
      removeDocument,
      ingestScrapesToRag,
      createKnowledgeBase,
      deleteKnowledgeBase,
      search,
      retrieveKnowledgeBase,
      snapshotBackup,
      restoreBackup,
    }}>
      {children}
    </RagContext.Provider>
  );
}

// ─── Hook ─────────────────────────────────────────────────────────────────

export function useRag(): RagContextType {
  const context = useContext(RagContext);
  if (!context) {
    throw new Error('useRag must be used within RagProvider');
  }
  return context;
}
