import type { Conversation } from '../../types';

/**
 * Conversation lineage — the pure builder behind the colony tree view.
 *
 * Forks (created by "Continue from here as new chat") already carry
 * `parentId` / `forkPointMessageId` / `branchDepth`. This module turns the
 * flat conversation list into a forest of lineage trees:
 *   - Roots are conversations with no parent (or a missing/orphaned parent).
 *   - Children are sorted oldest-first so a lineage reads chronologically.
 *   - Cycles are cut defensively: a node whose ancestry loops is treated
 *     as a root.
 */

export interface LineageNode {
  conversation: Conversation;
  children: LineageNode[];
  /** 0 for roots, 1+ for descendants. */
  depth: number;
}

export function buildLineageForest(conversations: readonly Conversation[]): LineageNode[] {
  const byId = new Map(conversations.map((c) => [c.id, c]));

  const childrenOf = new Map<string, Conversation[]>();
  const roots: Conversation[] = [];

  for (const conv of conversations) {
    const parent = conv.parentId ? byId.get(conv.parentId) : undefined;

    // Cycle guard: walk up the ancestry; if we loop back to this node,
    // treat it as a root so the recursion always terminates.
    let cyclic = false;
    if (parent) {
      const seen = new Set<string>([conv.id]);
      let cursor: Conversation | undefined = parent;
      while (cursor) {
        if (seen.has(cursor.id)) {
          cyclic = true;
          break;
        }
        seen.add(cursor.id);
        cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
      }
    }

    if (!parent || cyclic) {
      roots.push(conv);
    } else {
      const list = childrenOf.get(parent.id) ?? [];
      list.push(conv);
      childrenOf.set(parent.id, list);
    }
  }

  const buildNode = (conv: Conversation, depth: number): LineageNode => ({
    conversation: conv,
    depth,
    children: (childrenOf.get(conv.id) ?? [])
      .slice()
      .sort((a, b) => a.updatedAt - b.updatedAt)
      .map((child) => buildNode(child, depth + 1)),
  });

  return roots
    .slice()
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((root) => buildNode(root, 0));
}

/** Count a node and all its descendants. */
export function countLineage(node: LineageNode): number {
  return 1 + node.children.reduce((sum, child) => sum + countLineage(child), 0);
}

/** True when at least one conversation is a fork (drives tree visibility). */
export function hasLineage(conversations: readonly Conversation[]): boolean {
  return conversations.some((c) => c.parentId && conversations.some((p) => p.id === c.parentId));
}

/** Compact "3m ago" style relative time for tree labels. */
export function formatRelativeTime(timestamp: number, now: number = Date.now()): string {
  const diff = Math.max(0, now - timestamp);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(timestamp).toLocaleDateString();
}
