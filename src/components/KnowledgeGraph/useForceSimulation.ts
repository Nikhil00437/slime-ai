/**
 * useForceSimulation — Performant force-directed physics engine
 *
 * Key design decisions:
 *  - All mutable state lives in `useRef` — React never re-renders for physics ticks.
 *  - The animation loop runs via requestAnimationFrame, directly mutating a Map.
 *  - A callback `onTick` lets the parent paint without re-rendering.
 *  - Only user interactions (select, hover, drag) trigger React re-renders.
 */

import { useRef, useCallback, useEffect } from 'react';
import type { GraphNode, GraphEdge, PhysicsNode, NodeType, LayoutType } from './types';
import { PHYSICS } from './constants';
import { applyLayout } from './layouts';

// ─── Public API ────────────────────────────────────────────────────────────

export interface ForceSimulationAPI {
  /** A mutable Map<string, PhysicsNode> — the single source of truth for positions */
  positions: Map<string, PhysicsNode>;
  /** Wake the simulation (e.g. after data change) */
  wake: () => void;
  /** Pause the simulation */
  pause: () => void;
  /** Resume a paused simulation */
  resume: () => void;
  /** Reset all positions to initial layout */
  reset: (initialNodes: GraphNode[]) => void;
  /** Apply a layout algorithm to all current node positions */
  setLayout: (layout: LayoutType, nodes: GraphNode[]) => void;
  /** Pin a node at fixed position (while dragging) */
  pinNode: (id: string, x: number, y: number) => void;
  /** Release a pinned node */
  releaseNode: (id: string) => void;
  /** Check if simulation is currently running */
  isRunning: () => boolean;
}

// ─── Lookup type for edge rendering ────────────────────────────────────────

interface NodeTypeMap {
  [id: string]: NodeType;
}

// ─── Hook ──────────────────────────────────────────────────────────────────

export function useForceSimulation(
  graphNodes: GraphNode[],
  edges: GraphEdge[],
  nodeSizeMap: Map<string, number>,
  onTick?: (positions: Map<string, PhysicsNode>) => void,
): ForceSimulationAPI {
  // ── Refs (never trigger re-render) ────────────────────────────────────

  const positionsRef = useRef<Map<string, PhysicsNode>>(new Map());
  const runningRef = useRef(false);
  const animIdRef = useRef<number>(0);
  const nodeTypesRef = useRef<NodeTypeMap>({});
  const draggedIdRef = useRef<string | null>(null);
  /** Tick counter — force-settle after this many ticks without user interaction */
  const tickCountRef = useRef(0);
  const MAX_TICKS = 400;

  // Keep a ref to onTick so the animation loop always calls the latest version
  const onTickRef = useRef(onTick);
  onTickRef.current = onTick;

  // Initialise / sync positions when graph nodes change
  const initPositions = useCallback((nodes: GraphNode[]) => {
    const map = new Map<string, PhysicsNode>();
    const types: NodeTypeMap = {};

    nodes.forEach((n) => {
      types[n.id] = n.type;
      const existing = positionsRef.current.get(n.id);
      if (existing) {
        // Preserve existing positions for smooth transitions
        map.set(n.id, { ...existing });
      } else {
        // Place new nodes with a slight random offset around centre
        map.set(n.id, {
          id: n.id,
          x: PHYSICS.centerX + (Math.random() - 0.5) * 60,
          y: PHYSICS.centerY + (Math.random() - 0.5) * 60,
          vx: 0,
          vy: 0,
          pinned: false,
        });
      }
    });

    positionsRef.current = map;
    nodeTypesRef.current = types;
  }, []);

  // Re-initialise on data change
  useEffect(() => {
    initPositions(graphNodes);
    runningRef.current = true; // wake up
  }, [graphNodes, initPositions]);

  // Keep a ref to nodeSizeMap so step always reads the latest
  const nodeSizeMapRef = useRef(nodeSizeMap);
  nodeSizeMapRef.current = nodeSizeMap;

  // ── Core simulation step (pure function, safe to call off-thread) ────

  const step = useCallback(() => {
    const pos = positionsRef.current;
    if (pos.size === 0) return 0;

    const types = nodeTypesRef.current;
    const sizes = nodeSizeMapRef.current;
    const draggedId = draggedIdRef.current;
    const nodes = Array.from(pos.values());

    // 1. Apply friction
    for (const n of nodes) {
      if (n.pinned) continue;
      n.vx *= PHYSICS.friction;
      n.vy *= PHYSICS.friction;
    }

    // 2. Collision & repulsion between all pairs
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const n1 = nodes[i];
        const n2 = nodes[j];
        const dx = n2.x - n1.x;
        const dy = n2.y - n1.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;

        const s1 = sizes.get(n1.id) ?? 13;
        const s2 = sizes.get(n2.id) ?? 13;
        const minDist = s1 + s2 + PHYSICS.collisionPadding;

        // Hard collision push
        if (dist < minDist) {
          const overlap = minDist - dist;
          const force = overlap * PHYSICS.collisionStrength;
          const fx = (dx / dist) * force;
          const fy = (dy / dist) * force;

          if (n1.id !== draggedId) { n1.vx -= fx; n1.vy -= fy; }
          if (n2.id !== draggedId) { n2.vx += fx; n2.vy += fy; }
        }

        // Softer repulsion
        if (dist < minDist + 10) {
          const repForce = (minDist + 10 - dist) * PHYSICS.repulsionStrength;
          const fx = (dx / dist) * repForce * 0.5;
          const fy = (dy / dist) * repForce * 0.5;

          if (n1.id !== draggedId) { n1.vx -= fx; n1.vy -= fy; }
          if (n2.id !== draggedId) { n2.vx += fx; n2.vy += fy; }
        }
      }
    }

    // 3. Attraction along edges
    for (const edge of edges) {
      const source = pos.get(edge.source);
      const target = pos.get(edge.target);
      if (!source || !target) continue;

      const dx = target.x - source.x;
      const dy = target.y - source.y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 1;

      let restLength: number = PHYSICS.restLength;
      const sType = types[edge.source];
      const tType = types[edge.target];
      if (sType === 'core' && tType === 'collection') restLength = PHYSICS.restLengthCoreCollection;
      if (sType === 'document' && tType === 'topic') restLength = PHYSICS.restLengthDocTopic;

      const force = (dist - restLength) * PHYSICS.springStrength;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;

      if (source.id !== draggedId) { source.vx += fx; source.vy += fy; }
      if (target.id !== draggedId) { target.vx -= fx; target.vy -= fy; }
    }

    // 4. Centre gravity
    for (const n of nodes) {
      if (n.pinned) continue;
      n.vx += (PHYSICS.centerX - n.x) * PHYSICS.gravityStrength;
      n.vy += (PHYSICS.centerY - n.y) * PHYSICS.gravityStrength;
    }

    // 5. Apply velocities + boundary clamp
    let maxMovement = 0;
    for (const n of nodes) {
      if (n.pinned) continue;
      const ns = sizes.get(n.id) ?? 13;
      n.x += n.vx;
      n.y += n.vy;
      n.x = Math.max(ns + 10, Math.min(PHYSICS.canvasWidth - ns - 10, n.x));
      n.y = Math.max(ns + 10, Math.min(PHYSICS.canvasHeight - ns - 10, n.y));

      const movement = Math.sqrt(n.vx * n.vx + n.vy * n.vy);
      if (movement > maxMovement) maxMovement = movement;
    }

    return maxMovement;
  }, [edges]);

  // ── Animation loop ───────────────────────────────────────────────────

  const loop = useCallback(() => {
    if (!runningRef.current) {
      animIdRef.current = requestAnimationFrame(loop);
      return;
    }

    const maxMovement = step();

    // Notify consumer (for painting) without triggering React re-render
    onTickRef.current?.(positionsRef.current);

    // Auto-settle when movement is below threshold
    if (maxMovement < PHYSICS.settleThreshold && !draggedIdRef.current) {
      runningRef.current = false;
    }

    // Safety net: force-settle after MAX_TICKS to prevent endless oscillation
    tickCountRef.current++;
    if (tickCountRef.current > MAX_TICKS && !draggedIdRef.current) {
      runningRef.current = false;
    }

    animIdRef.current = requestAnimationFrame(loop);
  }, [step]);

  // Start the loop on mount
  useEffect(() => {
    animIdRef.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(animIdRef.current);
  }, [loop]);

  // ── Public API ───────────────────────────────────────────────────────

  const wake = useCallback(() => {
    tickCountRef.current = 0;
    runningRef.current = true;
  }, []);

  const pause = useCallback(() => {
    runningRef.current = false;
  }, []);

  const resume = useCallback(() => {
    runningRef.current = true;
  }, []);

  const reset = useCallback((initialNodes: GraphNode[]) => {
    initPositions(initialNodes);
    tickCountRef.current = 0;
    runningRef.current = true;
  }, [initPositions]);

  // Apply a layout algorithm to the current set of nodes.
  // Resets velocities, applies positions, and wakes the simulation to settle.
  const setLayout = useCallback((layout: LayoutType, nodes: GraphNode[]) => {
    applyLayout(layout, nodes, positionsRef.current);
    // Zero out velocities so the layout settles cleanly from its initial state
    for (const n of positionsRef.current.values()) {
      n.vx = 0;
      n.vy = 0;
    }
    tickCountRef.current = 0;
    runningRef.current = true;
  }, []);

  const pinNode = useCallback((id: string, x: number, y: number) => {
    const node = positionsRef.current.get(id);
    if (node) {
      draggedIdRef.current = id;
      node.x = x;
      node.y = y;
      node.vx = 0;
      node.vy = 0;
      node.pinned = true;
    }
    tickCountRef.current = 0;
    runningRef.current = true;
  }, []);

  const releaseNode = useCallback((id: string) => {
    const node = positionsRef.current.get(id);
    if (node) {
      node.pinned = false;
    }
    draggedIdRef.current = null;
    tickCountRef.current = 0;
    runningRef.current = true;
  }, []);

  const isRunning = useCallback(() => runningRef.current, []);

  return {
    positions: positionsRef.current,
    wake,
    pause,
    resume,
    reset,
    setLayout,
    pinNode,
    releaseNode,
    isRunning,
  };
}
