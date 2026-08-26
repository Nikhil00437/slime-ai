import { describe, it, expect } from 'vitest';
import {
  isValidHexColor,
  hexToRgbValues,
  hexToRgb,
  parseRgb,
  rgbToHex,
  rgbToOklch,
  hexToOklch,
  formatOklch,
  getContrastColor,
  adjustBrightness,
  oklchToRgb,
  generateThemeScale,
  applyThemeAccent,
  DEFAULT_ACCENT_HEX,
  DEFAULT_ACCENT_RGB,
} from './theme';

describe('theme utils', () => {
  describe('isValidHexColor', () => {
    it('validates 3-digit and 6-digit hex colors with or without #', () => {
      expect(isValidHexColor('#22c55e')).toBe(true);
      expect(isValidHexColor('22c55e')).toBe(true);
      expect(isValidHexColor('#fff')).toBe(true);
      expect(isValidHexColor('abc')).toBe(true);
      expect(isValidHexColor('#123456')).toBe(true);
    });

    it('rejects invalid hex strings', () => {
      expect(isValidHexColor('')).toBe(false);
      expect(isValidHexColor('#12')).toBe(false);
      expect(isValidHexColor('#12345')).toBe(false);
      expect(isValidHexColor('#gggggg')).toBe(false);
      expect(isValidHexColor('not-a-color')).toBe(false);
      expect(isValidHexColor(null as unknown as string)).toBe(false);
    });
  });

  describe('hexToRgbValues and hexToRgb', () => {
    it('converts 6-digit hex to RGB values and string', () => {
      const values = hexToRgbValues('#22c55e');
      expect(values).toEqual({ r: 34, g: 197, b: 94 });
      expect(hexToRgb('#22c55e')).toBe('34, 197, 94');

      expect(hexToRgb('#000000')).toBe('0, 0, 0');
      expect(hexToRgb('#ffffff')).toBe('255, 255, 255');
    });

    it('converts 3-digit shorthand hex (#abc -> #aabbcc)', () => {
      const values = hexToRgbValues('#fff');
      expect(values).toEqual({ r: 255, g: 255, b: 255 });
      expect(hexToRgb('#fff')).toBe('255, 255, 255');

      const values2 = hexToRgbValues('#259');
      expect(values2).toEqual({ r: 34, g: 85, b: 153 });
      expect(hexToRgb('#259')).toBe('34, 85, 153');
    });

    it('falls back to default bio-green on invalid hex', () => {
      expect(hexToRgb('invalid-hex')).toBe(DEFAULT_ACCENT_RGB);
      expect(hexToRgbValues('')).toEqual({ r: 34, g: 197, b: 94 });
    });
  });

  describe('parseRgb and rgbToHex', () => {
    it('parses valid comma-separated RGB strings', () => {
      expect(parseRgb('34, 197, 94')).toEqual({ r: 34, g: 197, b: 94 });
      expect(parseRgb('rgb(255, 0, 128)')).toEqual({ r: 255, g: 0, b: 128 });
    });

    it('returns null on invalid RGB strings', () => {
      expect(parseRgb('34, 197')).toBeNull();
      expect(parseRgb('foo, bar, baz')).toBeNull();
      expect(parseRgb('300, 0, 0')).toBeNull();
    });

    it('converts RGB numbers back to 6-digit hex format with clamping', () => {
      expect(rgbToHex(34, 197, 94)).toBe('#22c55e');
      expect(rgbToHex(0, 0, 0)).toBe('#000000');
      expect(rgbToHex(255, 255, 255)).toBe('#ffffff');
      expect(rgbToHex(300, -10, 128)).toBe('#ff0080');
    });
  });

  describe('OKLCH conversions', () => {
    it('computes OKLCH lightness, chroma, and hue for standard colors', () => {
      const black = hexToOklch('#000000');
      expect(black.l).toBeCloseTo(0, 2);
      expect(black.c).toBeCloseTo(0, 2);

      const white = hexToOklch('#ffffff');
      expect(white.l).toBeCloseTo(1, 2);
      expect(white.c).toBeCloseTo(0, 2);

      const green = hexToOklch(DEFAULT_ACCENT_HEX);
      expect(green.l).toBeGreaterThan(0.5);
      expect(green.l).toBeLessThan(0.8);
      expect(green.c).toBeGreaterThan(0.1);
      expect(green.h).toBeGreaterThan(120);
      expect(green.h).toBeLessThan(160);
    });

    it('formats OKLCH object to CSS string format', () => {
      const formatted = formatOklch({ l: 0.68, c: 0.16, h: 142.5 });
      expect(formatted).toBe('oklch(68.0% 0.160 142.5)');
    });
  });

  describe('getContrastColor', () => {
    it('returns dark text for bright colors and light text for dark colors', () => {
      expect(getContrastColor('#ffffff')).toBe('dark');
      expect(getContrastColor('#ffff00')).toBe('dark');
      expect(getContrastColor('#000000')).toBe('light');
      expect(getContrastColor('#020617')).toBe('light');
    });
  });

  describe('OKLCH to RGB and Theme Scale Generation', () => {
    it('converts OKLCH to RGB values accurately', () => {
      const rgb = oklchToRgb(0.7, 0.15, 145);
      expect(rgb.r).toBeGreaterThanOrEqual(0);
      expect(rgb.r).toBeLessThanOrEqual(255);
      expect(rgb.g).toBeGreaterThanOrEqual(0);
      expect(rgb.g).toBeLessThanOrEqual(255);
      expect(rgb.b).toBeGreaterThanOrEqual(0);
      expect(rgb.b).toBeLessThanOrEqual(255);
    });

    it('generates a full 50-950 scale for a given accent color', () => {
      const scale = generateThemeScale('#ef4444');
      expect(scale['50']).toBeDefined();
      expect(scale['500']).toBe('#ef4444');
      expect(scale['900']).toBeDefined();
      expect(scale['50'].startsWith('#')).toBe(true);
      expect(isValidHexColor(scale['50'])).toBe(true);
      expect(isValidHexColor(scale['900'])).toBe(true);
    });

    it('applies theme scale and accent variables to the document root element', () => {
      applyThemeAccent('#ef4444');
      const root = document.documentElement;
      expect(root.style.getPropertyValue('--accent-color')).toBe('#ef4444');
      expect(root.style.getPropertyValue('--slime-500')).toBe('#ef4444');
      expect(root.style.getPropertyValue('--slime-400')).toBeTruthy();
      expect(root.style.getPropertyValue('--accent-rgb')).toBe('239, 68, 68');
    });
  });
});
