import { describe, it, expect } from 'vitest';
import { rankSearchResults, tokenize, type RankableResult } from './rank';

describe('tokenize', () => {
  it('lowercases and splits on non-alphanumeric characters', () => {
    expect(tokenize('Hello, World!')).toEqual(['hello', 'world']);
  });

  it('keeps alphanumeric tokens with internal hyphens or digits', () => {
    expect(tokenize('foo-bar 123 baz')).toEqual(['foo-bar', '123', 'baz']);
  });

  it('returns [] for empty input', () => {
    expect(tokenize('')).toEqual([]);
  });

  it('drops empty tokens from consecutive separators', () => {
    expect(tokenize('  a   b  ')).toEqual(['a', 'b']);
  });
});

describe('rankSearchResults', () => {
  const make = (title: string, snippet = ''): RankableResult => ({
    title,
    snippet,
  });

  it('returns the input order when no query tokens match', () => {
    const results = [make('Foo'), make('Bar'), make('Baz')];
    const ranked = rankSearchResults('zzz', results);
    expect(ranked).toEqual(results);
  });

  it('lifts a title-match to the top over a snippet-match', () => {
    const results = [
      make('A boring article', 'mention of the query word once'),
      make('The query word explained', 'a great primer'),
    ];
    const ranked = rankSearchResults('query', results);
    expect(ranked[0]?.title).toBe('The query word explained');
  });

  it('scores a title match +3 and a snippet match +1 per token', () => {
    // title "Rust async" — query "rust async": 2 title matches = 6
    // title "Rust primer", snippet "async runtime": 1 title + 1 snippet = 4
    // title "Java tutorial" — no match = 0
    const results = [
      make('Java tutorial', 'lorem'),
      make('Rust primer', 'async runtime'),
      make('Rust async', 'guide'),
    ];
    const ranked = rankSearchResults('rust async', results);
    expect(ranked[0]?.title).toBe('Rust async');
    expect(ranked[1]?.title).toBe('Rust primer');
    expect(ranked[2]?.title).toBe('Java tutorial');
  });

  it('penalizes results that appear later in the input (position penalty)', () => {
    // Both results have identical content; the first should win because
    // the ranker divides by log2(2 + index).
    const results = [make('Same', 'Same'), make('Same', 'Same')];
    const ranked = rankSearchResults('same', results);
    expect(ranked[0]).toBe(results[0]);
    expect(ranked[1]).toBe(results[1]);
  });

  it('does not mutate the input array', () => {
    const results = [make('A'), make('B')];
    const before = [...results];
    rankSearchResults('A', results);
    expect(results).toEqual(before);
  });

  it('is case-insensitive on both query and result text', () => {
    const results = [make('JAVASCRIPT TUTORIAL'), make('python guide')];
    const ranked = rankSearchResults('javascript', results);
    expect(ranked[0]?.title).toBe('JAVASCRIPT TUTORIAL');
  });

  it('handles query with multiple tokens independently', () => {
    const results = [
      make('Cooking recipes'),         // 2 title matches, index 0
      make('Recipes for cooking'),     // 2 title matches, index 1
      make('Cooking tutorial'),        // 1 title match, index 2
    ];
    const ranked = rankSearchResults('cooking recipes', results);
    // Scores (raw):
    //   "Cooking recipes":        (3+3) / log2(2) = 6.00
    //   "Recipes for cooking":    (3+3) / log2(3) = 3.79
    //   "Cooking tutorial":       (3+0) / log2(4) = 1.50
    // The position-penalty tie-breaker lifts "Cooking recipes" to the top.
    expect(ranked[0]?.title).toBe('Cooking recipes');
    expect(ranked[1]?.title).toBe('Recipes for cooking');
    expect(ranked[2]?.title).toBe('Cooking tutorial');
  });
});
