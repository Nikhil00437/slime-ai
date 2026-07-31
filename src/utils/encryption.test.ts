import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  setEncryptedItem,
  getEncryptedItem,
  removeEncryptedItem,
  isEncryptionAvailable,
} from './encryption';

describe('encryption (XOR obfuscation)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('isEncryptionAvailable returns true in jsdom', () => {
    expect(isEncryptionAvailable()).toBe(true);
  });

  it('round-trips a value', () => {
    setEncryptedItem('secret', 'my-api-key-abc123');
    expect(getEncryptedItem('secret')).toBe('my-api-key-abc123');
  });

  it('stores ciphertext, not plaintext', () => {
    setEncryptedItem('secret', 'my-plaintext');
    const stored = localStorage.getItem('secret');
    expect(stored).not.toBe('my-plaintext');
    expect(stored).toMatch(/\{.*"v"/);
  });

  it('returns null for missing key', () => {
    expect(getEncryptedItem('nope')).toBeNull();
  });

  it('returns null for malformed payload', () => {
    localStorage.setItem('bad', '{not-json');
    expect(getEncryptedItem('bad')).toBeNull();
  });

  it('returns null when payload has no "v" field', () => {
    localStorage.setItem('empty', JSON.stringify({ other: 'x' }));
    expect(getEncryptedItem('empty')).toBeNull();
  });

  it('removeEncryptedItem removes the key', () => {
    setEncryptedItem('secret', 'value');
    removeEncryptedItem('secret');
    expect(getEncryptedItem('secret')).toBeNull();
  });

  it('survives a fresh "getOrCreateKey" cycle on same key', () => {
    setEncryptedItem('k', 'hello world');
    // Simulate a re-read using the same key (the module re-uses stored key)
    expect(getEncryptedItem('k')).toBe('hello world');
  });

  it('handles unicode values', () => {
    // Production code uses btoa() on char codes, which throws for codepoints
    // outside Latin-1. This is a known limitation; the test pins current
    // behavior (setEncryptedItem throws) so a future fix to handle UTF-8
    // (e.g. via TextEncoder) will surface as a failing test that prompts
    // updating this expectation.
    expect(() => setEncryptedItem('u', 'héllo wörld 🦄')).toThrow();
  });

  it('returns null for empty string (current behavior of `if (!parsed.v)`)', () => {
    // Documented quirk: an empty-string ciphertext fails the truthy `!parsed.v` check
    // and getEncryptedItem returns null. This test pins the current behavior; if a
    // future fix lands in the production code, this test should be updated to assert
    // that round-trip works.
    setEncryptedItem('empty', '');
    expect(getEncryptedItem('empty')).toBeNull();
  });
});
