import React, { useState, useRef, useCallback, useMemo } from 'react';
import { useRag } from '../store/RagContext';
import { 
  Upload, 
  FileText, 
  Trash2, 
  Search, 
  FolderPlus, 
  X, 
  Loader2, 
  BookOpen, 
  Network, 
  LayoutGrid, 
  Info, 
  Sparkles,
  HelpCircle,
} from 'lucide-react';
import { KnowledgeGraph } from './KnowledgeGraph';
import type { GraphNode, GraphEdge, LayoutType } from './KnowledgeGraph';
import { NODE_SIZES } from './KnowledgeGraph';

interface RagPanelProps {
  onClose?: () => void;
}

/**
 * TF-IDF-style topic extraction from document filenames.
 * Collects all documents, computes word frequencies, and returns
 * the most distinctive keywords per document.
 */
const STOP_WORDS = new Set(['guide', 'intro', 'tutorial', 'document', 'file', 'from', 'with', 'the', 'this', 'that', 'and', 'for', 'how', 'what', 'new', 'about']);

let _allDocsCache: string[] = [];
let _wordDocCount = new Map<string, number>();

function buildCorpus(docs: { filename: string }[]) {
  _allDocsCache = docs.map((d) => d.filename);
  _wordDocCount = new Map();
  const seen = new Set<string>();
  for (const doc of docs) {
    seen.clear();
    const words = doc.filename.toLowerCase().replace(/[^a-z0-9\s]/g, '').split(/\s+/).filter((w) => w.length > 3 && !STOP_WORDS.has(w));
    for (const w of words) {
      if (!seen.has(w)) { seen.add(w); _wordDocCount.set(w, (_wordDocCount.get(w) ?? 0) + 1); }
    }
  }
}

function extractTopics(title: string): string[] {
  const N = Math.max(_allDocsCache.length, 1);
  const words = title.toLowerCase().replace(/[^a-z0-9\s]/g, '').split(/\s+/).filter((w) => w.length > 3 && !STOP_WORDS.has(w));
  const tfidf = words.map((w) => ({ word: w, score: (1 / N) * Math.log(N / (1 + (_wordDocCount.get(w) ?? 1))) }));
  tfidf.sort((a, b) => b.score - a.score);
  const unique = [...new Set(tfidf.map((t) => t.word))];
  return unique.slice(0, 2).map((w) => w.charAt(0).toUpperCase() + w.slice(1));
}

/** Jaccard similarity (0–1) between two strings' word sets. */
function jaccardWords(a: string, b: string): number {
  const wa = new Set(a.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2));
  const wb = new Set(b.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2));
  if (wa.size === 0 && wb.size === 0) return 0;
  let inter = 0;
  for (const w of wa) if (wb.has(w)) inter++;
  const union = wa.size + wb.size - inter;
  return union === 0 ? 0 : inter / union;
}

export function RagPanel({ onClose }: RagPanelProps) {
  const {
    documents,
    knowledgeBases,
    isProcessing,
    error,
    importDocument,
    removeDocument,
    createKnowledgeBase,
    deleteKnowledgeBase,
    search,
  } = useRag();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [showNewKb, setShowNewKb] = useState(false);
  const [kbName, setKbName] = useState('');
  const [kbDesc, setKbDesc] = useState('');
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{ content: string; score: number; source: string }[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  // View modes: 'graph' or 'list'
  const [viewMode, setViewMode] = useState<'graph' | 'list'>('graph');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [layout, setLayout] = useState<LayoutType>('force');

  // Handle multi-delete from graph
  const handleNodesDelete = useCallback(async (nodeIds: string[]) => {
    for (const id of nodeIds) {
      if (id.startsWith('t-') || id === 'core') continue;
      if (id.startsWith('topic-')) continue;
      const doc = documents.find((d) => d.id === id);
      if (doc) await removeDocument(doc.id);
    }
  }, [documents, removeDocument]);

  // ── File Ingestion ──────────────────────────────────────────────────

  const handleFiles = useCallback(async (files: FileList) => {
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (file.type.startsWith('text/') || file.name.endsWith('.md') || file.name.endsWith('.txt')) {
        await importDocument(file);
      }
    }
  }, [importDocument]);

  const onDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files.length > 0) {
      await handleFiles(e.dataTransfer.files);
    }
  }, [handleFiles]);

  const onDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(true);
  }, []);

  const onDragLeave = useCallback(() => setDragOver(false), []);

  const onFilePick = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      await handleFiles(e.target.files);
      e.target.value = '';
    }
  }, [handleFiles]);

  // ── Knowledge Base ─────────────────────────────────────────────────

  const handleCreateKb = useCallback(async () => {
    if (!kbName.trim()) return;
    const docIds = documents.map((d) => d.id);
    await createKnowledgeBase(kbName.trim(), kbDesc.trim(), docIds);
    setKbName('');
    setKbDesc('');
    setShowNewKb(false);
  }, [kbName, kbDesc, documents, createKnowledgeBase]);

  // ── Search ─────────────────────────────────────────────────────────

  const handleSearch = useCallback(async () => {
    if (!query.trim() || documents.length === 0) return;
    setIsSearching(true);
    try {
      const results = await search(query.trim(), { topK: 5, minScore: 0 });
      const docMap = new Map(documents.map((d) => [d.id, d.filename]));
      setSearchResults(
        results.map((r) => ({
          content: r.chunk.content.substring(0, 300),
          score: r.score,
          source: docMap.get(r.chunk.documentId) ?? 'unknown',
        })),
      );
    } finally {
      setIsSearching(false);
    }
  }, [query, documents, search]);

  // ── Graph Data Generation (pure computation, useMemo) ──────────────

  const { graphNodes, graphEdges } = useMemo((): { graphNodes: GraphNode[]; graphEdges: GraphEdge[] } => {
    const nodesList: GraphNode[] = [];
    const edgesList: GraphEdge[] = [];
    const addedTopics = new Set<string>();
    const hasNoDocs = documents.length === 0;

    // Build TF-IDF corpus for semantic topic extraction
    if (!hasNoDocs) {
      buildCorpus(documents);
    }

    // 1. Central Core Node
    nodesList.push({
      id: 'core',
      label: hasNoDocs ? 'Slime Hub' : 'Core Store',
      type: 'core',
      size: NODE_SIZES.core,
    });

    if (hasNoDocs) {
      // Tutorial Graph for empty state
      const tutorialKbs = [
        { id: 't-kb-1', name: 'Scraped Sites' },
        { id: 't-kb-2', name: 'User Notes' },
      ];

      const tutorialDocs = [
        { id: 't-doc-1', name: 'firecrawl_scrapes.md', kb: 't-kb-1', topics: ['Web Scraping', 'Firecrawl'] },
        { id: 't-doc-2', name: 'slime_cheatsheet.md', kb: 't-kb-2', topics: ['AI Guide', 'Slime-AI'] },
      ];

      tutorialKbs.forEach((kb) => {
        nodesList.push({ id: kb.id, label: kb.name, type: 'collection', size: NODE_SIZES.collection });
        edgesList.push({ source: 'core', target: kb.id });
      });

      tutorialDocs.forEach((doc) => {
        nodesList.push({ id: doc.id, label: doc.name, type: 'document', size: NODE_SIZES.document });
        edgesList.push({ source: doc.kb, target: doc.id });

        doc.topics.forEach((topic) => {
          const topicId = `topic-${topic.toLowerCase().replace(/\s+/g, '-')}`;
          if (!addedTopics.has(topicId)) {
            addedTopics.add(topicId);
            nodesList.push({ id: topicId, label: topic, type: 'topic', size: NODE_SIZES.topic });
          }
          edgesList.push({ source: doc.id, target: topicId });
        });
      });
    } else {
      // Real data: collections
      knowledgeBases.forEach((kb) => {
        nodesList.push({ id: kb.id, label: kb.name, type: 'collection', size: NODE_SIZES.collection });
        edgesList.push({ source: 'core', target: kb.id });
      });

      // Real documents
      documents.forEach((doc) => {
        const parentKbs = knowledgeBases.filter((kb) => kb.documentIds.includes(doc.id));
        nodesList.push({ id: doc.id, label: doc.filename, type: 'document', size: NODE_SIZES.document });

        if (parentKbs.length > 0) {
          parentKbs.forEach((kb) => {
            // Edge weight: similarity between doc filename and KB name (0.3–1.0)
            const w = 0.3 + 0.7 * jaccardWords(doc.filename, kb.name);
            edgesList.push({ source: kb.id, target: doc.id, weight: w });
          });
        } else {
          edgesList.push({ source: 'core', target: doc.id });
        }

        // Extract topics
        const topics = extractTopics(doc.filename);
        topics.forEach((topicName) => {
          const topicId = `topic-${topicName.toLowerCase().replace(/\s+/g, '-')}`;
          if (!addedTopics.has(topicId)) {
            addedTopics.add(topicId);
            nodesList.push({ id: topicId, label: topicName, type: 'topic', size: NODE_SIZES.topic });
          }
          // Document→topic weight: how distinctive the topic is for this document
          // (lower document frequency → higher weight, since it's more unique)
          const N = Math.max(documents.length, 1);
          const df = _wordDocCount.get(topicName.toLowerCase()) ?? 1;
          const distinctiveness = Math.log(N / df) / Math.log(N + 1);
          edgesList.push({ source: doc.id, target: topicId, weight: 0.4 + 0.6 * distinctiveness });
        });
      });
    }

    return { graphNodes: nodesList, graphEdges: edgesList };
  }, [documents, knowledgeBases]);

  // Inspector Details
  const getSelectedNodeDetails = () => {
    if (!selectedNodeId) return null;
    const node = graphNodes.find(n => n.id === selectedNodeId);
    if (!node) return null;

    const isTutorial = node.id.startsWith('t-');

    if (node.type === 'core') {
      return {
        title: node.label,
        type: 'Knowledge Base Root',
        badgeColor: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400',
        desc: 'The central intelligence core connected to all your stored document collections and ingested web crawls.',
        meta: [
          `Total Collections: ${knowledgeBases.length}`,
          `Total Documents: ${documents.length}`,
        ]
      };
    }

    if (node.type === 'collection') {
      const kb = knowledgeBases.find(k => k.id === node.id);
      return {
        title: node.label,
        type: 'Collection / Folder',
        badgeColor: 'bg-cyan-500/10 border-cyan-500/30 text-cyan-400',
        desc: kb?.description || 'A grouping of related documents for focused RAG matching.',
        meta: [
          `Document Count: ${isTutorial ? 1 : (kb?.documentIds.length || 0)}`,
        ],
        onDelete: !isTutorial ? () => deleteKnowledgeBase(node.id) : undefined
      };
    }

    if (node.type === 'document') {
      const doc = documents.find(d => d.id === node.id);
      return {
        title: node.label,
        type: 'Scraped Document',
        badgeColor: 'bg-violet-500/10 border-violet-500/30 text-violet-400',
        desc: doc ? `Processed at ${new Date(doc.importedAt).toLocaleDateString()}` : 'A text document scraped from the web, fully chunked and parsed into the semantic store.',
        meta: [
          `Size: ${isTutorial ? '12.4 KB' : doc ? `${(doc.size / 1024).toFixed(1)} KB` : 'N/A'}`,
          `Chunks: ${isTutorial ? '5 chunks' : doc?.chunkCount || 0}`,
          `Status: Auto-Ingested & Synced`
        ],
        onDelete: !isTutorial && doc ? () => removeDocument(doc.id) : undefined
      };
    }

    if (node.type === 'topic') {
      return {
        title: node.label,
        type: 'Semantic Topic Node',
        badgeColor: 'bg-amber-500/10 border-amber-500/30 text-amber-400',
        desc: 'An evolved concept extracted automatically from your document titles and contents to help map semantic relationships.',
        meta: [
          'Relationship strength: 100%'
        ]
      };
    }

    return null;
  };

  const activeNodeDetails = getSelectedNodeDetails();

  return (
    <div className="h-full flex flex-col p-4 gap-4 overflow-y-auto" style={{ background: 'transparent' }}>
      
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-dark-600/30 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-cyan-500/10 border border-cyan-500/20">
            <Network className="w-5 h-5 text-cyan-400" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-white font-sans tracking-wide">Knowledge Base</h2>
            <p className="text-xs text-dark-500 mt-0.5">Explore collections and scraped data connections</p>
          </div>
        </div>

        {/* View Switches & Close */}
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <div className="flex bg-dark-900/60 rounded-lg p-1 border border-dark-700/60">
            <button
              onClick={() => setViewMode('graph')}
              className={`flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-semibold uppercase tracking-wider transition-all cursor-pointer ${
                viewMode === 'graph'
                  ? 'bg-cyan-500/10 border border-cyan-500/30 text-cyan-400 font-bold shadow-sm'
                  : 'text-dark-400 hover:text-white'
              }`}
            >
              <Network size={13} />
              Graph View
            </button>
            <button
              onClick={() => setViewMode('list')}
              className={`flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-semibold uppercase tracking-wider transition-all cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-cyan-500/10 border border-cyan-500/30 text-cyan-400 font-bold shadow-sm'
                  : 'text-dark-400 hover:text-white'
              }`}
            >
              <LayoutGrid size={13} />
              List View
            </button>
          </div>

          {onClose && (
            <button onClick={onClose} className="p-2 rounded-lg bg-dark-850 hover:bg-dark-800 text-dark-400 hover:text-white btn-press ml-auto sm:ml-0">
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {/* Main View Grid */}
      {viewMode === 'graph' ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 flex-1">
          
          {/* Left Column - KnowledgeGraph Component */}
          <div className="lg:col-span-2 flex flex-col min-h-[400px] relative group">
            {/* Layout switcher bar */}
            <div className="absolute top-14 left-3 z-10 flex gap-1">
              {(['force', 'radial', 'cluster', 'grid'] as LayoutType[]).map((l) => (
                <button key={l} onClick={() => setLayout(l)}
                  className={`px-2 py-0.5 rounded text-[9px] font-mono font-semibold uppercase tracking-wider border transition-all cursor-pointer ${
                    layout === l ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-400' : 'bg-dark-900/60 border-dark-700/50 text-dark-500 hover:text-dark-300'
                  }`}>{l}</button>
              ))}
            </div>

            <KnowledgeGraph
              nodes={graphNodes}
              edges={graphEdges}
              selectedNodeId={selectedNodeId}
              onNodeSelect={(id) => setSelectedNodeId(id)}
              onNodeDelete={(id) => removeDocument(id)}
              onNodesDelete={handleNodesDelete}
              className="flex-1 rounded-2xl border border-dark-700/30"
              layout={layout}
            />

            {/* Empty / Tutorial banner overlay */}
            {documents.length === 0 && (
              <div className="absolute bottom-16 left-3 z-10 flex items-center gap-2 max-w-sm px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-300 backdrop-blur-sm animate-fade-in shadow-lg pointer-events-none">
                <Sparkles size={16} className="shrink-0 text-amber-400" />
                <p className="text-[11px] leading-relaxed">
                  No crawls scraped yet. Showing a <span className="font-semibold text-white">tutorial network</span>. Start crawling inside the Web Scraper to grow your active graph!
                </p>
              </div>
            )}

            {/* Legend overlay */}
            <div className="absolute top-3 left-3 z-10 flex gap-1.5 flex-wrap pointer-events-none">
              <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-[9px] text-emerald-400 font-medium font-mono">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" /> Core
              </span>
              <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-cyan-500/10 border border-cyan-500/20 text-[9px] text-cyan-400 font-medium font-mono">
                <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" /> Collections
              </span>
              <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-500/10 border border-violet-500/20 text-[9px] text-violet-400 font-medium font-mono">
                <span className="w-1.5 h-1.5 rounded-full bg-violet-400" /> Docs
              </span>
              <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/20 text-[9px] text-amber-400 font-medium font-mono">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400" /> Topics
              </span>
            </div>
          </div>

          {/* Right Column - HUD Inspector Panel */}
          <div className="flex flex-col gap-4">
            
            {/* Inspector HUD Card */}
            <div className="bg-dark-850/40 border border-dark-700/30 p-5 rounded-2xl flex flex-col gap-3 backdrop-blur-md relative overflow-hidden">
              <div className="absolute top-0 right-0 w-24 h-24 bg-cyan-500/5 rounded-full blur-2xl pointer-events-none" />

              <div className="flex items-center gap-1.5 text-xs text-dark-400 uppercase tracking-wider font-semibold">
                <Info size={14} className="text-cyan-400" />
                <span>Node Inspector</span>
              </div>

              {activeNodeDetails ? (
                <div className="space-y-4 animate-fade-in">
                  <div className="space-y-1">
                    <span className={`px-2 py-0.5 text-[10px] uppercase tracking-wider font-bold rounded border ${activeNodeDetails.badgeColor}`}>
                      {activeNodeDetails.type}
                    </span>
                    <h4 className="text-base font-bold text-white tracking-tight mt-1">{activeNodeDetails.title}</h4>
                  </div>

                  <p className="text-xs text-dark-300 leading-relaxed font-sans">{activeNodeDetails.desc}</p>

                  {/* Metadata connections */}
                  <div className="space-y-1.5 pt-2 border-t border-dark-750 font-mono text-[11px] text-dark-400">
                    {activeNodeDetails.meta.map((line, i) => (
                      <div key={i} className="flex justify-between">
                        <span>{line.split(': ')[0]}:</span>
                        <span className="text-slate-200 font-semibold">{line.split(': ')[1]}</span>
                      </div>
                    ))}
                  </div>

                  {activeNodeDetails.onDelete && (
                    <button
                      onClick={activeNodeDetails.onDelete}
                      className="w-full py-2 bg-red-500/10 border border-red-500/25 hover:bg-red-500/20 text-red-400 hover:text-red-300 font-semibold text-xs rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Trash2 size={13} />
                      Remove from Knowledge Base
                    </button>
                  )}
                </div>
              ) : (
                <div className="py-8 text-center space-y-2">
                  <HelpCircle className="w-10 h-10 mx-auto text-dark-600 animate-pulse" />
                  <p className="text-xs text-dark-400 leading-normal">
                    Select any bubble in the floating graph to inspect its connections, files, and meta details.
                  </p>
                </div>
              )}
            </div>

            {/* Quick Upload HUD panel */}
            <div
              onDrop={onDrop}
              onDragOver={onDragOver}
              onDragLeave={onDragLeave}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-2xl p-6 text-center cursor-pointer transition-all flex flex-col items-center justify-center gap-2 ${
                dragOver
                  ? 'border-cyan-400 bg-cyan-500/10'
                  : 'border-dark-600 hover:border-dark-500 bg-dark-850/20 hover:bg-dark-850/40'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".txt,.md,.json,.csv,.js,.ts,.py,.html,.css"
                multiple
                className="hidden"
                onChange={onFilePick}
              />
              <Upload className="w-7 h-7 text-dark-500 group-hover:scale-110 transition-transform" />
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-dark-300">
                  {isProcessing ? 'Processing Chunks...' : 'Add Documents to Graph'}
                </p>
                <p className="text-[10px] text-dark-500">Drop files or click to import</p>
              </div>
            </div>

          </div>
        </div>
      ) : (
        // ── Polished List View Mode ──
        <div className="space-y-6 animate-fade-in" style={{ animationDuration: '150ms' }}>
          
          {/* Upload Zone */}
          <div
            onDrop={onDrop}
            onDragOver={onDragOver}
            onDragLeave={onDragLeave}
            onClick={() => fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-all ${
              dragOver
                ? 'border-cyan-400 bg-cyan-500/10'
                : 'border-dark-700 hover:border-dark-500 bg-dark-850/30 hover:bg-dark-850/50'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.md,.json,.csv,.js,.ts,.py,.html,.css"
              multiple
              className="hidden"
              onChange={onFilePick}
            />
            <Upload className="w-8 h-8 mx-auto mb-3 text-cyan-500 group-hover:scale-110 transition-transform" />
            <p className="text-sm font-semibold text-dark-200">
              {isProcessing ? (
                <span className="flex items-center justify-center gap-2 text-cyan-400">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Ingesting Chunks & Vectorizing...
                </span>
              ) : (
                'Drop text files here or click to browse'
              )}
            </p>
            <p className="text-xs text-dark-500 mt-1.5 font-mono">Accepts: .txt .md .json .csv .js .ts .py .html</p>
          </div>

          {/* Search bar */}
          {documents.length > 0 && (
            <div className="flex gap-2">
              <div className="relative flex-1">
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                  placeholder="Semantic query matching..."
                  className="w-full pl-10 pr-3 py-2 bg-dark-900/50 border border-dark-700 rounded-xl text-sm text-white placeholder-dark-500 focus:outline-none focus:border-cyan-500/50 transition-colors"
                />
                <Search className="absolute left-3.5 top-2.5 w-4 h-4 text-dark-500" />
              </div>
              <button
                onClick={handleSearch}
                disabled={isSearching || !query.trim()}
                className="px-4 py-2 bg-cyan-600/80 hover:bg-cyan-500 disabled:opacity-40 rounded-xl transition-colors cursor-pointer flex items-center justify-center gap-1.5 text-xs font-bold text-white uppercase tracking-wider shadow-md"
              >
                {isSearching ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <Search className="w-3.5 h-3.5" />
                    Query
                  </>
                )}
              </button>
            </div>
          )}

          {/* Search Results */}
          {searchResults.length > 0 && (
            <div className="flex flex-col gap-2 bg-dark-900/40 border border-dark-800 p-4 rounded-2xl">
              <h3 className="text-xs font-bold text-cyan-400 uppercase tracking-wider flex items-center gap-1.5">
                <Sparkles size={13} />
                Semantic Matches ({searchResults.length})
              </h3>
              <div className="flex flex-col gap-3 mt-2">
                {searchResults.map((r, i) => (
                  <div key={i} className="p-3.5 bg-dark-850/50 border border-dark-750/50 rounded-xl space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-violet-400 font-semibold font-mono flex items-center gap-1">
                        <FileText size={12} />
                        {r.source}
                      </span>
                      <span className="text-[10px] px-2 py-0.5 font-bold font-mono rounded bg-cyan-950 text-cyan-400 border border-cyan-800/30">
                        {(r.score * 100).toFixed(0)}% Match
                      </span>
                    </div>
                    <p className="text-xs text-dark-300 leading-relaxed font-sans">{r.content}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Documents & Collections Side-by-Side */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            
            {/* Documents List */}
            <div className="flex flex-col gap-2.5">
              <h3 className="text-xs font-bold text-dark-400 uppercase tracking-wider">
                Ingested Documents ({documents.length})
              </h3>
              {documents.length === 0 ? (
                <p className="text-xs text-dark-500 italic py-4">No documents stored. Upload files or scrape pages to begin.</p>
              ) : (
                <div className="flex flex-col gap-2 max-h-[300px] overflow-y-auto pr-1">
                  {documents.map((doc) => (
                    <div
                      key={doc.id}
                      className="flex items-center gap-3 p-3 bg-dark-850/30 hover:bg-dark-850/60 border border-dark-700/50 rounded-xl group transition-all"
                    >
                      <div className="p-1.5 rounded bg-violet-500/10 border border-violet-500/20 text-violet-400 shrink-0">
                        <FileText className="w-3.5 h-3.5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-slate-200 truncate">{doc.filename}</p>
                        <p className="text-[10px] text-dark-500 font-mono mt-0.5">
                          {(doc.size / 1024).toFixed(1)} KB · {doc.chunkCount} chunks
                        </p>
                      </div>
                      <button
                        onClick={() => removeDocument(doc.id)}
                        className="p-1.5 text-dark-500 hover:text-red-400 hover:bg-red-500/10 rounded-lg opacity-0 group-hover:opacity-100 transition-all cursor-pointer"
                        title="Remove document"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Collections List */}
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-dark-400 uppercase tracking-wider">
                  Ingested Collections ({knowledgeBases.length})
                </h3>
                <button
                  onClick={() => setShowNewKb(!showNewKb)}
                  className="flex items-center gap-1 text-[11px] font-bold text-cyan-400 hover:text-cyan-300 transition-colors cursor-pointer uppercase tracking-wider"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  New Hub
                </button>
              </div>

              {showNewKb && (
                <div className="p-4 bg-dark-850/60 border border-dark-600/50 rounded-2xl flex flex-col gap-3 animate-fade-in relative overflow-hidden">
                  <div className="space-y-1">
                    <span className="text-[10px] uppercase font-bold text-cyan-400 font-mono">Create Collection</span>
                    <h4 className="text-xs text-dark-400">Fuse all active documents into a focused knowledge bundle.</h4>
                  </div>
                  <input
                    value={kbName}
                    onChange={(e) => setKbName(e.target.value)}
                    placeholder="Collection name (e.g., Slime Research)"
                    className="px-3 py-2 bg-dark-900/50 border border-dark-700 rounded-xl text-xs text-white placeholder-dark-550 focus:outline-none focus:border-cyan-500/50"
                  />
                  <input
                    value={kbDesc}
                    onChange={(e) => setKbDesc(e.target.value)}
                    placeholder="Short description (optional)"
                    className="px-3 py-2 bg-dark-900/50 border border-dark-700 rounded-xl text-xs text-white placeholder-dark-550 focus:outline-none focus:border-cyan-500/50"
                  />
                  <div className="flex gap-2 mt-1">
                    <button
                      onClick={handleCreateKb}
                      disabled={!kbName.trim() || documents.length === 0}
                      className="flex-1 py-2 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-xs font-bold text-white rounded-xl transition-colors cursor-pointer uppercase tracking-wider"
                    >
                      Fuse Collection
                    </button>
                    <button
                      onClick={() => setShowNewKb(false)}
                      className="px-3 py-2 bg-dark-700 hover:bg-dark-650 text-xs font-bold text-dark-300 rounded-xl transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {knowledgeBases.length === 0 ? (
                <p className="text-xs text-dark-500 italic py-4">No collections fused yet. Click "New Hub" to bundle your active files.</p>
              ) : (
                <div className="flex flex-col gap-2 max-h-[300px] overflow-y-auto pr-1">
                  {knowledgeBases.map((kb) => (
                    <div
                      key={kb.id}
                      className="flex items-center gap-3 p-3 bg-dark-850/30 hover:bg-dark-850/60 border border-dark-700/50 rounded-xl group transition-all"
                    >
                      <div className="p-1.5 rounded bg-cyan-500/10 border border-cyan-500/20 text-cyan-400 shrink-0">
                        <BookOpen className="w-3.5 h-3.5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-slate-200 truncate">{kb.name}</p>
                        <p className="text-[10px] text-dark-500 mt-0.5 truncate">
                          {kb.description || 'No description'} · {kb.documentIds.length} documents
                        </p>
                      </div>
                      <button
                        onClick={() => deleteKnowledgeBase(kb.id)}
                        className="p-1.5 text-dark-500 hover:text-red-400 hover:bg-red-500/10 rounded-lg opacity-0 group-hover:opacity-100 transition-all cursor-pointer"
                        title="Delete collection"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

          </div>

        </div>
      )}
    </div>
  );
}
