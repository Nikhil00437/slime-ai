/**
 * Knowledge Graph — Type Definitions
 *
 * Pure types for the force-directed knowledge graph component.
 * No React, no side effects — can be used anywhere.
 */

// ─── Node Types ────────────────────────────────────────────────────────────

export type NodeType = 'core' | 'collection' | 'document' | 'topic';

export interface GraphNode {
  id: string;
  label: string;
  type: NodeType;
  /** Visual size radius in SVG units */
  size: number;
  /** Arbitrary metadata for the inspector */
  meta?: Record<string, string | number>;
}

// ─── Physics Node (mutable runtime state, not stored in React state) ───────

export interface PhysicsNode {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** True while user is dragging this node */
  pinned: boolean;
}

// ─── Edge / Link ───────────────────────────────────────────────────────────

export interface GraphEdge {
  source: string;
  target: string;
  /** Optional label shown on hover */
  label?: string;
  /** 0–1 semantic similarity weight (affects thickness) */
  weight?: number;
}

// ─── Layout Presets ────────────────────────────────────────────────────────

export type LayoutType = 'force' | 'radial' | 'cluster' | 'grid';

// ─── Viewport State ────────────────────────────────────────────────────────

export interface ViewportState {
  x: number;
  y: number;
  zoom: number;
}

// ─── Context Menu ──────────────────────────────────────────────────────────

export interface ContextMenuState {
  x: number;
  y: number;
  nodeId: string;
}

// ─── Component Props ───────────────────────────────────────────────────────

export interface KnowledgeGraphProps {
  nodes: GraphNode[];
  edges: GraphEdge[];
  selectedNodeId?: string | null;
  onNodeSelect?: (nodeId: string | null) => void;
  onNodeDelete?: (nodeId: string) => void;
  onNodesDelete?: (nodeIds: string[]) => void;
  /** Called when user drops a dragged node onto a collection */
  onNodeAddToCollection?: (nodeId: string, collectionId: string) => void;
  className?: string;
  /** Show in full-screen immersive mode */
  fullScreen?: boolean;
  /** Entrance animation variant */
  animation?: 'none' | 'bloom' | 'fade';
  /** Initial / current layout algorithm. Changes re-apply the layout to all nodes. */
  layout?: LayoutType;
}

// ─── Theme / Color Map ─────────────────────────────────────────────────────

export interface GraphTheme {
  background: string;
  nodeColors: Record<NodeType, string>;
  nodeGlows: Record<NodeType, string>;
  nodeStroke: Record<NodeType, string>;
  edgeColors: {
    coreCollection: string;
    collectionDocument: string;
    documentTopic: string;
    default: string;
  };
  labelColor: string;
  labelColorActive: string;
  labelColorHover: string;
}
