/**
 * Per-conversation RAG retrieval.
 *
 * A conversation can attach a KnowledgeBase; on each turn the orchestrator
 * retrieves the top chunks for the user's message and injects them into
 * the system prompt. This module owns the retrieval + formatting; the
 * RagContext adapter feeds it store data.
 */
import type { KnowledgeBase, DocumentChunk, ChunkResult, RagSearchOptions } from '../../types/rag';
import { Embedder, findClosestChunks } from './embedding';

/**
 * Retrieve the top chunks of a knowledge base for a query, scoped to
 * the KB's attached documents. Returns [] for missing/empty KBs.
 */
export async function searchKnowledgeBaseChunks(
  kb: KnowledgeBase | null,
  allChunks: DocumentChunk[],
  query: string,
  embedder: Embedder,
  options?: Partial<RagSearchOptions>,
): Promise<ChunkResult[]> {
  if (!kb || kb.documentIds.length === 0) return [];
  const kbChunks = allChunks.filter((c) => kb.documentIds.includes(c.documentId));
  if (kbChunks.length === 0) return [];
  return findClosestChunks(query, kbChunks, embedder, options);
}

/**
 * Build the RAG context block injected into the system prompt, or null
 * when retrieval found nothing (the turn proceeds without RAG).
 */
export async function buildRagContext(
  kb: KnowledgeBase | null,
  allChunks: DocumentChunk[],
  query: string,
  embedder: Embedder,
  options?: Partial<RagSearchOptions>,
): Promise<string | null> {
  const results = await searchKnowledgeBaseChunks(kb, allChunks, query, embedder, options);
  if (results.length === 0) return null;
  const lines = results.map((r) =>
    `[${r.chunk.documentId} | chunk ${r.chunk.index}] ${r.chunk.content.replace(/\n+/g, ' ')}`,
  );
  return `\n\n[RAG CONTEXT — attached knowledge base "${kb!.name}"; cite these sources when answering]\n${lines.join('\n')}`;
}
