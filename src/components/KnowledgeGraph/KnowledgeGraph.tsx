/**
 * KnowledgeGraph — Performant force-directed graph with search, context menu,
 * multi-select, and touch/pinch-zoom support.
 *
 * Physics runs via useRef (zero React re-renders). SVG attributes are written
 * directly to the DOM for 60 fps painting. React state is used ONLY for UI
 * interaction (select, hover, viewport, menus).
 */

import React, { useRef, useState, useCallback, useEffect, useMemo, forwardRef, useImperativeHandle } from 'react';
import { Search, X } from 'lucide-react';
import type { KnowledgeGraphProps, PhysicsNode, ViewportState, ContextMenuState, LayoutType } from './types';
import { PHYSICS, THEME, NODE_SIZES, getEdgeLabel, getEdgeStyle, ANIMATION } from './constants';
import { useForceSimulation } from './useForceSimulation';
import { Minimap } from './Minimap';

// ─── Public imperative API ─────────────────────────────────────────────────

export interface KnowledgeGraphHandle {
  fitToScreen: () => void;
  resetLayout: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
}

// ─── Helpers ───────────────────────────────────────────────────────────────

function getNodeColor(type: string): string {
  return (THEME.nodeColors as Record<string, string>)[type] ?? '#8b5cf6';
}
function getNodeGlow(type: string): string {
  return (THEME.nodeGlows as Record<string, string>)[type] ?? 'rgba(139, 92, 246, 0.45)';
}
function getNodeStroke(type: string): string {
  return (THEME.nodeStroke as Record<string, string>)[type] ?? '#a78bfa';
}
function glowFilterId(type: string): string {
  return `glow-${type}`;
}

// ─── Component ─────────────────────────────────────────────────────────────

const KnowledgeGraph = forwardRef<KnowledgeGraphHandle, KnowledgeGraphProps>(
  (
    {
      nodes: graphNodes,
      edges,
      selectedNodeId: externalSelectedId,
      onNodeSelect,
      onNodeDelete,
      onNodesDelete,
      className = '',
      fullScreen = false,
      animation = 'bloom',
      layout = 'force',
    },
    ref,
  ) => {
    // ── Refs ────────────────────────────────────────────────────────────

    const svgRef = useRef<SVGSVGElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const nodeElementsRef = useRef<Map<string, SVGGElement>>(new Map());
    const edgeElementsRef = useRef<Map<string, SVGPathElement>>(new Map());

    // ── UI State ────────────────────────────────────────────────────────

    const [selectedId, setSelectedId] = useState<string | null>(externalSelectedId ?? null);
    const [multiSelectedIds, setMultiSelectedIds] = useState<Set<string>>(new Set());
    const [hoveredId, setHoveredId] = useState<string | null>(null);
    const [viewport, setViewport] = useState<ViewportState>({ x: 0, y: 0, zoom: 1 });
    const viewportRef = useRef<ViewportState>(viewport);
    viewportRef.current = viewport;
    const [searchQuery, setSearchQuery] = useState('');
    const [searchFocused, setSearchFocused] = useState(false);
    const [isFullScreen, setIsFullScreen] = useState(fullScreen);
    const [animPhase, setAnimPhase] = useState<'entering' | 'ready'>(animation === 'none' ? 'ready' : 'entering');
    const [edgeHovered, setEdgeHovered] = useState<{ sourceId: string; targetId: string } | null>(null);
    const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
    const [isPanning, setIsPanning] = useState(false);
    const [collapsedCollections, setCollapsedCollections] = useState<Set<string>>(new Set());

    // Drag / Pan refs
    const dragRef = useRef<{ nodeId: string; startX: number; startY: number; active: boolean; isTouch: boolean } | null>(null);
    const panRef = useRef<{ active: boolean; startX: number; startY: number; startPanX: number; startPanY: number }>({
      active: false, startX: 0, startY: 0, startPanX: 0, startPanY: 0,
    });

    // Box selection (Ctrl/Cmd + drag on canvas)
    const [selectionRect, setSelectionRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
    const selectionStartRef = useRef<{ svgX: number; svgY: number } | null>(null);

    // Touch pinch state
    const touchRef = useRef<{ startDist: number; startZoom: number } | null>(null);

    // Tracks the timestamp of the last touch event — mouse events within ~500ms of a
    // touch event are considered touch-synthesized and use a larger drag threshold
    const lastTouchTimestampRef = useRef<number>(0);

    // ── Physics ─────────────────────────────────────────────────────────

    const nodesWithSizes = useMemo(
      () => graphNodes.map((n) => ({ ...n, size: n.size ?? NODE_SIZES[n.type] ?? 13 })),
      [graphNodes],
    );

    // Pre-compute size map for O(1) lookups in the physics hot loop
    const nodeSizeMap = useMemo(() => {
      const map = new Map<string, number>();
      for (const n of nodesWithSizes) map.set(n.id, n.size);
      return map;
    }, [nodesWithSizes]);

    const sim = useForceSimulation(nodesWithSizes, edges, nodeSizeMap, useCallback((positions) => {
      paintFrame(positions);
    }, []));

    // ── Direct DOM painting ─────────────────────────────────────────────

    const paintFrame = useCallback((positions: Map<string, PhysicsNode>) => {
      const svg = svgRef.current;
      if (!svg) return;

      for (const edge of edges) {
        const s = positions.get(edge.source);
        const t = positions.get(edge.target);
        if (!s || !t) continue;
        const el = edgeElementsRef.current.get(`${edge.source}→${edge.target}`);
        if (el) {
          // Compute quadratic bezier control point offset perpendicular to edge
          const dx = t.x - s.x;
          const dy = t.y - s.y;
          const len = Math.sqrt(dx * dx + dy * dy) || 1;
          const offset = Math.min(len * PHYSICS.edgeCurveFactor, PHYSICS.edgeCurveMax);
          const perpX = (-dy / len) * offset;
          const perpY = (dx / len) * offset;
          const cpx = (s.x + t.x) / 2 + perpX;
          const cpy = (s.y + t.y) / 2 + perpY;
          el.setAttribute('d', `M${s.x},${s.y} Q${cpx},${cpy} ${t.x},${t.y}`);
        }
      }

      // Compute visible region in SVG coordinates for culling
      const rect = svg.getBoundingClientRect();
      const vbW = PHYSICS.canvasWidth;
      const vbH = PHYSICS.canvasHeight;
      const scaleX = rect.width / vbW;
      const scaleY = rect.height / vbH;
      const visX0 = -viewport.x / viewport.zoom;
      const visY0 = -viewport.y / viewport.zoom;
      const visX1 = visX0 + rect.width / (viewport.zoom * scaleX);
      const visY1 = visY0 + rect.height / (viewport.zoom * scaleY);
      // Margin so partially-visible nodes still render (avoid popping)
      const margin = 30;

      for (const node of nodesWithSizes) {
        const p = positions.get(node.id);
        if (!p) continue;
        // Skip hidden (collapsed) nodes — no need to position or cull
        if (hiddenNodeIds?.has(node.id)) continue;
        const group = nodeElementsRef.current.get(node.id);
        if (group) {
          group.setAttribute('transform', `translate(${p.x}, ${p.y})`);
          // Viewport culling: hide nodes that are clearly off-screen
          if (
            p.x + node.size + margin < visX0 ||
            p.x - node.size - margin > visX1 ||
            p.y + node.size + margin < visY0 ||
            p.y - node.size - margin > visY1
          ) {
            if (group.getAttribute('data-culled') !== '1') {
              group.setAttribute('data-culled', '1');
              group.style.visibility = 'hidden';
            }
          } else if (group.getAttribute('data-culled') !== '0') {
            group.setAttribute('data-culled', '0');
            group.style.visibility = '';
          }
        }
      }
    }, [edges, nodesWithSizes, viewport.x, viewport.y, viewport.zoom]);

    // ── Viewport handlers ───────────────────────────────────────────────

    const handleWheel = useCallback((e: React.WheelEvent) => {
      e.preventDefault();
      setViewport((prev) => {
        const factor = e.deltaY < 0 ? PHYSICS.zoomStep : 1 / PHYSICS.zoomStep;
        return { ...prev, zoom: Math.max(PHYSICS.zoomMin, Math.min(PHYSICS.zoomMax, prev.zoom * factor)) };
      });
    }, []);

    const getSvgPoint = useCallback((clientX: number, clientY: number) => {
      const svg = svgRef.current;
      if (!svg) return { x: 0, y: 0 };
      const rect = svg.getBoundingClientRect();
      const vp = viewportRef.current;
      return {
        x: (clientX - rect.left - vp.x) / vp.zoom,
        y: (clientY - rect.top - vp.y) / vp.zoom,
      };
    }, []);

    const handleCanvasMouseDown = useCallback((e: React.MouseEvent) => {
      if (e.button !== 0) return;
      // Clear any leftover drag ref from prior interaction
      dragRef.current = null;
      if (e.target === e.currentTarget || (e.target as SVGElement).tagName === 'svg' || (e.target as SVGElement).tagName === 'rect') {
        // Ctrl/Cmd + drag = box selection
        if (e.ctrlKey || e.metaKey) {
          const pt = getSvgPoint(e.clientX, e.clientY);
          selectionStartRef.current = { svgX: pt.x, svgY: pt.y };
          setSelectionRect({ x: pt.x, y: pt.y, w: 0, h: 0 });
          return;
        }
        panRef.current = { active: true, startX: e.clientX, startY: e.clientY, startPanX: viewport.x, startPanY: viewport.y };
        setIsPanning(true);
        setContextMenu(null);
      }
    }, [viewport, getSvgPoint]);

    const handleMouseMove = useCallback((e: React.MouseEvent) => {
      // Box selection drag
      if (selectionStartRef.current) {
        const pt = getSvgPoint(e.clientX, e.clientY);
        setSelectionRect((prev) => {
          if (!prev) return prev;
          const x = Math.min(selectionStartRef.current!.svgX, pt.x);
          const y = Math.min(selectionStartRef.current!.svgY, pt.y);
          const w = Math.abs(pt.x - selectionStartRef.current!.svgX);
          const h = Math.abs(pt.y - selectionStartRef.current!.svgY);
          return { x, y, w, h };
        });
        return;
      }
      if (panRef.current.active) {
        setViewport((prev) => ({
          ...prev,
          x: panRef.current.startPanX + (e.clientX - panRef.current.startX),
          y: panRef.current.startPanY + (e.clientY - panRef.current.startY),
        }));
        return;
      }
      if (dragRef.current) {
        const dr = dragRef.current;
        const dx = e.clientX - dr.startX;
        const dy = e.clientY - dr.startY;
        // Touch input has inherent finger tremor — use a larger threshold to avoid jitter
        const threshold = dr.isTouch ? PHYSICS.dragThresholdTouch : PHYSICS.dragThreshold;
        // Only start dragging if pointer has moved beyond threshold (avoids click jolt)
        if (!dr.active && dx * dx + dy * dy < threshold * threshold) return;
        if (!dr.active) {
          dr.active = true;
          // Pin at current physics position on first move to avoid jump
          const p = sim.positions.get(dr.nodeId);
          if (p) sim.pinNode(dr.nodeId, p.x, p.y);
        }
        const rect = e.currentTarget.getBoundingClientRect();
        const svg = svgRef.current;
        if (!svg) return;
        sim.pinNode(dr.nodeId, (e.clientX - rect.left - viewport.x) / viewport.zoom, (e.clientY - rect.top - viewport.y) / viewport.zoom);
      }
    }, [viewport, sim]);

    const handleMouseUp = useCallback(() => {
      // Box selection finalize
      if (selectionStartRef.current && selectionRect) {
        const selected = new Set<string>();
        const margin = 4;
        for (const node of nodesWithSizes) {
          const p = sim.positions.get(node.id);
          if (!p) continue;
          if (
            p.x >= selectionRect.x - margin &&
            p.x <= selectionRect.x + selectionRect.w + margin &&
            p.y >= selectionRect.y - margin &&
            p.y <= selectionRect.y + selectionRect.h + margin
          ) {
            selected.add(node.id);
          }
        }
        if (selected.size > 0) {
          setMultiSelectedIds(selected);
          setSelectedId(null);
        }
        selectionStartRef.current = null;
        setSelectionRect(null);
        return;
      }
      if (dragRef.current) sim.releaseNode(dragRef.current.nodeId);
      // Don't clear dragRef here — click fires after mouseup and needs to check dragRef.current?.active
      // It will be cleared by the next mousedown.
      panRef.current.active = false;
      setIsPanning(false);
    }, [sim, selectionRect, nodesWithSizes]);

    // ── Touch / Pinch zoom ──────────────────────────────────────────────

    const handleTouchStart = useCallback((e: React.TouchEvent) => {
      // Mark input as touch-derived so the synthesized mouse events use a larger drag threshold
      lastTouchTimestampRef.current = Date.now();
      if (e.touches.length === 2) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        touchRef.current = { startDist: Math.sqrt(dx * dx + dy * dy), startZoom: viewport.zoom };
      }
    }, [viewport.zoom]);

    const handleTouchMove = useCallback((e: React.TouchEvent) => {
      if (e.touches.length === 2 && touchRef.current) {
        e.preventDefault();
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.sqrt(dx * dx + dy * dy);
        setViewport((prev) => ({
          ...prev,
          zoom: Math.max(PHYSICS.zoomMin, Math.min(PHYSICS.zoomMax, touchRef.current!.startZoom * (dist / touchRef.current!.startDist))),
        }));
      }
    }, []);

    const handleTouchEnd = useCallback(() => { touchRef.current = null; }, []);

    // ── Node interactions ───────────────────────────────────────────────

    const handleNodeMouseDown = useCallback((e: React.MouseEvent, nodeId: string) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      setContextMenu(null);
      // Shift+click toggles multi-select (intercepted here so the click handler doesn't fire onNodeSelect)
      if (e.shiftKey) {
        setMultiSelectedIds((prev) => {
          const next = new Set(prev);
          if (next.has(nodeId)) next.delete(nodeId); else next.add(nodeId);
          return next;
        });
        dragRef.current = null; // do not start a drag on shift-click
        return;
      }
      // Reset dragRef: the old one (from prior interaction) should not count as "active"
      // isTouch is true if a touch event happened recently (within 500ms) — these
      // mousedown events are synthesized from touch and need a larger drag threshold
      dragRef.current = {
        nodeId,
        startX: e.clientX,
        startY: e.clientY,
        active: false,
        isTouch: Date.now() - lastTouchTimestampRef.current < 500,
      };
      // Pin on first mousemove (actual drag), not here — avoids position jump on simple click
    }, []);

    const handleNodeClick = useCallback((e: React.MouseEvent, nodeId: string) => {
      // Only skip if a drag actually started (mouse moved beyond threshold)
      if (dragRef.current?.active) return;
      e.stopPropagation();
      if (e.shiftKey) return; // handled in mousedown
      setSelectedId((prev) => (prev === nodeId ? null : nodeId));
      onNodeSelect?.(nodeId);
    }, [onNodeSelect]);

    // ── Context menu ────────────────────────────────────────────────────

    const handleContextMenu = useCallback((e: React.MouseEvent, nodeId: string) => {
      e.preventDefault();
      e.stopPropagation();
      setContextMenu({ x: e.clientX, y: e.clientY, nodeId });
    }, []);

    const closeContextMenu = useCallback(() => setContextMenu(null), []);

    // ── Search ──────────────────────────────────────────────────────────

    const filteredNodeIds = useMemo(() => {
      if (!searchQuery) return null;
      return new Set(
        nodesWithSizes
          .filter((n) => n.label.toLowerCase().includes(searchQuery.toLowerCase()))
          .map((n) => n.id),
      );
    }, [searchQuery, nodesWithSizes]);

    // ── Collapsed collections (hides children + their edges) ────────────

    // Build parent map: for each node, the set of ancestor collection IDs
    const ancestorCollections = useMemo(() => {
      const map = new Map<string, Set<string>>();
      // Direct parents via edges (collection|document, document|topic, core|collection, core|document)
      const parent = new Map<string, string>();
      const nodeTypeById = new Map<string, string>();
      nodesWithSizes.forEach((n) => nodeTypeById.set(n.id, n.type));
      for (const e of edges) parent.set(e.target, e.source);
      // Walk ancestors for each node
      for (const node of nodesWithSizes) {
        const ancestors = new Set<string>();
        let cur: string | undefined = parent.get(node.id);
        const seen = new Set<string>();
        while (cur && !seen.has(cur)) {
          seen.add(cur);
          if (nodeTypeById.get(cur) === 'collection') ancestors.add(cur);
          cur = parent.get(cur);
        }
        map.set(node.id, ancestors);
      }
      return map;
    }, [edges, nodesWithSizes]);

    // Hidden node IDs: those whose ancestor is collapsed
    const hiddenNodeIds = useMemo(() => {
      if (collapsedCollections.size === 0) return null;
      const hidden = new Set<string>();
      for (const node of nodesWithSizes) {
        const ancestors = ancestorCollections.get(node.id);
        if (!ancestors) continue;
        for (const a of ancestors) {
          if (collapsedCollections.has(a)) { hidden.add(node.id); break; }
        }
      }
      return hidden;
    }, [collapsedCollections, ancestorCollections, nodesWithSizes]);

    // Edges that should be hidden because one of their endpoints is hidden
    const hiddenEdgeKeys = useMemo(() => {
      if (!hiddenNodeIds) return null;
      const hidden = new Set<string>();
      for (const e of edges) {
        if (hiddenNodeIds.has(e.source) || hiddenNodeIds.has(e.target)) {
          hidden.add(`${e.source}→${e.target}`);
        }
      }
      return hidden;
    }, [hiddenNodeIds, edges]);

    const toggleCollapse = useCallback((collectionId: string) => {
      setCollapsedCollections((prev) => {
        const next = new Set(prev);
        if (next.has(collectionId)) next.delete(collectionId); else next.add(collectionId);
        return next;
      });
    }, []);

    // Count direct children for the collapsed badge
    const childCount = useMemo(() => {
      const map = new Map<string, number>();
      for (const e of edges) {
        if (nodesWithSizes.find((n) => n.id === e.source)?.type === 'collection') {
          map.set(e.source, (map.get(e.source) ?? 0) + 1);
        }
      }
      return map;
    }, [edges, nodesWithSizes]);

    // ── Zoom to node (animated) ────────────────────────────────────────

    const zoomToNode = useCallback((nodeId: string) => {
      const p = sim.positions.get(nodeId);
      if (!p || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const vp = viewportRef.current;
      const targetZoom = PHYSICS.focusZoom;
      const targetX = -(p.x * targetZoom - rect.width / 2);
      const targetY = -(p.y * targetZoom - rect.height / 2);
      const startTime = performance.now();
      const duration = PHYSICS.zoomAnimDuration;
      const fromVp = { x: vp.x, y: vp.y, zoom: vp.zoom };

      const animate = () => {
        const t = Math.min(1, (performance.now() - startTime) / duration);
        const ease = 1 - Math.pow(1 - t, 3); // easeOutCubic
        setViewport({
          x: fromVp.x + (targetX - fromVp.x) * ease,
          y: fromVp.y + (targetY - fromVp.y) * ease,
          zoom: fromVp.zoom + (targetZoom - fromVp.zoom) * ease,
        });
        if (t < 1) requestAnimationFrame(animate);
      };
      requestAnimationFrame(animate);
    }, [sim]);

    // ── Fit to screen ───────────────────────────────────────────────────

    const fitToScreen = useCallback(() => setViewport({ x: 0, y: 0, zoom: 1 }), []);

    // ── Export SVG ──────────────────────────────────────────────────────

    const exportSVG = useCallback(() => {
      const svg = svgRef.current;
      if (!svg) return;
      // Clone the SVG so we can safely mutate the clone
      const clone = svg.cloneNode(true) as SVGSVGElement;
      // Set explicit width/height for predictable output
      clone.setAttribute('width', String(PHYSICS.canvasWidth));
      clone.setAttribute('height', String(PHYSICS.canvasHeight));
      // Add a dark background rect (the live svg is transparent for embedding)
      const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      bg.setAttribute('width', String(PHYSICS.canvasWidth));
      bg.setAttribute('height', String(PHYSICS.canvasHeight));
      bg.setAttribute('fill', '#020617');
      clone.insertBefore(bg, clone.firstChild);
      // Strip interactive / hidden states that don't belong in a static image
      clone.querySelectorAll('[data-visible="0"]').forEach((el) => el.remove());
      clone.querySelectorAll('.cursor-grabbing,.cursor-grab,.cursor-pointer').forEach((el) => {
        el.classList.remove('cursor-grabbing', 'cursor-grab', 'cursor-pointer');
      });
      // Inline the current viewport transform onto the <g> wrapper
      const zoomGroup = clone.querySelector('g[style*="transform"]');
      if (zoomGroup) {
        zoomGroup.setAttribute('transform', `translate(${viewport.x}, ${viewport.y}) scale(${viewport.zoom})`);
        zoomGroup.removeAttribute('style');
      }
      const xml = new XMLSerializer().serializeToString(clone);
      const blob = new Blob(['<?xml version="1.0" encoding="UTF-8"?>\n', xml], { type: 'image/svg+xml' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `knowledge-graph-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.svg`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, [viewport.x, viewport.y, viewport.zoom]);

    // ── Effects ─────────────────────────────────────────────────────────

    useEffect(() => {
      if (animPhase !== 'entering') return;
      const t = setTimeout(() => setAnimPhase('ready'), ANIMATION.edgeDrawDuration + nodesWithSizes.length * ANIMATION.entranceStagger);
      return () => clearTimeout(t);
    }, [animPhase, nodesWithSizes.length]);

    useEffect(() => {
      if (externalSelectedId !== undefined) setSelectedId(externalSelectedId);
    }, [externalSelectedId]);

    // Apply the chosen layout when the layout prop changes (or on first run)
    useEffect(() => {
      if (nodesWithSizes.length > 0) sim.setLayout(layout, nodesWithSizes);
    }, [layout, nodesWithSizes, sim]);

    useEffect(() => {
      const handler = (e: KeyboardEvent) => {
        if (e.key === 'f' && !e.metaKey && !e.ctrlKey) fitToScreen();
        if (e.key === 'Escape') {
          setSelectedId(null);
          setMultiSelectedIds(new Set());
          setContextMenu(null);
          onNodeSelect?.(null);
        }
        if ((e.ctrlKey || e.metaKey) && e.key === 'a') {
          e.preventDefault();
          setMultiSelectedIds(new Set(nodesWithSizes.map((n) => n.id)));
        }
        if (e.key === 'Delete' || e.key === 'Backspace') {
          const ids = multiSelectedIds.size > 0 ? Array.from(multiSelectedIds) : selectedId ? [selectedId] : [];
          if (ids.length > 0 && onNodesDelete) onNodesDelete(ids);
          else ids.forEach((id) => onNodeDelete?.(id));
        }
      };
      window.addEventListener('keydown', handler);
      return () => window.removeEventListener('keydown', handler);
    }, [fitToScreen, onNodeSelect, onNodeDelete, onNodesDelete, selectedId, multiSelectedIds, nodesWithSizes]);

    // ── Imperative handle ───────────────────────────────────────────────

    useImperativeHandle(ref, () => ({
      fitToScreen,
      resetLayout: () => sim.reset(nodesWithSizes),
      zoomIn: () => setViewport((p) => ({ ...p, zoom: Math.min(PHYSICS.zoomMax, p.zoom * PHYSICS.zoomStep) })),
      zoomOut: () => setViewport((p) => ({ ...p, zoom: Math.max(PHYSICS.zoomMin, p.zoom / PHYSICS.zoomStep) })),
    }));

    // ── SVG filters ─────────────────────────────────────────────────────

    const filterDefs = (
      <defs>
        {(['core', 'collection', 'document', 'topic'] as const).map((type) => (
          <filter key={type} id={glowFilterId(type)} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="4" result="blur" />
            <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        ))}
        <filter id="edge-glow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="2" result="blur" />
          <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
      </defs>
    );

    // ── Render ──────────────────────────────────────────────────────────

    const zoomStyle = { transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`, transformOrigin: '0 0' };

    return (
      <div
        ref={containerRef}
        className={`relative overflow-hidden rounded-2xl bg-dark-900/30 border border-dark-700/30 ${isFullScreen ? 'fixed inset-0 z-50 rounded-none border-0' : ''} ${className}`}
        style={isFullScreen ? { background: 'rgb(2 6 23)' } : undefined}
        onClick={closeContextMenu}
      >
        {/* ── Search Bar ── */}
        <div className={`absolute top-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1 px-3 py-1.5 rounded-xl bg-dark-900/90 border backdrop-blur-md transition-all duration-200 ${searchFocused ? 'border-cyan-500/50 w-64' : 'border-dark-700/50 w-48 hover:w-56'}`}>
          <Search size={14} className="text-dark-400 shrink-0" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            placeholder="Filter nodes..."
            className="flex-1 bg-transparent text-xs text-white placeholder-dark-500 outline-none border-none font-mono"
          />
          {searchQuery && (
            <button onClick={() => setSearchQuery('')} className="text-dark-500 hover:text-white cursor-pointer p-0.5">
              <X size={12} />
            </button>
          )}
        </div>

        {/* ── SVG canvas ── */}
        <svg
          ref={svgRef}
          className={`w-full h-full ${isPanning ? 'cursor-grabbing' : 'cursor-grab'} outline-none touch-none`}
          viewBox={`0 0 ${PHYSICS.canvasWidth} ${PHYSICS.canvasHeight}`}
          preserveAspectRatio="xMidYMid meet"
          onMouseDown={handleCanvasMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          onWheel={handleWheel}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          {filterDefs}
          <rect width={PHYSICS.canvasWidth} height={PHYSICS.canvasHeight} fill="transparent" />

          <g style={zoomStyle}>
            {/* Box selection overlay */}
            {selectionRect && (
              <rect x={selectionRect.x} y={selectionRect.y} width={Math.max(0, selectionRect.w)} height={Math.max(0, selectionRect.h)}
                fill="rgba(6, 182, 212, 0.08)" stroke="#06b6d4" strokeWidth={1} strokeDasharray="4 2" rx={2} />
            )}
            {/* Edges — quadratic bezier curves */}
            {edges.map((edge) => {
              const sNode = nodesWithSizes.find((n) => n.id === edge.source);
              const tNode = nodesWithSizes.find((n) => n.id === edge.target);
              if (!sNode || !tNode) return null;
              const edgeKey = `${edge.source}→${edge.target}`;
              if (hiddenEdgeKeys?.has(edgeKey)) return null;

              const style = getEdgeStyle(sNode.type, tNode.type, edge.weight);
              const isHovered = edgeHovered?.sourceId === edge.source && edgeHovered?.targetId === edge.target;

              return (
                <g key={edgeKey} className="cursor-pointer" onMouseEnter={() => setEdgeHovered({ sourceId: edge.source, targetId: edge.target })} onMouseLeave={() => setEdgeHovered(null)} onClick={(e) => { e.stopPropagation(); onNodeSelect?.(edge.target); }}>
                  {/* Hover glow path */}
                  {isHovered && (
                    <path d="" fill="none" stroke={style.glow || style.stroke} strokeWidth={6} opacity={0.25}
                      ref={(el) => { if (el) { const s = sim.positions.get(edge.source); const t = sim.positions.get(edge.target); if (s && t) { const dx = t.x - s.x; const dy = t.y - s.y; const len = Math.sqrt(dx * dx + dy * dy) || 1; const off = Math.min(len * PHYSICS.edgeCurveFactor, PHYSICS.edgeCurveMax); const px = (-dy / len) * off; const py = (dx / len) * off; el.setAttribute('d', `M${s.x},${s.y} Q${(s.x + t.x) / 2 + px},${(s.y + t.y) / 2 + py} ${t.x},${t.y}`); } } }} />
                  )}
                  <path ref={(el) => { if (el) edgeElementsRef.current.set(edgeKey, el); }} d="" fill="none"
                    stroke={style.stroke} strokeWidth={isHovered ? style.strokeWidth + 1 : style.strokeWidth} strokeOpacity={isHovered ? 0.8 : style.opacity}
                    strokeDasharray={style.dash === '3,3' ? '3 3' : 'none'} className={style.dash !== 'none' ? 'knowledge-graph-flowing-edge' : ''} style={{ filter: isHovered ? 'url(#edge-glow)' : undefined }} />
                  {isHovered && (
                    <text fill="#fff" fontSize="9" fontWeight="bold" fontFamily="'Fira Code', monospace" textAnchor="middle"
                      ref={(el) => { if (el) { const s = sim.positions.get(edge.source); const t = sim.positions.get(edge.target); if (s && t) { const mx = (s.x + t.x) / 2; const my = (s.y + t.y) / 2; const dx = t.x - s.x; const dy = t.y - s.y; const len = Math.sqrt(dx * dx + dy * dy) || 1; const off = Math.min(len * PHYSICS.edgeCurveFactor, PHYSICS.edgeCurveMax); const px = (-dy / len) * off; const py = (dx / len) * off; el.setAttribute('x', String(mx + px)); el.setAttribute('y', String(my + py - 10)); el.textContent = edge.label ?? getEdgeLabel(sNode.type, tNode.type); } } }} />
                  )}
                </g>
              );
            })}

            {/* Nodes */}
            {nodesWithSizes.map((node, idx) => {
              const isSelected = selectedId === node.id || multiSelectedIds.has(node.id);
              const isHovered = hoveredId === node.id;
              const isDimmed = filteredNodeIds !== null && !filteredNodeIds.has(node.id);
              const isHidden = hiddenNodeIds !== null && hiddenNodeIds.has(node.id);
              const isCollapsed = node.type === 'collection' && collapsedCollections.has(node.id);
              const scale = isHovered || isSelected ? 1.08 : 1;
              const color = getNodeColor(node.type);
              const glow = getNodeGlow(node.type);

              return (
                <g key={node.id} ref={(el) => { if (el) nodeElementsRef.current.set(node.id, el); }} transform="translate(0, 0)"
                  className={`cursor-pointer transition-opacity duration-300 ${isDimmed || isHidden ? 'opacity-15' : ''}`}
                  style={{ opacity: animPhase === 'entering' ? 0 : 1, display: isHidden ? 'none' : undefined, animation: animPhase === 'entering' ? `kgNodeBloom ${ANIMATION.nodeBloomDuration}ms ease-out ${idx * ANIMATION.entranceStagger}ms forwards` : undefined }}
                  onMouseDown={(e) => handleNodeMouseDown(e, node.id)}
                  onMouseEnter={() => setHoveredId(node.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onClick={(e) => handleNodeClick(e, node.id)}
                  onContextMenu={(e) => handleContextMenu(e, node.id)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (node.type === 'collection') {
                      toggleCollapse(node.id);
                    } else {
                      zoomToNode(node.id);
                    }
                  }}
                >
                  {isSelected && (
                    <circle r={(node.size + 10) * scale} fill="none" stroke="#fff" strokeWidth={1.5} opacity={0.5}
                      strokeDasharray="3 3" className="animate-[kgPulse_2s_ease-in-out_infinite]" />
                  )}
                  <circle r={(node.size + 8) * scale} fill="none" stroke={color} strokeWidth={isSelected || isHovered ? 4 : 0} opacity={0.2} style={{ filter: `drop-shadow(0 0 8px ${glow})` }} />
                  <circle r={(node.size + 4) * scale} fill="none" strokeWidth={2} stroke={isSelected ? '#fff' : isHovered ? '#e2e8f0' : 'rgba(100, 116, 139, 0.2)'} />
                  <circle r={node.size * scale} fill={color} stroke={getNodeStroke(node.type)} strokeWidth={2} style={{ filter: isSelected || isHovered ? `url(#${glowFilterId(node.type)})` : undefined }} />
                  {node.type === 'collection' && (childCount.get(node.id) ?? 0) > 0 && (
                    <g transform={`translate(${node.size - 4}, ${-node.size + 4})`}>
                      <circle r={7} fill={isCollapsed ? '#f59e0b' : '#0e7490'} stroke="#020617" strokeWidth={1.5} />
                      <text y={2.5} fill="#fff" fontSize="9" fontWeight="bold" fontFamily="'Fira Code', monospace" textAnchor="middle">
                        {isCollapsed ? `+${childCount.get(node.id)}` : '−'}
                      </text>
                    </g>
                  )}
                  {/* Label background for readability */}
                  <rect y={node.size + 4} x={-60} width={120} height={14} rx={2} fill={isSelected ? 'rgba(6, 182, 212, 0.18)' : 'rgba(2, 6, 23, 0.55)'} stroke={isSelected ? 'rgba(6, 182, 212, 0.25)' : 'none'} strokeWidth={0.5} />
                  <text y={node.size + 14} fill={isSelected ? '#fff' : isHovered ? '#e2e8f0' : '#94a3b8'} fontSize="9" fontFamily="'Fira Code', monospace" textAnchor="middle" className="select-none" fontWeight={isSelected ? 'bold' : 'normal'}>
                    {node.label.length > 20 ? `${node.label.slice(0, 17)}...` : node.label}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>

        {/* ── Context Menu ── */}
        {contextMenu && (
          <>
            <div className="fixed inset-0 z-30" onClick={closeContextMenu} />
            <div className="fixed z-40 rounded-xl bg-dark-800/95 backdrop-blur-xl border border-dark-700/50 shadow-xl py-1 min-w-[160px] overflow-hidden"
              style={{ left: contextMenu.x, top: contextMenu.y, transform: 'translateY(-50%)' }}>
              <button onClick={() => { onNodeSelect?.(contextMenu.nodeId); zoomToNode(contextMenu.nodeId); closeContextMenu(); }}
                className="w-full text-left px-3 py-1.5 text-xs text-dark-200 hover:bg-dark-700/60 transition-colors cursor-pointer">Focus</button>
              <button onClick={() => { onNodeDelete?.(contextMenu.nodeId); closeContextMenu(); }}
                className="w-full text-left px-3 py-1.5 text-xs text-red-400 hover:bg-red-900/20 transition-colors cursor-pointer">Delete</button>
              <button onClick={() => { navigator.clipboard.writeText(contextMenu.nodeId); closeContextMenu(); }}
                className="w-full text-left px-3 py-1.5 text-xs text-dark-400 hover:bg-dark-700/60 transition-colors cursor-pointer">Copy ID</button>
            </div>
          </>
        )}

        {/* ── HUD Controls ── */}
        <div className="absolute bottom-3 right-3 z-10 flex flex-col gap-1.5 p-1.5 rounded-xl bg-dark-900/80 border border-dark-700/50 backdrop-blur-md">
          {[
            { label: '＋', title: 'Zoom In', onClick: () => setViewport((p) => ({ ...p, zoom: Math.min(PHYSICS.zoomMax, p.zoom * PHYSICS.zoomStep) })) },
            { label: '－', title: 'Zoom Out', onClick: () => setViewport((p) => ({ ...p, zoom: Math.max(PHYSICS.zoomMin, p.zoom / PHYSICS.zoomStep) })) },
            { label: 'FIT', title: 'Reset View (F)', onClick: fitToScreen, mono: true },
            { label: 'SHK', title: 'Re-shake', onClick: () => sim.reset(nodesWithSizes), mono: true },
            { label: 'EXP', title: 'Export as SVG', onClick: exportSVG, mono: true },
            { label: isFullScreen ? 'XIT' : 'FUL', title: 'Toggle Fullscreen', onClick: () => setIsFullScreen((p) => !p), mono: true },
          ].map((btn) => (
            <button key={btn.label} onClick={btn.onClick}
              className={`p-1.5 rounded-lg bg-dark-850 hover:bg-cyan-500/10 text-dark-300 hover:text-cyan-400 border border-dark-700 hover:border-cyan-500/30 transition-all ${btn.mono ? 'text-[9px] font-mono font-semibold' : 'font-bold text-xs'} cursor-pointer`}
              title={btn.title}>{btn.label}</button>
          ))}
        </div>

        {/* ── Multi-select count ── */}
        {multiSelectedIds.size > 0 && (
          <div className="absolute top-14 left-3 z-10 px-2.5 py-1 rounded-full bg-cyan-500/15 border border-cyan-500/30 text-[10px] text-cyan-400 font-mono font-semibold backdrop-blur-sm">
            {multiSelectedIds.size} selected · <kbd className="text-dark-400">Del</kbd> to delete
          </div>
        )}

        {/* ── Minimap ── */}
        <Minimap
          nodes={nodesWithSizes}
          edges={edges}
          positions={sim.positions}
          viewport={viewport}
          onViewportChange={setViewport}
        />

        {/* ── Styles ── */}
        <style>{`
          @keyframes kgNodeBloom { 0% { opacity: 0; transform: scale(0.3); } 60% { opacity: 1; transform: scale(1.1); } 100% { opacity: 1; transform: scale(1); } }
          @keyframes kgEdgeFlow { to { stroke-dashoffset: -40; } }
          @keyframes kgPulse { 0%, 100% { opacity: 0.5; } 50% { opacity: 0.2; } }
          .knowledge-graph-flowing-edge { animation: kgEdgeFlow 12s linear infinite; }
        `}</style>

        {/* Full-screen close button */}
        {isFullScreen && (
          <button onClick={() => setIsFullScreen(false)}
            className="absolute top-4 right-4 z-20 px-3 py-1.5 rounded-lg bg-dark-800/80 border border-dark-700/50 text-dark-300 hover:text-white text-xs font-mono backdrop-blur-md cursor-pointer transition-all">
            ✕ Exit Fullscreen
          </button>
        )}
      </div>
    );
  },
);

KnowledgeGraph.displayName = 'KnowledgeGraph';

export default KnowledgeGraph;
