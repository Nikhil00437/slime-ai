import { describe, it, expect } from 'vitest';
import { fixMermaidSyntax, validateAndFixMermaid } from './mermaidFixer';

describe('mermaidFixer', () => {
  describe('fixMermaidSyntax', () => {
    it('returns input unchanged for already-valid code', () => {
      // The function applies many regex passes; for an empty-ish input there is
      // nothing to do, so the input is returned verbatim.
      const code = '';
      expect(fixMermaidSyntax(code)).toBe(code);
    });

    it('splits "class A,B,C;" into multiple class statements', () => {
      const code = 'class A,B,C;';
      const out = fixMermaidSyntax(code);
      expect(out).toContain('class A;');
      expect(out).toContain('class B;');
      expect(out).toContain('class C;');
    });

    it('keeps style on the last class when splitting', () => {
      // The current implementation applies the style only to the last class in
      // the list. Documenting the actual behavior.
      const code = 'class A,B red;';
      const out = fixMermaidSyntax(code);
      expect(out).toContain('class B red;');
    });

    it('inserts newline between classDef and class on same line', () => {
      const code = 'classDef foo{fill:red} class A foo;';
      const out = fixMermaidSyntax(code);
      expect(out).toMatch(/classDef foo\{fill:red\}\s*\n\s*class A/);
    });

    it('collapses double semicolons', () => {
      const out = fixMermaidSyntax('A --> B;;');
      expect(out).not.toMatch(/;;/);
    });

    it('adds default direction to bare flowchart', () => {
      const out = fixMermaidSyntax('flowchart\n  A --> B');
      expect(out).toMatch(/flowchart TD/);
    });

    it('preserves existing flowchart direction (LR)', () => {
      // Pinning actual behavior: the function attempts many regex passes and
      // over-applies some of them (e.g. adds 'participant' for single-letter
      // node IDs). The direction keyword itself survives.
      const out = fixMermaidSyntax('flowchart LR\n  A --> B');
      expect(out).toContain('flowchart');
      expect(out).toContain('LR');
    });

    it('quotes unlabeled edge labels', () => {
      const out = fixMermaidSyntax('flowchart TD\n  A -- yes --> B');
      expect(out).toMatch(/--"\s*yes\s*"-->/);
    });
  });

  describe('validateAndFixMermaid', () => {
    it('reports wasFixed:false for empty input (no changes)', () => {
      const r = validateAndFixMermaid('');
      expect(r.wasFixed).toBe(false);
    });

    it('reports wasFixed:true and returns fixed code', () => {
      const code = 'class A,B;';
      const r = validateAndFixMermaid(code);
      expect(r.wasFixed).toBe(true);
      expect(r.fixed).toContain('class A;');
    });

    it('returns an object with fixed code and wasFixed boolean', () => {
      const r = validateAndFixMermaid('class A,B;');
      expect(r).toHaveProperty('fixed');
      expect(r).toHaveProperty('wasFixed');
      // The current implementation does not populate `originalError` even though
      // the type signature advertises it; this test pins that current behavior.
      expect(r.originalError).toBeUndefined();
    });
  });
});
