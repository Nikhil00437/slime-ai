/**
 * Minimap — Small overview map of the entire graph
 *
 * Shows a scaled-down version of the graph with all nodes as dots and
 * edges as lines. A draggable viewport rectangle shows the currently
 * visible region. Clicking the minimap or dragging the rect pans the
 * main viewport.
 */

import React, { useRef, useCallback, useEffect, useState } from 'react';
import type { GraphNode, GraphEdge, ViewportState } from './types';
import { PHYSICS, THEME } from './constants';

export interface MinimapProps {
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** Live position map from the simulation (mutates every frame) */
  positions: Map<string, { x: number; y: number }>;
  viewport: ViewportState;
  onViewportChange: (next: ViewportState) => void;
  /** Container size in pixels */
  width?: number;
  height?: number;
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function getNodeColor(type: string): string {
  return (THEME.nodeColors as Record<string, string>)[type] ?? '#8b5cf6';
}

const PADDING = 4;

// ─── Component ──────────────────────────────────────────────────────────────

export const Minimap: React.FC<MinimapProps> = ({
  nodes, edges, positions, viewport, onViewportChange, width = 160, height = 100,
}) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const [draggingRect, setDraggingRect] = useState(false);

  // The viewBox maps SVG canvas → minimap pixels (uniform scale to fit)
  const scale = Math.min(
    (width - PADDING * 2) / PHYSICS.canvasWidth,
    (height - PADDING * 2) / PHYSICS.canvasHeight,
  );
  const offsetX = (width - PHYSICS.canvasWidth * scale) / 2;
  const offsetY = (height - PHYSICS.canvasHeight * scale) / 2;
  const toMiniX = (x: number) => offsetX + x * scale;
  const toMiniY = (y: number) => offsetY + y * scale;

  // The viewport rect (in minimap pixels) shows what the main view is currently seeing
  // Main view = canvas * zoom, offset by (viewport.x, viewport.y)
  // In SVG units, the visible region is:
  //   x: -viewport.x / zoom, width: canvasWidth / zoom
  //   y: -viewport.y / zoom, height: canvasHeight / zoom
  const containerAspect = width / height;
  const canvasAspect = PHYSICS.canvasWidth / PHYSICS.canvasHeight;
  // The actual SVG-rendered size in the container (depends on object-fit)
  const actualWidth = containerAspect > canvasAspect ? height * canvasAspect : width;
  const actualHeight = containerAspect > canvasAspect ? height : width / canvasAspect;
  const visibleSvgX = -viewport.x / viewport.zoom;
  const visibleSvgY = -viewport.y / viewport.zoom;
  const visibleSvgW = actualWidth / viewport.zoom;
  const visibleSvgH = actualHeight / viewport.zoom;
  const rectX = toMiniX(visibleSvgX);
  const rectY = toMiniY(visibleSvgY);
  const rectW = visibleSvgW * scale;
  const rectH = visibleSvgH * scale;

  // ── Pan via clicking the minimap or dragging the rect ──────────────────
  const panFromMiniEvent = useCallback((e: React.MouseEvent, isRectDrag = false) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const localX = e.clientX - rect.left;
    const localY = e.clientY - rect.top;
    // Convert minimap pixel → SVG coordinates
    const svgX = (localX - offsetX) / scale;
    const svgY = (localY - offsetY) / scale;
    // Centre the viewport on this point
    const newX = -(svgX - visibleSvgW / 2) * viewport.zoom;
    const newY = -(svgY - visibleSvgH / 2) * viewport.zoom;
    onViewportChange({ ...viewport, x: newX, y: newY });
  }, [offsetX, offsetY, scale, viewport, visibleSvgW, visibleSvgH, onViewportChange]);

  const handleRectMouseDown = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    setDraggingRect(true);
  }, []);

  useEffect(() => {
    if (!draggingRect) return;
    const handler = (e: MouseEvent) => {
      if (!svgRef.current) return;
      const rect = svgRef.current.getBoundingClientRect();
      const localX = e.clientX - rect.left;
      const localY = e.clientY - rect.top;
      const svgX = (localX - offsetX) / scale;
      const svgY = (localY - offsetY) / scale;
      const newX = -(svgX - visibleSvgW / 2) * viewport.zoom;
      const newY = -(svgY - visibleSvgH / 2) * viewport.zoom;
      onViewportChange({ ...viewport, x: newX, y: newY });
    };
    const up = () => setDraggingRect(false);
    window.addEventListener('mousemove', handler);
    window.addEventListener('mouseup', up);
    return () => {
      window.removeEventListener('mousemove', handler);
      window.removeEventListener('mouseup', up);
    };
  }, [draggingRect, offsetX, offsetY, scale, viewport, visibleSvgW, visibleSvgH, onViewportChange]);

  return (
    <div
      className="absolute bottom-3 left-3 z-10 rounded-lg bg-dark-900/80 border border-dark-700/50 backdrop-blur-md overflow-hidden shadow-lg"
      style={{ width, height }}
    >
      <div className="absolute top-1 left-1.5 text-[8px] text-dark-500 font-mono font-semibold tracking-widest uppercase pointer-events-none">
        MAP
      </div>
      <svg
        ref={svgRef}
        width={width}
        height={height}
        className={draggingRect ? 'cursor-grabbing' : 'cursor-crosshair'}
        onClick={(e) => { if (e.target === svgRef.current) panFromMiniEvent(e); }}
        onMouseDown={(e) => { if (e.target === svgRef.current) panFromMiniEvent(e); }}
      >
        {/* Edges */}
        {edges.map((edge) => {
          const s = positions.get(edge.source);
          const t = positions.get(edge.target);
          if (!s || !t) return null;
          return (
            <line key={`${edge.source}→${edge.target}`}
              x1={toMiniX(s.x)} y1={toMiniY(s.y)} x2={toMiniX(t.x)} y2={toMiniY(t.y)}
              stroke="rgba(139, 92, 246, 0.3)" strokeWidth={0.5} />
          );
        })}

        {/* Nodes */}
        {nodes.map((node) => {
          const p = positions.get(node.id);
          if (!p) return null;
          return (
            <circle key={node.id}
              cx={toMiniX(p.x)} cy={toMiniY(p.y)}
              r={Math.max(1.2, (node.size ?? 8) * scale * 0.7)}
              fill={getNodeColor(node.type)} opacity={0.85} />
          );
        })}

        {/* Viewport rectangle (draggable) */}
        <rect
          x={Math.max(0, rectX)} y={Math.max(0, rectY)}
          width={Math.min(width, rectW)} height={Math.min(height, rectH)}
          fill="rgba(6, 182, 212, 0.1)" stroke="#06b6d4" strokeWidth={1}
          className="cursor-grab"
          onMouseDown={handleRectMouseDown}
        />
      </svg>
    </div>
  );
};
