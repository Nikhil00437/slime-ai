import { describe, it, expect } from 'vitest';
import { resolveDdgRedirect } from './ddgRedirect';

describe('resolveDdgRedirect', () => {
  describe('passthrough', () => {
    it('returns empty string unchanged', () => {
      expect(resolveDdgRedirect('')).toBe('');
    });

    it('returns a non-DDG URL unchanged', () => {
      expect(resolveDdgRedirect('https://example.com/article')).toBe(
        'https://example.com/article'
      );
    });

    it('returns a non-redirect DDG URL unchanged', () => {
      // DDG search results page, not a redirect
      expect(resolveDdgRedirect('https://html.duckduckgo.com/html/?q=foo')).toBe(
        'https://html.duckduckgo.com/html/?q=foo'
      );
    });
  });

  describe('protocol-relative URLs', () => {
    it('prepends https: to a protocol-relative redirect', () => {
      const uddg = encodeURIComponent('https://example.com/article');
      expect(resolveDdgRedirect(`//duckduckgo.com/l/?uddg=${uddg}`)).toBe(
        'https://example.com/article'
      );
    });
  });

  describe('root-relative URLs', () => {
    it('resolves a root-relative redirect against html.duckduckgo.com', () => {
      const uddg = encodeURIComponent('https://example.com/article');
      expect(resolveDdgRedirect(`/l/?uddg=${uddg}`)).toBe(
        'https://example.com/article'
      );
    });
  });

  describe('full DDG redirect URLs', () => {
    it('extracts the destination from a full DDG redirect URL', () => {
      const uddg = encodeURIComponent('https://example.com/article');
      expect(
        resolveDdgRedirect(`https://html.duckduckgo.com/l/?uddg=${uddg}`)
      ).toBe('https://example.com/article');
    });

    it('handles additional query parameters on the redirect URL', () => {
      const uddg = encodeURIComponent('https://example.com/article');
      const input = `https://duckduckgo.com/l/?uddg=${uddg}&kl=us-en&kk=-1`;
      expect(resolveDdgRedirect(input)).toBe('https://example.com/article');
    });

    it('handles www.duckduckgo.com', () => {
      const uddg = encodeURIComponent('https://example.com/x');
      expect(
        resolveDdgRedirect(`https://www.duckduckgo.com/l/?uddg=${uddg}`)
      ).toBe('https://example.com/x');
    });
  });

  describe('non-redirect DDG paths', () => {
    it('passes through a DDG URL that is not a /l/ redirect', () => {
      // The user clicked on a search results page, not a redirect.
      const input = 'https://html.duckduckgo.com/html/?q=hello';
      expect(resolveDdgRedirect(input)).toBe(input);
    });
  });

  describe('malformed input', () => {
    it('passes through a malformed URL without throwing', () => {
      expect(() => resolveDdgRedirect('not://a url at all')).not.toThrow();
    });

    it('passes through a redirect URL missing uddg', () => {
      const input = 'https://duckduckgo.com/l/?kl=us-en';
      expect(resolveDdgRedirect(input)).toBe(input);
    });
  });
});
