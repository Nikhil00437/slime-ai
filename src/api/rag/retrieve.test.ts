/**
 * Tests for per-conversation RAG retrieval.
 *
 * `searchKnowledgeBaseChunks` scopes retrieval to one knowledge base's
 * documents; `buildRagContext` formats the top chunks into the context
 * block injected into the LLM system prompt.
 */
import { describe, it, expect } from 'vitest';
import { MockEmbedder } from './embedding';
import { searchKnowledgeBaseChunks, buildRagContext } from './retrieve';
import type { KnowledgeBase, DocumentChunk } from '../../types/rag';

const embedder = new MockEmbedder(128);

const kb: KnowledgeBase = {
  id: 'kb-1',
  name: 'Docs KB',
  description: '',
  documentIds: ['doc-a', 'doc-b'],
  createdAt: 0,
  updatedAt: 0,
};

const chunks: DocumentChunk[] = [
  { id: 'a-0', documentId: 'doc-a', content: 'The slime economy runs on photosynthesis.', index: 0 },
  { id: 'a-1', documentId: 'doc-a', content: 'Photosynthesis converts light into slime biomass.', index: 1 },
  { id: 'b-0', documentId: 'doc-b', content: 'Vaults are the on-disk home of chat history.', index: 0 },
  // Not part of any KB document — must never be retrieved.
  { id: 'x-0', documentId: 'doc-x', content: 'Intruder content that is not attached.', index: 0 },
];

describe('searchKnowledgeBaseChunks', () => {
  it('returns [] for a missing knowledge base', async () => {
    expect(await searchKnowledgeBaseChunks(null, chunks, 'photosynthesis', embedder)).toEqual([]);
  });

  it('returns [] when the knowledge base has no documents', async () => {
    const emptyKb: KnowledgeBase = { ...kb, documentIds: [] };
    expect(await searchKnowledgeBaseChunks(emptyKb, chunks, 'photosynthesis', embedder)).toEqual([]);
  });

  it('returns [] when no chunks belong to the knowledge base', async () => {
    const orphanKb: KnowledgeBase = { ...kb, documentIds: ['doc-zzz'] };
    expect(await searchKnowledgeBaseChunks(orphanKb, chunks, 'photosynthesis', embedder)).toEqual([]);
  });

  it('only retrieves chunks from the knowledge base documents', async () => {
    const results = await searchKnowledgeBaseChunks(kb, chunks, 'photosynthesis', embedder, { minScore: -1 });
    const docIds = new Set(results.map((r) => r.chunk.documentId));
    expect(docIds).toEqual(new Set(['doc-a', 'doc-b']));
    expect(results.some((r) => r.chunk.documentId === 'doc-x')).toBe(false);
  });

  it('honors the topK option', async () => {
    const results = await searchKnowledgeBaseChunks(kb, chunks, 'photosynthesis', embedder, { minScore: -1, topK: 1 });
    expect(results).toHaveLength(1);
  });
});

describe('buildRagContext', () => {
  it('returns null when retrieval finds nothing', async () => {
    expect(await buildRagContext(null, chunks, 'photosynthesis', embedder)).toBeNull();
    const emptyKb: KnowledgeBase = { ...kb, documentIds: [] };
    expect(await buildRagContext(emptyKb, chunks, 'photosynthesis', embedder)).toBeNull();
  });

  it('formats the context block with the kb name and source markers', async () => {
    const block = await buildRagContext(kb, chunks, 'photosynthesis', embedder, { minScore: -1, topK: 2 });
    expect(block).not.toBeNull();
    expect(block).toContain('Docs KB');
    expect(block).toContain('[RAG CONTEXT');
    expect(block).toContain('doc-a');
  });

  it('flattens newlines inside chunk content', async () => {
    const multiLineChunks: DocumentChunk[] = [
      { id: 'a-0', documentId: 'doc-a', content: 'Line one.\n\nLine two.', index: 0 },
    ];
    const block = await buildRagContext(kb, multiLineChunks, 'line', embedder, { minScore: -1 });
    expect(block).not.toBeNull();
    expect(block).toContain('Line one. Line two.');
    expect(block).not.toContain('Line one.\n\nLine two.');
  });
});
