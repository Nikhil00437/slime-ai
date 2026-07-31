/**
 * Knowledge Graph — Constants & Theme
 *
 * Centralised visual tokens and physics defaults.
 * Aligned with the Slime-AI "Cybernetic Bio-Vault" design system (DESIGN.md).
 */

import type { GraphTheme } from './types';

// ─── Physics Tuning ────────────────────────────────────────────────────────

export const PHYSICS = {
  /** Friction multiplier per tick (0–1). Lower = more damping */
  friction: 0.70,
  /** Spring stiffness for edge attraction */
  springStrength: 0.04,
  /** Rest length between connected nodes */
  restLength: 80,
  /** Rest length for core→collection edges */
  restLengthCoreCollection: 95,
  /** Rest length for document→topic edges */
  restLengthDocTopic: 40,
  /** Repulsion strength between all node pairs */
  repulsionStrength: 0.085,
  /** Collision push strength when nodes overlap */
  collisionStrength: 0.3,
  /** Padding between colliding node radii */
  collisionPadding: 10,
  /** Gravity pull toward centre */
  gravityStrength: 0.015,
  /** Centre X */
  centerX: 350,
  /** Centre Y */
  centerY: 220,
  /** Simulation settles when max movement < this */
  settleThreshold: 0.05,
  /** Max zoom */
  zoomMin: 0.25,
  /** Min zoom */
  zoomMax: 4,
  /** Zoom step multiplier */
  zoomStep: 1.08,
  /** Drag activation threshold (px) — prevents click jolt on mouse */
  dragThreshold: 4,
  /** Touch drag activation threshold (px) — larger to avoid jitter from finger tremor */
  dragThresholdTouch: 12,
  /** Fixed canvas width in SVG units */
  canvasWidth: 700,
  /** Fixed canvas height in SVG units */
  canvasHeight: 440,
  /** Edge curve offset as fraction of edge length (quadratic bezier) */
  edgeCurveFactor: 0.08,
  /** Maximum edge curve offset in SVG units */
  edgeCurveMax: 20,
  /** Zoom animation duration in ms */
  zoomAnimDuration: 350,
  /** Zoom level when focusing a node */
  focusZoom: 1.8,
} as const;

// ─── Node Size Presets ─────────────────────────────────────────────────────

export const NODE_SIZES = {
  core: 24,
  collection: 18,
  document: 13,
  topic: 9,
} as const;

// ─── Visual Theme ──────────────────────────────────────────────────────────

export const THEME: GraphTheme = {
  background: 'transparent',

  nodeColors: {
    core: '#10b981',
    collection: '#06b6d4',
    document: '#8b5cf6',
    topic: '#f59e0b',
  },

  nodeGlows: {
    core: 'rgba(16, 185, 129, 0.45)',
    collection: 'rgba(6, 182, 212, 0.45)',
    document: 'rgba(139, 92, 246, 0.45)',
    topic: 'rgba(245, 158, 11, 0.45)',
  },

  nodeStroke: {
    core: '#34d399',
    collection: '#22d3ee',
    document: '#a78bfa',
    topic: '#fbbf24',
  },

  edgeColors: {
    coreCollection: '#06b6d4',
    collectionDocument: '#8b5cf6',
    documentTopic: '#f59e0b',
    default: '#8b5cf6',
  },

  labelColor: '#94a3b8',
  labelColorActive: '#ffffff',
  labelColorHover: '#e2e8f0',
} as const;

// ─── Edge Label Map ────────────────────────────────────────────────────────

export const EDGE_LABELS: Record<string, string> = {
  'core|collection': 'Connected to Hub',
  'collection|document': 'Contains Document',
  'document|topic': 'Topics Include',
  '*|*': 'Related Entity',
} as const;

// ─── Animation Timing (ms) ─────────────────────────────────────────────────

export const ANIMATION = {
  entranceStagger: 60,
  edgeDrawDuration: 800,
  nodeBloomDuration: 400,
} as const;

// ─── Colour Helpers ────────────────────────────────────────────────────────

export function getEdgeLabel(sourceType: string, targetType: string): string {
  return EDGE_LABELS[`${sourceType}|${targetType}`] ?? EDGE_LABELS['*|*'];
}

export function getEdgeStyle(sourceType: string, targetType: string, weight?: number) {
  // Weight (0–1) modulates stroke width: 0.5 weight = base, 1.0 = double, 0 = half
  const w = weight !== undefined ? Math.max(0, Math.min(1, weight)) : 0.5;
  const wScale = 0.5 + w; // 0–1 → 0.5–1.5x
  if (sourceType === 'core' && targetType === 'collection') {
    return {
      stroke: THEME.edgeColors.coreCollection,
      opacity: 0.4 + w * 0.4,
      strokeWidth: 2.5 * wScale,
      dash: 'none' as const,
      glow: 'rgba(6, 182, 212, 0.3)',
    };
  }
  if (targetType === 'topic') {
    return {
      stroke: THEME.edgeColors.documentTopic,
      opacity: 0.3 + w * 0.4,
      strokeWidth: 1.2 * wScale,
      dash: '3,3' as const,
      glow: 'rgba(245, 158, 11, 0.2)',
    };
  }
  return {
    stroke: THEME.edgeColors.default,
    opacity: 0.35 + w * 0.4,
    strokeWidth: 1.5 * wScale,
    dash: 'none' as const,
    glow: 'rgba(139, 92, 246, 0.2)',
  };
}
