/**
 * Knowledge Graph — Layout Algorithms
 *
 * Pure functions that compute initial positions for nodes based on a chosen
 * layout strategy. All algorithms return a Map<id, {x, y}> in SVG coordinates
 * (within PHYSICS.canvasWidth × PHYSICS.canvasHeight).
 *
 * Layouts:
 *  - radial:   Concentric rings by node type (core → collection → document → topic)
 *  - cluster:  Quadrant regions per type, then even distribution within
 *  - grid:     Uniform grid (auto-sized by node count)
 */

import type { GraphNode, NodeType } from './types';
import { PHYSICS } from './constants';

export interface Position {
  x: number;
  y: number;
}

export type LayoutPositions = Map<string, Position>;

/** Type → radial ring radius (SVG units from centre) */
const RING_RADII: Record<NodeType, number> = {
  core: 0,
  collection: 110,
  document: 210,
  topic: 305,
};

/** Type → cluster quadrant centre */
const CLUSTER_CENTRES: Record<NodeType, { x: number; y: number }> = {
  core: { x: 350, y: 220 },
  collection: { x: 525, y: 110 },
  document: { x: 525, y: 330 },
  topic: { x: 175, y: 220 },
};

/** Type → cluster spread radius (how far nodes spread from their cluster centre) */
const CLUSTER_SPREAD: Record<NodeType, number> = {
  core: 0,
  collection: 70,
  document: 90,
  topic: 110,
};

// ─── Helpers ────────────────────────────────────────────────────────────────

function groupByType(nodes: GraphNode[]): Record<NodeType, GraphNode[]> {
  const groups: Record<NodeType, GraphNode[]> = {
    core: [], collection: [], document: [], topic: [],
  };
  for (const n of nodes) groups[n.type].push(n);
  return groups;
}

/** Place N points evenly around a circle. */
function ringPositions(count: number, cx: number, cy: number, radius: number): Position[] {
  if (count === 0) return [];
  if (count === 1) return [{ x: cx, y: cy }];
  // Start at top (angle = -π/2) for a more pleasing radial layout
  const startAngle = -Math.PI / 2;
  return Array.from({ length: count }, (_, i) => {
    const angle = startAngle + (2 * Math.PI * i) / count;
    return { x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius };
  });
}

// ─── Radial Layout ──────────────────────────────────────────────────────────

/**
 * Concentric rings by node type. Core at centre, collections on first ring,
 * documents on second, topics on outermost. Large groups get split into
 * sub-rings to avoid overlap.
 */
export function radialLayout(nodes: GraphNode[]): LayoutPositions {
  const result: LayoutPositions = new Map();
  const groups = groupByType(nodes);
  const cx = PHYSICS.centerX;
  const cy = PHYSICS.centerY;
  // Maximum nodes per ring before splitting — keeps things readable
  const MAX_PER_RING = 10;

  for (const type of ['core', 'collection', 'document', 'topic'] as NodeType[]) {
    const group = groups[type];
    if (group.length === 0) continue;

    if (group.length === 1 && type === 'core') {
      result.set(group[0].id, { x: cx, y: cy });
      continue;
    }

    const baseRadius = RING_RADII[type];
    if (group.length <= MAX_PER_RING) {
      const positions = ringPositions(group.length, cx, cy, baseRadius);
      group.forEach((n, i) => result.set(n.id, positions[i]));
    } else {
      // Split across multiple concentric sub-rings
      const ringCount = Math.ceil(group.length / MAX_PER_RING);
      group.forEach((n, i) => {
        const ringIdx = Math.floor(i / MAX_PER_RING);
        const idxInRing = i % MAX_PER_RING;
        const ringSize = Math.min(MAX_PER_RING, group.length - ringIdx * MAX_PER_RING);
        const ringRadius = baseRadius + ringIdx * 40;
        const angleStep = (2 * Math.PI) / ringSize;
        const angle = -Math.PI / 2 + angleStep * idxInRing;
        result.set(n.id, { x: cx + Math.cos(angle) * ringRadius, y: cy + Math.sin(angle) * ringRadius });
      });
    }
  }

  return result;
}

// ─── Cluster Layout ─────────────────────────────────────────────────────────

/**
 * Group by type, place each group's centre in a designated quadrant,
 * then distribute nodes evenly within a spread radius around that centre.
 */
export function clusterLayout(nodes: GraphNode[]): LayoutPositions {
  const result: LayoutPositions = new Map();
  const groups = groupByType(nodes);

  for (const type of ['core', 'collection', 'document', 'topic'] as NodeType[]) {
    const group = groups[type];
    if (group.length === 0) continue;

    const centre = CLUSTER_CENTRES[type];
    const spread = CLUSTER_SPREAD[type];

    if (group.length === 1) {
      result.set(group[0].id, { x: centre.x, y: centre.y });
      continue;
    }

    // Arrange in a packed circle within the cluster
    group.forEach((n, i) => {
      const angle = (2 * Math.PI * i) / group.length;
      const radius = spread * Math.min(1, Math.sqrt(group.length) / 3);
      result.set(n.id, {
        x: centre.x + Math.cos(angle) * radius,
        y: centre.y + Math.sin(angle) * radius,
      });
    });
  }

  return result;
}

// ─── Grid Layout ────────────────────────────────────────────────────────────

/**
 * Uniform grid sized to fit all nodes with reasonable spacing.
 * Optimises for canvas aspect ratio.
 */
export function gridLayout(nodes: GraphNode[]): LayoutPositions {
  const result: LayoutPositions = new Map();
  const n = nodes.length;
  if (n === 0) return result;

  // Pick cols/rows to match canvas aspect (W/H ≈ 1.59)
  const aspect = PHYSICS.canvasWidth / PHYSICS.canvasHeight;
  const cols = Math.max(1, Math.ceil(Math.sqrt(n * aspect)));
  const rows = Math.max(1, Math.ceil(n / cols));
  const margin = 30;
  const stepX = (PHYSICS.canvasWidth - margin * 2) / Math.max(1, cols - 1);
  const stepY = (PHYSICS.canvasHeight - margin * 2) / Math.max(1, rows - 1);

  // If only 1 row/col, use a single dimension
  const useCols = cols >= rows;
  const finalCols = useCols ? cols : rows;
  const finalRows = useCols ? rows : cols;
  const stepFinalX = (PHYSICS.canvasWidth - margin * 2) / Math.max(1, finalCols - 1);
  const stepFinalY = (PHYSICS.canvasHeight - margin * 2) / Math.max(1, finalRows - 1);

  nodes.forEach((node, i) => {
    const c = i % finalCols;
    const r = Math.floor(i / finalCols);
    result.set(node.id, {
      x: margin + c * stepFinalX,
      y: margin + r * stepFinalY,
    });
  });

  return result;
}

// ─── Dispatcher ─────────────────────────────────────────────────────────────

/** Apply the given layout to a Map of physics nodes, mutating positions. */
export function applyLayout(
  layout: 'force' | 'radial' | 'cluster' | 'grid',
  nodes: GraphNode[],
  positions: Map<string, { x: number; y: number }>,
): void {
  if (layout === 'force') {
    // Random scatter around centre — the physics simulation will settle them
    for (const node of nodes) {
      const p = positions.get(node.id);
      if (p) {
        p.x = PHYSICS.centerX + (Math.random() - 0.5) * 200;
        p.y = PHYSICS.centerY + (Math.random() - 0.5) * 150;
      }
    }
    return;
  }

  const newPositions = layout === 'radial' ? radialLayout(nodes)
    : layout === 'cluster' ? clusterLayout(nodes)
    : gridLayout(nodes);

  for (const node of nodes) {
    const target = newPositions.get(node.id);
    const existing = positions.get(node.id);
    if (target && existing) {
      existing.x = target.x;
      existing.y = target.y;
    }
  }
}
