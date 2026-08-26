import React, { useMemo } from 'react';
import { GitBranch, X, MessageSquare } from 'lucide-react';
import type { Conversation } from '../types';
import { buildLineageForest, countLineage, hasLineage, formatRelativeTime } from '../api/conversation/lineage';
import type { LineageNode } from '../api/conversation/lineage';

/**
 * Colony Tree — the conversation lineage view.
 *
 * Every fork ("Continue from here as new chat") buds a new node off its
 * parent conversation. This overlay renders those lineages as a slime
 * colony: root colonies on the left rail, forked buds nested beneath
 * with connectors, newest activity highlighted.
 */

const ColonyRow: React.FC<{
  node: LineageNode;
  activeId?: string;
  onSelect: (id: string) => void;
}> = ({ node, activeId, onSelect }) => {
  const conv = node.conversation;
  const isActive = conv.id === activeId;
  const isFork = !!conv.parentId;

  return (
    <div>
      <button
        type="button"
        onClick={() => onSelect(conv.id)}
        className={`group w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-left transition-colors cursor-pointer ${
          isActive
            ? 'border-slime-500/50 bg-slime-500/10'
            : 'border-transparent hover:border-dark-600 hover:bg-dark-800/50'
        }`}
        style={{ marginLeft: node.depth * 22 }}
        title={conv.title}
      >
        <span
          className={`w-2 h-2 rounded-full shrink-0 ${
            isActive ? 'bg-slime-400' : isFork ? 'bg-cyan-400' : 'bg-dark-500'
          }`}
        />
        {isFork && <GitBranch size={11} className="text-cyan-400/70 shrink-0" />}
        <span className={`text-xs truncate flex-1 ${isActive ? 'text-white font-semibold' : 'text-dark-200'}`}>
          {conv.title}
        </span>
        <span className="flex items-center gap-1 text-[10px] font-mono text-dark-500 shrink-0">
          <MessageSquare size={9} />
          {conv.messages.length}
        </span>
        <span className="text-[10px] font-mono text-dark-600 shrink-0 w-14 text-right">
          {formatRelativeTime(conv.updatedAt)}
        </span>
      </button>

      {node.children.length > 0 && (
        <div className="relative">
          <div
            className="absolute top-0 bottom-2 w-px bg-cyan-500/20"
            style={{ left: node.depth * 22 + 14 }}
          />
          {node.children.map((child) => (
            <ColonyRow key={child.conversation.id} node={child} activeId={activeId} onSelect={onSelect} />
          ))}
        </div>
      )}
    </div>
  );
};

export const ColonyTreeView: React.FC<{
  conversations: readonly Conversation[];
  activeConversationId?: string;
  onSelect: (id: string) => void;
  onClose: () => void;
}> = ({ conversations, activeConversationId, onSelect, onClose }) => {
  const forest = useMemo(() => buildLineageForest(conversations), [conversations]);
  const forkTotal = useMemo(() => conversations.filter((c) => c.parentId).length, [conversations]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-dark-950/70 backdrop-blur-sm p-4"
      onClick={onClose}
      data-testid="colony-tree-overlay"
    >
      <div
        className="w-full max-w-2xl max-h-[75vh] flex flex-col rounded-2xl bg-dark-900 border border-dark-700 shadow-2xl overflow-hidden animate-in fade-in zoom-in duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-dark-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <GitBranch size={16} className="text-cyan-400" />
            <div>
              <h3 className="text-sm font-bold text-white font-display">Slime Colony</h3>
              <p className="text-[10px] font-mono text-dark-500">
                {forest.length} {forest.length === 1 ? 'lineage' : 'lineages'} · {forkTotal}{' '}
                {forkTotal === 1 ? 'fork' : 'forks'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-dark-400 hover:text-white hover:bg-dark-800 rounded-lg transition-colors cursor-pointer"
            title="Close"
          >
            <X size={16} />
          </button>
        </div>

        {/* Forest */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {!hasLineage(conversations) && (
            <div className="text-center py-10 text-dark-500">
              <p className="text-sm text-dark-300">No forks yet</p>
              <p className="text-xs mt-1">
                Hover any message and choose “Continue from here as new chat” to bud a fork.
              </p>
            </div>
          )}
          {forest.map((root) => (
            <div
              key={root.conversation.id}
              className="rounded-xl border border-dark-800 bg-dark-950/40 p-2 space-y-1"
            >
              <div className="flex items-center justify-between px-2.5 pt-1 pb-0.5">
                <span className="text-[10px] font-mono uppercase tracking-wider text-dark-500">
                  Colony · {countLineage(root)} {countLineage(root) === 1 ? 'conversation' : 'conversations'}
                </span>
              </div>
              <ColonyRow node={root} activeId={activeConversationId} onSelect={onSelect} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default ColonyTreeView;
