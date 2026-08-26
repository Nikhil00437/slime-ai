import React, { useState } from 'react';
import { useMemory } from '../store/MemoryContext';
import { MemoryCategory, MemoryEntry } from '../types';
import { fingerprint } from '../api/memory/audit';
import { SlimeDoodle } from './art/SlimeDoodles';
import { VaultDoctor } from './VaultDoctor';
import {
  Brain,
  Trash2,
  Star,
  Search,
  X,
  Clock,
  BarChart3,
  Settings,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  Pencil,
  Check,
  Plus,
  Hash,
  Database,
  Layers,
  Sparkles,
  Loader2,
} from 'lucide-react';

export interface MemoryPanelProps {
  onClose?: () => void;
  isWorkbench?: boolean;
  variant?: 'workbench' | 'drawer';
}

type TabType = 'perpetual' | 'working' | 'audit';

const CATEGORY_BADGES: Record<
  MemoryCategory,
  { label: string; className: string; color: string }
> = {
  perpetually: {
    label: 'Perpetually',
    className: 'bg-purple-500/10 text-purple-400 border-purple-500/30',
    color: 'text-purple-400',
  },
  periodically: {
    label: 'Periodically',
    className: 'bg-blue-500/10 text-blue-400 border-blue-500/30',
    color: 'text-blue-400',
  },
  ephemerally: {
    label: 'Ephemerally',
    className: 'bg-dark-800 text-dark-300 border-dark-700',
    color: 'text-dark-400',
  },
};

export const MemoryPanel: React.FC<MemoryPanelProps> = ({
  onClose,
  isWorkbench = false,
  variant,
}) => {
  const isWorkbenchMode = variant === 'workbench' || isWorkbench;

  const {
    durableMemories,
    isLoadingMemories,
    filterCategory,
    setFilterCategory,
    searchQuery,
    setSearchQuery,
    searchResults,
    addMemory,
    updateMemory,
    deleteMemory,
    clearMemories,
    runAuditSafeguard,
    lastAuditOutcome,
    isAuditing,
    workingMemory,
    addWorkingMemoryItem,
    markWorkingMemoryImportant,
    removeWorkingMemoryItem,
    clearWorkingMemoryState,
    updateWorkingMemorySettings,
    getWorkingMemoryContext,
  } = useMemory();

  const [activeTab, setActiveTab] = useState<TabType>('perpetual');

  // Perpetual Memory state
  const [newContent, setNewContent] = useState('');
  const [newCategory, setNewCategory] = useState<MemoryCategory>('perpetually');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [editCategory, setEditCategory] = useState<MemoryCategory>('perpetually');
  const [pinnedIds, setPinnedIds] = useState<Set<string>>(new Set());

  // Working Memory state
  const [newWorkingItem, setNewWorkingItem] = useState('');
  const [showWorkingSettings, setShowWorkingSettings] = useState(false);

  // Audit state
  const [auditMessage, setAuditMessage] = useState<string | null>(null);
  const [lastAuditTime, setLastAuditTime] = useState<number | null>(null);

  // Handlers for Perpetual Memory
  const handleAddPerpetual = async () => {
    if (!newContent.trim()) return;
    try {
      await addMemory(newContent.trim(), newCategory);
      setNewContent('');
    } catch (err) {
      console.error('Failed to add memory:', err);
    }
  };

  const handleStartEdit = (entry: MemoryEntry) => {
    setEditingId(entry.id);
    setEditContent(entry.content);
    setEditCategory(entry.category);
  };

  const handleSaveEdit = async (id: string) => {
    if (!editContent.trim()) return;
    try {
      await updateMemory(id, {
        content: editContent.trim(),
        category: editCategory,
      });
      setEditingId(null);
    } catch (err) {
      console.error('Failed to update memory:', err);
    }
  };

  const handleTogglePin = (id: string) => {
    setPinnedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Handlers for Working Memory
  const handleAddWorking = () => {
    if (!newWorkingItem.trim()) return;
    addWorkingMemoryItem(newWorkingItem.trim(), false);
    setNewWorkingItem('');
  };

  const handleClearWorking = () => {
    if (confirm('Clear all working memory items in current session?')) {
      clearWorkingMemoryState();
    }
  };

  // Handlers for Audit
  const handleRunAudit = async () => {
    setAuditMessage(null);
    try {
      const outcome = await runAuditSafeguard();
      setLastAuditTime(Date.now());
      if (outcome.skipped) {
        setAuditMessage('Audit skipped: Memory fingerprint unchanged since last check.');
      } else if (outcome.unsafe) {
        setAuditMessage('Safeguard Alert: Audit aborted because proposed pruning exceeded 50% safety limit.');
      } else {
        const prunedCount = Math.max(0, outcome.before - outcome.after);
        setAuditMessage(`Audit successful: Preserved ${outcome.after} durable facts (${prunedCount} duplicates pruned).`);
      }
    } catch (err) {
      setAuditMessage(`Audit failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // Filter & Search display items
  const displayMemories = (searchQuery.trim() ? searchResults : durableMemories)
    .filter((m) => filterCategory === 'all' || m.category === filterCategory)
    .sort((a, b) => {
      const aPinned = pinnedIds.has(a.id);
      const bPinned = pinnedIds.has(b.id);
      if (aPinned && !bPinned) return -1;
      if (!aPinned && bPinned) return 1;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });

  const ctx = getWorkingMemoryContext();
  const usagePercent = Math.round((ctx.tokenCount / workingMemory.maxTokens) * 100);

  // Category counts for quick filtering telemetry
  const perpetuallyCount = durableMemories.filter((m) => m.category === 'perpetually').length;
  const periodicallyCount = durableMemories.filter((m) => m.category === 'periodically').length;
  const ephemerallyCount = durableMemories.filter((m) => m.category === 'ephemerally').length;

  return (
    <div
      className={
        isWorkbenchMode
          ? 'w-full h-full flex flex-col min-h-0 bg-dark-950 text-dark-100 font-sans overflow-hidden'
          : 'fixed inset-y-0 right-0 w-96 md:w-[440px] bg-dark-950/95 border-l border-dark-800/80 flex flex-col z-40 shadow-2xl backdrop-blur-xl animate-drawer-slide font-sans'
      }
    >
      {/* Header */}
      <div
        className={`flex items-center justify-between border-b border-dark-800/80 bg-black/40 ${
          isWorkbenchMode ? 'px-6 py-4' : 'px-4 py-3.5'
        }`}
      >
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-purple-500/10 border border-purple-500/20 text-purple-400 shrink-0">
            <Brain size={isWorkbenchMode ? 22 : 18} />
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2">
                Memory Workbench
              </h2>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-purple-950/50 text-purple-300 border border-purple-500/30 font-semibold">
                {durableMemories.length} Facts
              </span>
              {isWorkbenchMode && (
                <span className="hidden sm:inline-flex text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-950/50 text-emerald-300 border border-emerald-500/30 items-center gap-1">
                  <CheckCircle2 size={10} /> Safeguards Active
                </span>
              )}
            </div>
            <p className="text-xs text-dark-500 mt-0.5">
              Zero-polling reactive knowledge bank & automated extraction engine
            </p>
          </div>
        </div>

        {/* Action / Tabs / Close */}
        <div className="flex items-center gap-2">
          {onClose && (
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-dark-800 text-dark-400 hover:text-white transition-colors cursor-pointer"
              title="Close workbench"
            >
              <X size={18} />
            </button>
          )}
        </div>
      </div>

      {/* Tabs Bar */}
      <div
        className={`flex items-center border-b border-dark-800/80 bg-dark-900/40 gap-1 text-xs ${
          isWorkbenchMode ? 'px-6 py-2.5' : 'px-3 py-2'
        }`}
      >
        <button
          onClick={() => setActiveTab('perpetual')}
          className={`py-1.5 px-3.5 rounded-lg font-medium transition-all flex items-center justify-center gap-2 cursor-pointer ${
            activeTab === 'perpetual'
              ? 'bg-purple-500/20 text-purple-300 border border-purple-500/30 shadow-sm'
              : 'text-dark-400 hover:text-dark-200 hover:bg-dark-800/40'
          }`}
        >
          <Database size={14} />
          <span>Perpetual</span>
          <span className="text-[10px] font-mono opacity-80 bg-purple-950/80 px-1.5 py-0.2 rounded">
            {durableMemories.length}
          </span>
        </button>
        <button
          onClick={() => setActiveTab('working')}
          className={`py-1.5 px-3.5 rounded-lg font-medium transition-all flex items-center justify-center gap-2 cursor-pointer ${
            activeTab === 'working'
              ? 'bg-blue-500/20 text-blue-300 border border-blue-500/30 shadow-sm'
              : 'text-dark-400 hover:text-dark-200 hover:bg-dark-800/40'
          }`}
        >
          <Layers size={14} />
          <span>Working</span>
          <span className="text-[10px] font-mono opacity-80 bg-blue-950/80 px-1.5 py-0.2 rounded">
            {workingMemory.items.length}
          </span>
        </button>
        <button
          onClick={() => setActiveTab('audit')}
          className={`py-1.5 px-3.5 rounded-lg font-medium transition-all flex items-center justify-center gap-2 cursor-pointer ${
            activeTab === 'audit'
              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 shadow-sm'
              : 'text-dark-400 hover:text-dark-200 hover:bg-dark-800/40'
          }`}
        >
          <ShieldCheck size={14} />
          <span>Safeguards</span>
        </button>
      </div>

      {/* TAB 1: PERPETUAL MEMORY */}
      {activeTab === 'perpetual' && (
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          {/* Workbench Telemetry Strip (only in workbench mode) */}
          {isWorkbenchMode && (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 px-6 py-3 border-b border-dark-800/80 bg-black/20 shrink-0">
              <div className="p-3 rounded-xl bg-dark-900/60 border border-dark-800/80 flex items-center justify-between">
                <div>
                  <span className="text-[11px] text-dark-500 uppercase tracking-wider block">Total Facts</span>
                  <span className="text-lg font-bold font-mono text-purple-400">{durableMemories.length}</span>
                </div>
                <Database size={18} className="text-purple-400/60" />
              </div>
              <div className="p-3 rounded-xl bg-dark-900/60 border border-dark-800/80 flex items-center justify-between">
                <div>
                  <span className="text-[11px] text-dark-500 uppercase tracking-wider block">Pinned Facts</span>
                  <span className="text-lg font-bold font-mono text-amber-400">{pinnedIds.size}</span>
                </div>
                <Star size={18} className="text-amber-400/60" />
              </div>
              <div className="p-3 rounded-xl bg-dark-900/60 border border-dark-800/80 flex items-center justify-between">
                <div>
                  <span className="text-[11px] text-dark-500 uppercase tracking-wider block">Permanent / Periodic</span>
                  <span className="text-lg font-bold font-mono text-blue-400">{perpetuallyCount} / {periodicallyCount}</span>
                </div>
                <Clock size={18} className="text-blue-400/60" />
              </div>
              <div className="p-3 rounded-xl bg-dark-900/60 border border-dark-800/80 flex items-center justify-between">
                <div>
                  <span className="text-[11px] text-dark-500 uppercase tracking-wider block">Audit State</span>
                  <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1 mt-1">
                    <CheckCircle2 size={12} /> FNV-1a Clean
                  </span>
                </div>
                <ShieldCheck size={18} className="text-emerald-400/60" />
              </div>
            </div>
          )}

          {/* Search & Category Filter */}
          <div
            className={`border-b border-dark-800/80 bg-dark-900/20 space-y-2.5 shrink-0 ${
              isWorkbenchMode ? 'px-6 py-3.5' : 'p-3'
            }`}
          >
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search size={14} className="absolute left-3 top-2.5 text-dark-500" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search perpetual memories by keyword, fact, or topic..."
                  className="w-full pl-9 pr-8 py-2 bg-dark-900 border border-dark-800 rounded-xl text-xs text-white placeholder-dark-500 focus:outline-none focus:border-purple-500/50"
                />
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery('')}
                    className="absolute right-3 top-2.5 text-dark-500 hover:text-white"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              {/* Category Pills */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 shrink-0">
                {(['all', 'perpetually', 'periodically', 'ephemerally'] as const).map((cat) => {
                  const count =
                    cat === 'all'
                      ? durableMemories.length
                      : cat === 'perpetually'
                      ? perpetuallyCount
                      : cat === 'periodically'
                      ? periodicallyCount
                      : ephemerallyCount;
                  return (
                    <button
                      key={cat}
                      onClick={() => setFilterCategory(cat)}
                      className={`text-xs px-3 py-1.5 rounded-xl capitalize transition-colors font-medium cursor-pointer shrink-0 border flex items-center gap-1.5 ${
                        filterCategory === cat
                          ? 'bg-purple-500/20 text-purple-300 border-purple-500/40 shadow-sm'
                          : 'bg-dark-900/60 text-dark-400 border-dark-800 hover:text-dark-200'
                      }`}
                    >
                      <span>{cat}</span>
                      <span className="text-[10px] font-mono opacity-70">({count})</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Vault Doctor — local memory health check */}
          <div className={isWorkbenchMode ? 'px-6 pt-4' : 'px-3 pt-3'}>
            <VaultDoctor entries={durableMemories} />
          </div>

          {/* Add New Memory Input */}
          <div
            className={`border-b border-dark-800/80 bg-black/30 shrink-0 space-y-2.5 ${
              isWorkbenchMode ? 'px-6 py-4' : 'p-3'
            }`}
          >
            <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
              <input
                type="text"
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddPerpetual();
                }}
                placeholder="Store a durable user fact, preference, or project context..."
                className="flex-1 px-3.5 py-2 bg-dark-900/90 border border-dark-800 rounded-xl text-xs text-white placeholder-dark-500 focus:outline-none focus:border-purple-500/50"
              />
              <div className="flex items-center gap-2 shrink-0">
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}
                  className="bg-dark-900 border border-dark-800 rounded-xl px-3 py-2 text-xs text-dark-300 outline-none cursor-pointer focus:border-purple-500/50"
                >
                  <option value="perpetually">Perpetually (Permanent)</option>
                  <option value="periodically">Periodically (Medium-term)</option>
                  <option value="ephemerally">Ephemerally (Short-term)</option>
                </select>
                <button
                  onClick={handleAddPerpetual}
                  disabled={!newContent.trim()}
                  className="flex items-center gap-1.5 px-4 py-2 bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white rounded-xl text-xs font-semibold transition-colors cursor-pointer shrink-0 shadow-md shadow-purple-950"
                >
                  <Plus size={14} />
                  <span>Add Fact</span>
                </button>
              </div>
            </div>
          </div>

          {/* Perpetual Memories Cards Grid/List */}
          <div className="flex-1 overflow-y-auto p-4 min-h-0">
            {isLoadingMemories ? (
              <div className="flex flex-col items-center justify-center py-16 text-dark-500">
                <Loader2 size={28} className="animate-spin text-purple-400 mb-2" />
                <span className="text-xs">Loading perpetual knowledge store...</span>
              </div>
            ) : displayMemories.length === 0 ? (
              <div className="text-center py-16 text-dark-500">
                <SlimeDoodle variant="vault" size={72} className="mx-auto mb-3 opacity-80" title="Empty memory vault" />
                <p className="text-sm font-medium text-dark-300">No perpetual memories found</p>
                <p className="text-xs text-dark-600 mt-1">
                  {searchQuery
                    ? 'Try adjusting your search query or category filter'
                    : 'Facts extracted from chat messages will automatically appear in this workbench'}
                </p>
              </div>
            ) : (
              <div
                className={
                  isWorkbenchMode
                    ? 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5'
                    : 'space-y-2.5'
                }
              >
                {displayMemories.map((entry) => {
                  const isEditing = editingId === entry.id;
                  const isPinned = pinnedIds.has(entry.id);
                  const badge = CATEGORY_BADGES[entry.category] || CATEGORY_BADGES.perpetually;

                  return (
                    <div
                      key={entry.id}
                      className={`group p-4 rounded-xl border transition-all duration-200 flex flex-col justify-between ${
                        isPinned
                          ? 'bg-purple-950/20 border-purple-500/40 shadow-[0_0_12px_rgba(168,85,247,0.06)]'
                          : 'bg-dark-900/60 border-dark-800/80 hover:border-dark-700/90'
                      }`}
                    >
                      {isEditing ? (
                        <div className="space-y-2.5">
                          <textarea
                            value={editContent}
                            onChange={(e) => setEditContent(e.target.value)}
                            rows={3}
                            className="w-full p-2.5 bg-black border border-purple-500/50 rounded-xl text-xs text-white focus:outline-none resize-none"
                          />
                          <div className="flex items-center justify-between">
                            <select
                              value={editCategory}
                              onChange={(e) => setEditCategory(e.target.value as MemoryCategory)}
                              className="bg-black border border-dark-700 rounded-lg px-2 py-1 text-[11px] text-dark-300"
                            >
                              <option value="perpetually">Perpetually</option>
                              <option value="periodically">Periodically</option>
                              <option value="ephemerally">Ephemerally</option>
                            </select>
                            <div className="flex items-center gap-1.5">
                              <button
                                onClick={() => setEditingId(null)}
                                className="px-2.5 py-1 text-xs text-dark-400 hover:text-white"
                              >
                                Cancel
                              </button>
                              <button
                                onClick={() => handleSaveEdit(entry.id)}
                                className="px-3 py-1 bg-purple-600 hover:bg-purple-500 text-white rounded-lg text-xs font-semibold"
                              >
                                Save
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div>
                            <div className="flex items-start justify-between gap-2 mb-2">
                              <span
                                className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${badge.className}`}
                              >
                                {badge.label}
                              </span>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  onClick={() => handleTogglePin(entry.id)}
                                  className={`p-1 rounded transition-colors ${
                                    isPinned ? 'text-amber-400' : 'text-dark-600 hover:text-amber-400'
                                  }`}
                                  title={isPinned ? 'Unpin fact' : 'Pin fact to top'}
                                >
                                  <Star size={13} fill={isPinned ? 'currentColor' : 'none'} />
                                </button>
                                <button
                                  onClick={() => handleStartEdit(entry)}
                                  className="p-1 rounded text-dark-600 hover:text-dark-300 transition-colors"
                                  title="Edit fact"
                                >
                                  <Pencil size={13} />
                                </button>
                                <button
                                  onClick={() => deleteMemory(entry.id)}
                                  className="p-1 rounded text-dark-600 hover:text-red-400 transition-colors"
                                  title="Delete fact"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </div>
                            <p className="text-xs text-dark-200 leading-relaxed select-text font-normal">
                              {entry.content}
                            </p>
                          </div>
                          <div className="flex items-center justify-between mt-3 pt-2.5 border-t border-dark-850/80 text-[10px] text-dark-500 font-mono">
                            <span>
                              {entry.chatId ? `Chat #${entry.chatId.slice(0, 6)}` : 'Direct entry'}
                            </span>
                            <span>
                              {entry.createdAt ? new Date(entry.createdAt).toLocaleDateString() : ''}
                            </span>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Footer Clear All */}
          {durableMemories.length > 0 && (
            <div
              className={`border-t border-dark-800/80 bg-black/40 flex justify-between items-center shrink-0 ${
                isWorkbenchMode ? 'px-6 py-3' : 'p-3'
              }`}
            >
              <span className="text-xs text-dark-500 font-mono">
                Showing {displayMemories.length} of {durableMemories.length} facts
              </span>
              <button
                onClick={() => {
                  if (confirm('Are you sure you want to clear all perpetual memories?')) {
                    clearMemories();
                  }
                }}
                className="text-xs text-red-400/80 hover:text-red-300 transition-colors flex items-center gap-1.5 font-medium cursor-pointer"
              >
                <Trash2 size={13} />
                <span>Clear All Facts</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: WORKING MEMORY */}
      {activeTab === 'working' && (
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          {/* Token Usage Header */}
          <div
            className={`border-b border-dark-800/80 bg-dark-900/30 shrink-0 ${
              isWorkbenchMode ? 'px-6 py-4' : 'p-3.5'
            }`}
          >
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-dark-300 font-medium flex items-center gap-2">
                <BarChart3 size={15} className="text-blue-400" />
                Active Session Token Window
              </span>
              <span className="text-xs text-dark-300 font-mono font-medium">
                {ctx.tokenCount} / {workingMemory.maxTokens} tokens ({usagePercent}%)
              </span>
            </div>
            <div className="h-2 bg-dark-800 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  usagePercent > 85 ? 'bg-red-500' : usagePercent > 60 ? 'bg-amber-500' : 'bg-blue-500'
                }`}
                style={{ width: `${Math.min(100, usagePercent)}%` }}
              />
            </div>
          </div>

          {/* Add Working Memory Item */}
          <div
            className={`border-b border-dark-800/80 bg-black/30 shrink-0 space-y-2.5 ${
              isWorkbenchMode ? 'px-6 py-4' : 'p-3'
            }`}
          >
            <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
              <input
                type="text"
                value={newWorkingItem}
                onChange={(e) => setNewWorkingItem(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddWorking();
                }}
                placeholder="Add temporary session note for active turn context..."
                className="flex-1 px-3.5 py-2 bg-dark-900/90 border border-dark-800 rounded-xl text-xs text-white placeholder-dark-500 focus:outline-none focus:border-blue-500/50"
              />
              <button
                onClick={handleAddWorking}
                disabled={!newWorkingItem.trim()}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded-xl text-xs font-semibold transition-colors shrink-0 shadow-md shadow-blue-950"
              >
                + Add Session Note
              </button>
            </div>
          </div>

          {/* Working Memory List */}
          <div className="flex-1 overflow-y-auto p-4 min-h-0">
            {workingMemory.items.length === 0 ? (
              <div className="text-center py-16 text-dark-500">
                <SlimeDoodle variant="sleep" size={72} className="mx-auto mb-3 opacity-80" title="Working memory at rest" />
                <p className="text-sm font-medium text-dark-300">Working memory empty</p>
                <p className="text-xs text-dark-600 mt-1">Short-term context automatically tracks active multi-turn loops</p>
              </div>
            ) : (
              <div
                className={
                  isWorkbenchMode
                    ? 'grid grid-cols-1 md:grid-cols-2 gap-3.5'
                    : 'space-y-2'
                }
              >
                {workingMemory.items.map((item) => (
                  <div
                    key={item.id}
                    className={`p-3.5 rounded-xl border transition-all ${
                      item.important
                        ? 'bg-amber-950/20 border-amber-500/30'
                        : 'bg-dark-900/50 border-dark-800'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs text-dark-200 leading-relaxed flex-1">{item.content}</p>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={() => markWorkingMemoryImportant(item.id)}
                          className={`p-1 rounded ${
                            item.important ? 'text-amber-400' : 'text-dark-600 hover:text-amber-400'
                          }`}
                          title={item.important ? 'Important' : 'Mark important'}
                        >
                          <Star size={13} fill={item.important ? 'currentColor' : 'none'} />
                        </button>
                        <button
                          onClick={() => removeWorkingMemoryItem(item.id)}
                          className="p-1 rounded text-dark-600 hover:text-red-400"
                          title="Remove"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 mt-2 pt-2 border-t border-dark-850/80 text-[10px] text-dark-500 font-mono">
                      <span className="flex items-center gap-1">
                        <Clock size={11} />
                        {item.turnsAgo === 0 ? 'Just now' : `${item.turnsAgo} turns ago`}
                      </span>
                      <span>·</span>
                      <span>~{Math.ceil(item.content.length / 4)} tokens</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Working Memory Footer */}
          <div
            className={`border-t border-dark-800/80 bg-black/40 flex items-center justify-between shrink-0 ${
              isWorkbenchMode ? 'px-6 py-3' : 'p-3'
            }`}
          >
            <button
              onClick={handleClearWorking}
              className="text-xs text-red-400/80 hover:text-red-300 transition-colors flex items-center gap-1.5 font-medium cursor-pointer"
            >
              <Trash2 size={13} />
              <span>Clear Session Memory</span>
            </button>
            <button
              onClick={() => setShowWorkingSettings(!showWorkingSettings)}
              className="text-xs text-dark-400 hover:text-dark-200 transition-colors flex items-center gap-1.5 font-medium cursor-pointer"
            >
              <Settings size={13} />
              <span>Settings</span>
            </button>
          </div>

          {/* Settings Drawer */}
          {showWorkingSettings && (
            <div className="p-4 border-t border-dark-800 bg-dark-900/90 space-y-3 text-xs">
              <div className="flex justify-between items-center max-w-md">
                <span className="text-dark-300">Max Token Window:</span>
                <input
                  type="number"
                  value={workingMemory.maxTokens}
                  onChange={(e) =>
                    updateWorkingMemorySettings({ maxTokens: parseInt(e.target.value) || 4000 })
                  }
                  className="w-24 px-2.5 py-1 bg-black border border-dark-700 rounded-lg text-right text-white font-mono"
                />
              </div>
              <div className="flex justify-between items-center max-w-md">
                <span className="text-dark-300">Auto-summarize Window:</span>
                <input
                  type="checkbox"
                  checked={workingMemory.autoSummarize}
                  onChange={(e) =>
                    updateWorkingMemorySettings({ autoSummarize: e.target.checked })
                  }
                  className="rounded border-dark-700 bg-dark-800"
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: AUDIT SAFEGUARDS */}
      {activeTab === 'audit' && (
        <div
          className={`flex-1 flex flex-col min-h-0 overflow-y-auto space-y-4 ${
            isWorkbenchMode ? 'p-6 max-w-4xl' : 'p-4'
          }`}
        >
          {/* Safeguard Overview Card */}
          <div className="p-5 rounded-2xl border border-emerald-500/30 bg-emerald-950/10 shadow-lg space-y-3.5">
            <div className="flex items-center gap-2.5 text-emerald-400 font-bold text-xs uppercase tracking-wider">
              <ShieldCheck size={18} />
              <span>Memory Audit & Pruning Safeguard</span>
            </div>
            <p className="text-xs text-dark-300 leading-relaxed">
              Deduplicates and validates knowledge facts using deterministic FNV-1a fingerprinting and an
              enforced 50% max pruning safety threshold to prevent unintended data loss.
            </p>
            <button
              onClick={handleRunAudit}
              disabled={isAuditing}
              className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-all shadow-md shadow-emerald-950 cursor-pointer"
            >
              {isAuditing ? (
                <>
                  <Loader2 size={14} className="animate-spin text-white" />
                  <span>Auditing Memories...</span>
                </>
              ) : (
                <>
                  <RefreshCw size={14} />
                  <span>Run Audit Safeguard Now</span>
                </>
              )}
            </button>
          </div>

          {/* Audit Message Banner */}
          {auditMessage && (
            <div className="p-3.5 rounded-xl border border-dark-700 bg-dark-900/80 text-xs text-dark-200 animate-fade-in flex items-start gap-2.5">
              <Sparkles size={15} className="text-emerald-400 shrink-0 mt-0.5" />
              <span>{auditMessage}</span>
            </div>
          )}

          {/* Latest Outcome Metrics */}
          <div className="p-5 rounded-2xl border border-dark-800 bg-dark-900/40 space-y-3.5">
            <h3 className="text-xs font-bold text-dark-300 uppercase tracking-wider flex items-center justify-between">
              <span>Audit Telemetry</span>
              <span className="text-[10px] font-mono text-dark-500 lowercase">
                {lastAuditTime ? new Date(lastAuditTime).toLocaleTimeString() : 'No runs yet'}
              </span>
            </h3>

            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-xl bg-black/40 border border-dark-800">
                <div className="text-[10px] uppercase tracking-wider text-dark-500 font-medium">Preserved Facts</div>
                <div className="text-lg font-bold font-mono text-emerald-400 mt-0.5">
                  {lastAuditOutcome ? lastAuditOutcome.after : durableMemories.length}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-black/40 border border-dark-800">
                <div className="text-[10px] uppercase tracking-wider text-dark-500 font-medium">Pruned Duplicates</div>
                <div className="text-lg font-bold font-mono text-amber-400 mt-0.5">
                  {lastAuditOutcome ? Math.max(0, lastAuditOutcome.before - lastAuditOutcome.after) : 0}
                </div>
              </div>
            </div>

            {/* FNV-1a Fingerprint Badge */}
            <div className="p-3 rounded-xl bg-black/40 border border-dark-800 flex items-center justify-between">
              <span className="text-xs text-dark-400">FNV-1a Hash:</span>
              <span className="text-xs font-mono text-purple-300 bg-purple-950/40 border border-purple-500/20 px-2.5 py-0.5 rounded-lg">
                fnv:{fingerprint(durableMemories)}
              </span>
            </div>

            {/* Safeguard Status */}
            <div className="p-3 rounded-xl bg-black/40 border border-dark-800 flex items-center justify-between">
              <span className="text-xs text-dark-400">Safety Rule (≤50% limit):</span>
              <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1.5">
                <CheckCircle2 size={13} /> Enforced Active
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MemoryPanel;