import { describe, it, expect, beforeEach } from 'vitest';
import {
  createThread,
  addReply,
  getThreadForMessage,
  getThreadPath,
  getThreadReplies,
  isInThread,
  getThreadDepth,
  serializeThreads,
  loadThreads,
} from './messageThreading';

describe('messageThreading', () => {
  beforeEach(() => {
    // Each test should start with a clean slate — clear the module-level Map
    // by serializing then loading empty.
    loadThreads('{}');
  });

  describe('createThread', () => {
    it('creates a thread with a root node', () => {
      const t = createThread('msg-1');
      expect(t.rootMessageId).toBe('msg-1');
      expect(t.nodes.size).toBe(1);
      const root = Array.from(t.nodes.values())[0];
      expect(root.parentId).toBeNull();
      expect(root.depth).toBe(0);
    });
  });

  describe('addReply', () => {
    it('adds a child node to a parent', () => {
      const t = createThread('root');
      const node = addReply(t.id, 'reply-1', 'root');
      expect(node).not.toBeNull();
      expect(node!.parentId).toBe('node-root');
      expect(node!.depth).toBe(1);
    });

    it('returns null for unknown thread', () => {
      expect(addReply('nope', 'm', 'p')).toBeNull();
    });

    it('returns null for unknown parent message', () => {
      const t = createThread('root');
      expect(addReply(t.id, 'reply', 'does-not-exist')).toBeNull();
    });

    it('adds child to parent.children array', () => {
      const t = createThread('root');
      const child = addReply(t.id, 'reply-1', 'root')!;
      const root = t.nodes.get('node-root')!;
      expect(root.children).toContain(child.id);
    });
  });

  describe('getThreadForMessage', () => {
    it('returns the thread containing a message', () => {
      const t = createThread('m1');
      expect(getThreadForMessage('m1')?.id).toBe(t.id);
    });

    it('returns null for unknown message', () => {
      expect(getThreadForMessage('not-here')).toBeNull();
    });
  });

  describe('getThreadPath', () => {
    it('returns breadcrumb from root to message', () => {
      const t = createThread('a');
      addReply(t.id, 'b', 'a');
      addReply(t.id, 'c', 'b');
      const path = getThreadPath(t.id, 'c');
      expect(path).toEqual(['a', 'b', 'c']);
    });

    it('returns empty for unknown thread', () => {
      expect(getThreadPath('nope', 'x')).toEqual([]);
    });
  });

  describe('getThreadReplies', () => {
    it('returns direct child message ids', () => {
      const t = createThread('root');
      addReply(t.id, 'child-1', 'root');
      addReply(t.id, 'child-2', 'root');
      const replies = getThreadReplies(t.id, 'root');
      expect(replies).toContain('child-1');
      expect(replies).toContain('child-2');
    });

    it('returns empty for leaf message', () => {
      const t = createThread('root');
      addReply(t.id, 'leaf', 'root');
      expect(getThreadReplies(t.id, 'leaf')).toEqual([]);
    });
  });

  describe('isInThread', () => {
    it('returns true for threaded message', () => {
      createThread('m1');
      expect(isInThread('m1')).toBe(true);
    });

    it('returns false for orphan message', () => {
      expect(isInThread('orphan')).toBe(false);
    });
  });

  describe('getThreadDepth', () => {
    it('returns 0 for root', () => {
      const t = createThread('m');
      expect(getThreadDepth('m')).toBe(0);
    });

    it('returns nested depth for reply', () => {
      const t = createThread('a');
      addReply(t.id, 'b', 'a');
      addReply(t.id, 'c', 'b');
      expect(getThreadDepth('c')).toBe(2);
    });

    it('returns 0 for orphan', () => {
      expect(getThreadDepth('nope')).toBe(0);
    });
  });

  describe('serialize / load', () => {
    it('round-trips thread data', () => {
      const t = createThread('a');
      addReply(t.id, 'b', 'a');
      addReply(t.id, 'c', 'b');

      const serialized = serializeThreads();
      expect(serialized).toContain('"a"');
      expect(serialized).toContain('"b"');

      loadThreads('{}'); // wipe
      expect(getThreadForMessage('a')).toBeNull();

      loadThreads(serialized);
      expect(getThreadForMessage('a')).not.toBeNull();
      const restored = getThreadForMessage('a')!;
      const path = getThreadPath(restored.id, 'c');
      expect(path).toEqual(['a', 'b', 'c']);
    });

    it('handles malformed JSON gracefully', () => {
      expect(() => loadThreads('not-json')).not.toThrow();
    });
  });
});
