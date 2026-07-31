/**
 * Knowledge Graph — Unit tests for pure functions
 *
 * Tests cover layout algorithms, edge helpers, and constants.
 * Component/ref-based logic (KnowledgeGraph.tsx, Minimap.tsx,
 * useForceSimulation.ts) is not tested here — those need DOM.
 */

import { describe, it, expect } from 'vitest';
import type { GraphNode, GraphEdge, NodeType, LayoutType } from './types';
import { radialLayout, clusterLayout, gridLayout, applyLayout } from './layouts';
import { PHYSICS, NODE_SIZES, THEME, getEdgeLabel, getEdgeStyle } from './constants';

// ─── Fixtures ──────────────────────────────────────────────────────────────

function makeNode(id: string, type: NodeType, label?: string): GraphNode {
  return { id, label: label ?? id, type, size: NODE_SIZES[type] };
}

const sampleNodes: GraphNode[] = [
  makeNode('core', 'core', 'Core Store'),
  makeNode('kb-1', 'collection', 'Research'),
  makeNode('kb-2', 'collection', 'Notes'),
  makeNode('doc-1', 'document', 'paper.md'),
  makeNode('doc-2', 'document', 'notes.md'),
  makeNode('topic-ai', 'topic', 'AI'),
  makeNode('topic-ml', 'topic', 'ML'),
];

const sampleEdges: GraphEdge[] = [
  { source: 'core', target: 'kb-1' },
  { source: 'core', target: 'kb-2' },
  { source: 'kb-1', target: 'doc-1' },
  { source: 'kb-2', target: 'doc-2' },
  { source: 'doc-1', target: 'topic-ai' },
  { source: 'doc-2', target: 'topic-ml' },
];

// ─── Layout Tests ──────────────────────────────────────────────────────────

describe('Layout algorithms', () => {
  describe('radialLayout', () => {
    it('places core at center', () => {
      const positions = radialLayout(sampleNodes);
      const core = positions.get('core');
      expect(core).toBeDefined();
      expect(core!.x).toBeCloseTo(PHYSICS.centerX, 0);
      expect(core!.y).toBeCloseTo(PHYSICS.centerY, 0);
    });

    it('places collections on first ring', () => {
      const positions = radialLayout(sampleNodes);
      const kb1 = positions.get('kb-1');
      const kb2 = positions.get('kb-2');
      expect(kb1).toBeDefined();
      expect(kb2).toBeDefined();
      // Collections should be some non-trivial distance from center
      const dist1 = Math.sqrt((kb1!.x - PHYSICS.centerX) ** 2 + (kb1!.y - PHYSICS.centerY) ** 2);
      const dist2 = Math.sqrt((kb2!.x - PHYSICS.centerX) ** 2 + (kb2!.y - PHYSICS.centerY) ** 2);
      expect(dist1).toBeGreaterThan(50);
      expect(dist2).toBeGreaterThan(50);
    });

    it('produces exactly one position per node', () => {
      const positions = radialLayout(sampleNodes);
      expect(positions.size).toBe(sampleNodes.length);
      for (const n of sampleNodes) {
        expect(positions.has(n.id)).toBe(true);
      }
    });

    it('returns empty map for empty input', () => {
      expect(radialLayout([]).size).toBe(0);
    });

    it('handles large groups by splitting into sub-rings', () => {
      const manyDocs: GraphNode[] = Array.from({ length: 15 }, (_, i) =>
        makeNode(`doc-${i}`, 'document', `file${i}.md`),
      );
      const positions = radialLayout(manyDocs);
      expect(positions.size).toBe(15);
      // Sub-rings have increasing radii from the base ring radius
      const hasOuterRing = Array.from(positions.values()).some(
        (p) => Math.sqrt((p.x - PHYSICS.centerX) ** 2 + (p.y - PHYSICS.centerY) ** 2) > 210,
      );
      expect(hasOuterRing).toBe(true);
      // Nodes on the inner ring sit at the document base ring radius
      const docRingRadius = 210;
      const onBaseRing = Array.from(positions.values()).some(
        (p) => Math.abs(Math.sqrt((p.x - PHYSICS.centerX) ** 2 + (p.y - PHYSICS.centerY) ** 2) - docRingRadius) < 5,
      );
      expect(onBaseRing).toBe(true);
    });
  });

  describe('clusterLayout', () => {
    it('places each type in its own quadrant', () => {
      const positions = clusterLayout(sampleNodes);
      expect(positions.size).toBe(sampleNodes.length);

      // Core should be at center
      const core = positions.get('core');
      expect(core!.x).toBeCloseTo(PHYSICS.centerX, 0);
      expect(core!.y).toBeCloseTo(PHYSICS.centerY, 0);

      // All documents should cluster in the document quadrant
      const docPos = positions.get('doc-1');
      expect(docPos!.x).toBeGreaterThan(PHYSICS.centerX);
      expect(docPos!.y).toBeGreaterThan(PHYSICS.centerY);
    });

    it('returns empty map for empty input', () => {
      expect(clusterLayout([]).size).toBe(0);
    });

    it('handles single-node type groups', () => {
      const single: GraphNode[] = [makeNode('core', 'core')];
      const positions = clusterLayout(single);
      expect(positions.get('core')!.x).toBeCloseTo(PHYSICS.centerX, 0);
    });
  });

  describe('gridLayout', () => {
    it('distributes nodes in a grid pattern', () => {
      const positions = gridLayout(sampleNodes);
      expect(positions.size).toBe(sampleNodes.length);

      // Nodes should fill the canvas area
      let foundLeft = false;
      let foundRight = false;
      for (const p of positions.values()) {
        if (p.x < PHYSICS.canvasWidth / 3) foundLeft = true;
        if (p.x > (PHYSICS.canvasWidth * 2) / 3) foundRight = true;
      }
      expect(foundLeft).toBe(true);
      expect(foundRight).toBe(true);
    });

    it('returns empty map for empty input', () => {
      expect(gridLayout([]).size).toBe(0);
    });

    it('handles a single node', () => {
      const single: GraphNode[] = [makeNode('core', 'core')];
      const positions = gridLayout(single);
      expect(positions.size).toBe(1);
    });

    it('stays within canvas margins', () => {
      const positions = gridLayout(sampleNodes);
      for (const p of positions.values()) {
        expect(p.x).toBeGreaterThanOrEqual(20);
        expect(p.x).toBeLessThanOrEqual(PHYSICS.canvasWidth - 20);
        expect(p.y).toBeGreaterThanOrEqual(20);
        expect(p.y).toBeLessThanOrEqual(PHYSICS.canvasHeight - 20);
      }
    });
  });

  describe('applyLayout dispatcher', () => {
    it('mutates positions for radial layout', () => {
      const positions = new Map<string, { x: number; y: number }>();
      for (const n of sampleNodes) {
        positions.set(n.id, { x: 0, y: 0 });
      }
      applyLayout('radial', sampleNodes, positions);
      expect(positions.get('core')!.x).toBeCloseTo(PHYSICS.centerX, 0);
    });

    it('mutates positions for cluster layout', () => {
      const positions = new Map<string, { x: number; y: number }>();
      for (const n of sampleNodes) {
        positions.set(n.id, { x: 0, y: 0 });
      }
      applyLayout('cluster', sampleNodes, positions);
      expect(positions.get('core')!.x).toBeCloseTo(PHYSICS.centerX, 0);
    });

    it('mutates positions for grid layout', () => {
      const positions = new Map<string, { x: number; y: number }>();
      for (const n of sampleNodes) {
        positions.set(n.id, { x: 0, y: 0 });
      }
      applyLayout('grid', sampleNodes, positions);
      expect(positions.size).toBe(sampleNodes.length);
    });
  });
});

// ─── Constants / Helpers ───────────────────────────────────────────────────

describe('Constants & helpers', () => {
  describe('getEdgeLabel', () => {
    it('returns "Connected to Hub" for core→collection', () => {
      expect(getEdgeLabel('core', 'collection')).toBe('Connected to Hub');
    });

    it('returns "Contains Document" for collection→document', () => {
      expect(getEdgeLabel('collection', 'document')).toBe('Contains Document');
    });

    it('returns "Topics Include" for document→topic', () => {
      expect(getEdgeLabel('document', 'topic')).toBe('Topics Include');
    });

    it('returns fallback for unknown type pairs', () => {
      expect(getEdgeLabel('core', 'topic')).toBe('Related Entity');
    });
  });

  describe('getEdgeStyle', () => {
    it('returns core→collection style with cyan color', () => {
      const style = getEdgeStyle('core', 'collection', 0.5);
      expect(style.stroke).toBe(THEME.edgeColors.coreCollection);
      expect(style.dash).toBe('none');
    });

    it('returns dashed style for topic edges', () => {
      const style = getEdgeStyle('document', 'topic', 0.5);
      expect(style.stroke).toBe(THEME.edgeColors.documentTopic);
      expect(style.dash).toBe('3,3');
    });

    it('scales stroke width with weight (0–1)', () => {
      const low = getEdgeStyle('document', 'topic', 0);
      const high = getEdgeStyle('document', 'topic', 1);
      expect(low.strokeWidth).toBeLessThan(high.strokeWidth);
    });

    it('clamps weight to 0–1', () => {
      const over = getEdgeStyle('core', 'collection', 5);
      const under = getEdgeStyle('core', 'collection', -1);
      expect(over.strokeWidth).toBeGreaterThan(0);
      expect(under.strokeWidth).toBeGreaterThan(0);
    });

    it('defaults to 0.5 weight when undefined', () => {
      // Should not throw and produce valid output
      const style = getEdgeStyle('collection', 'document');
      expect(style.stroke).toBeDefined();
      expect(style.strokeWidth).toBeGreaterThan(0);
    });
  });

  describe('PHYSICS constants', () => {
    it('has sane physics tuning values', () => {
      expect(PHYSICS.friction).toBeGreaterThan(0);
      expect(PHYSICS.friction).toBeLessThan(1);
      expect(PHYSICS.springStrength).toBeGreaterThan(0);
      expect(PHYSICS.repulsionStrength).toBeGreaterThan(0);
      expect(PHYSICS.settleThreshold).toBeGreaterThan(0);
    });

    it('has zoom bounds with min < max', () => {
      expect(PHYSICS.zoomMin).toBeLessThan(PHYSICS.zoomMax);
    });

    it('has canvas dimensions', () => {
      expect(PHYSICS.canvasWidth).toBeGreaterThan(0);
      expect(PHYSICS.canvasHeight).toBeGreaterThan(0);
    });

    it('has edge curve constants', () => {
      expect(PHYSICS.edgeCurveFactor).toBeGreaterThan(0);
      expect(PHYSICS.edgeCurveMax).toBeGreaterThan(0);
      expect(PHYSICS.zoomAnimDuration).toBeGreaterThan(0);
      expect(PHYSICS.focusZoom).toBeGreaterThan(1);
    });
  });

  describe('NODE_SIZES', () => {
    it('has sizes for all node types', () => {
      expect(NODE_SIZES.core).toBeGreaterThan(NODE_SIZES.collection);
      expect(NODE_SIZES.collection).toBeGreaterThan(NODE_SIZES.document);
      expect(NODE_SIZES.document).toBeGreaterThan(NODE_SIZES.topic);
    });
  });
});

// ─── Types validity ────────────────────────────────────────────────────────

describe('TypeScript types compile correctly', () => {
  it('LayoutType union accepts all four values', () => {
    const layouts: LayoutType[] = ['force', 'radial', 'cluster', 'grid'];
    expect(layouts).toHaveLength(4);
  });

  it('GraphNode with all required fields is constructable', () => {
    const node: GraphNode = {
      id: 'test',
      label: 'Test',
      type: 'document',
      size: 13,
    };
    expect(node.id).toBe('test');
  });

  it('GraphEdge with optional weight is constructable', () => {
    const edge: GraphEdge = { source: 'a', target: 'b' };
    expect(edge.source).toBe('a');
    const weighted: GraphEdge = { source: 'a', target: 'b', weight: 0.8 };
    expect(weighted.weight).toBe(0.8);
  });
});
