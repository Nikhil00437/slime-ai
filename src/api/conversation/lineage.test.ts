import { describe, it, expect } from 'vitest';
import { buildLineageForest, countLineage, hasLineage, formatRelativeTime } from './lineage';
import type { Conversation } from '../../types';

function conv(id: string, overrides: Partial<Conversation> = {}): Conversation {
  return {
    id,
    title: `Conv ${id}`,
    messages: [],
    createdAt: 1000,
    updatedAt: 1000,
    modelId: 'm',
    provider: 'openai',
    ...overrides,
  };
}

describe('buildLineageForest', () => {
  it('returns flat roots when no forks exist', () => {
    const forest = buildLineageForest([conv('a'), conv('b')]);
    expect(forest).toHaveLength(2);
    expect(forest.every((n) => n.children.length === 0)).toBe(true);
  });

  it('nests forks under their parent with increasing depth', () => {
    const a = conv('a');
    const fork1 = conv('f1', { parentId: 'a', branchDepth: 1 });
    const fork2 = conv('f2', { parentId: 'f1', branchDepth: 2 });

    const forest = buildLineageForest([fork2, a, fork1]);
    expect(forest).toHaveLength(1);
    expect(forest[0]!.conversation.id).toBe('a');
    expect(forest[0]!.children[0]!.conversation.id).toBe('f1');
    expect(forest[0]!.children[0]!.depth).toBe(1);
    expect(forest[0]!.children[0]!.children[0]!.conversation.id).toBe('f2');
    expect(forest[0]!.children[0]!.children[0]!.depth).toBe(2);
  });

  it('sorts roots newest-first and children oldest-first', () => {
    const old = conv('old', { updatedAt: 1 });
    const fresh = conv('fresh', { updatedAt: 99 });
    const c1 = conv('c1', { parentId: 'old', updatedAt: 10 });
    const c2 = conv('c2', { parentId: 'old', updatedAt: 20 });

    const forest = buildLineageForest([c2, fresh, old, c1]);
    expect(forest.map((n) => n.conversation.id)).toEqual(['fresh', 'old']);
    expect(forest[1]!.children.map((n) => n.conversation.id)).toEqual(['c1', 'c2']);
  });

  it('promotes orphans (missing parent) to roots', () => {
    const orphan = conv('orphan', { parentId: 'ghost' });
    const forest = buildLineageForest([orphan]);
    expect(forest).toHaveLength(1);
    expect(forest[0]!.conversation.id).toBe('orphan');
  });

  it('cuts parent cycles instead of recursing forever', () => {
    const x = conv('x', { parentId: 'y' });
    const y = conv('y', { parentId: 'x' });
    const forest = buildLineageForest([x, y]);
    // Both become roots; nothing nests, no infinite loop.
    expect(forest).toHaveLength(2);
    expect(countLineage(forest[0]!)).toBe(1);
  });

  it('counts descendants via countLineage', () => {
    const a = conv('a');
    const b = conv('b', { parentId: 'a' });
    const c = conv('c', { parentId: 'a' });
    const d = conv('d', { parentId: 'b' });
    const forest = buildLineageForest([a, b, c, d]);
    expect(forest).toHaveLength(1);
    expect(countLineage(forest[0]!)).toBe(4);
  });
});

describe('hasLineage', () => {
  it('is false without forks and true with them', () => {
    expect(hasLineage([conv('a')])).toBe(false);
    expect(hasLineage([conv('a'), conv('b', { parentId: 'ghost' })])).toBe(false);
    const a = conv('a');
    expect(hasLineage([a, conv('b', { parentId: 'a' })])).toBe(true);
  });
});

describe('formatRelativeTime', () => {
  it('formats common buckets', () => {
    const now = 10_000_000;
    expect(formatRelativeTime(now, now)).toBe('just now');
    expect(formatRelativeTime(now - 5 * 60_000, now)).toBe('5m ago');
    expect(formatRelativeTime(now - 3 * 3_600_000, now)).toBe('3h ago');
    expect(formatRelativeTime(now - 2 * 86_400_000, now)).toBe('2d ago');
  });
});
