/**
 * Theme & Color Math Utilities
 * 
 * Provides color space conversions, validation, contrast checks,
 * OKLCH color token calculations, and dynamic theme palette scaling
 * for the Slime-AI design system.
 */

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface OklchColor {
  l: number; // Lightness [0, 1]
  c: number; // Chroma [0, ~0.4]
  h: number; // Hue [0, 360)
}

export const DEFAULT_ACCENT_HEX = '#22c55e';
export const DEFAULT_ACCENT_RGB = '34, 197, 94';

/**
 * Validate whether a string is a valid 3-character or 6-character hex color.
 */
export function isValidHexColor(hex: string): boolean {
  if (typeof hex !== 'string') return false;
  return /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(hex.trim());
}

/**
 * Parse a hex string into normalized RGB components [0-255].
 * Falls back to default bio-green (34, 197, 94) if invalid.
 */
export function hexToRgbValues(hex: string): RgbColor {
  if (!isValidHexColor(hex)) {
    return { r: 34, g: 197, b: 94 };
  }
  const clean = hex.trim().replace(/^#/, '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) {
    return { r: 34, g: 197, b: 94 };
  }
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

/**
 * Convert a hex color (#rrggbb or #rgb) to an "r, g, b" string for use in CSS rgba().
 */
export function hexToRgb(hex: string): string {
  const { r, g, b } = hexToRgbValues(hex);
  return `${r}, ${g}, ${b}`;
}

/**
 * Parse an "r, g, b" or "rgb(r, g, b)" string into numerical RGB components.
 */
export function parseRgb(rgbStr: string): RgbColor | null {
  if (typeof rgbStr !== 'string') return null;
  const clean = rgbStr.replace(/^rgba?\(|\)$/g, '').trim();
  const parts = clean.split(',').map((p) => parseInt(p.trim(), 10));
  if (parts.length < 3 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) {
    return null;
  }
  return { r: parts[0], g: parts[1], b: parts[2] };
}

/**
 * Convert RGB components to a standard 6-character hex string.
 */
export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const toHex = (v: number) => clamp(v).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Convert linear sRGB channel to sRGB gamma.
 */
function srgbToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

/**
 * Convert RGB [0-255] to OKLCH color space.
 */
export function rgbToOklch(r: number, g: number, b: number): OklchColor {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);

  // Convert linear sRGB to LMS
  const l_ = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m_ = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s_ = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);

  // Convert LMS to Oklab
  const L = 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_;
  const a = 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_;
  const b_lab = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_;

  // Convert Oklab to OKLCH
  const C = Math.sqrt(a * a + b_lab * b_lab);
  let h = (Math.atan2(b_lab, a) * 180) / Math.PI;
  if (h < 0) h += 360;

  return {
    l: Math.max(0, Math.min(1, L)),
    c: Math.max(0, C),
    h: Number.isNaN(h) ? 0 : h,
  };
}

/**
 * Convert OKLCH [l: 0-1, c: 0-0.4, h: 0-360] to RGB [0-255].
 */
export function oklchToRgb(l: number, c: number, h: number): RgbColor {
  const hRad = (h * Math.PI) / 180;
  const a = c * Math.cos(hRad);
  const b = c * Math.sin(hRad);

  const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = l - 0.0894841775 * a - 1.2914855480 * b;

  const l3 = l_ * l_ * l_;
  const m3 = m_ * m_ * m_;
  const s3 = s_ * s_ * s_;

  const rLin = +4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3;
  const gLin = -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3;
  const bLin = -0.0041960863 * l3 - 0.7034186147 * m3 + 1.7076147010 * s3;

  const toGamma = (x: number) => {
    const clamped = Math.max(0, Math.min(1, x));
    return clamped <= 0.0031308
      ? 12.92 * clamped
      : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  };

  return {
    r: Math.round(toGamma(rLin) * 255),
    g: Math.round(toGamma(gLin) * 255),
    b: Math.round(toGamma(bLin) * 255),
  };
}

/**
 * Convert hex string to OKLCH.
 */
export function hexToOklch(hex: string): OklchColor {
  const { r, g, b } = hexToRgbValues(hex);
  return rgbToOklch(r, g, b);
}

/**
 * Format an OKLCH object into a CSS oklch() color string.
 */
export function formatOklch(color: OklchColor): string {
  const lPct = (color.l * 100).toFixed(1) + '%';
  const cVal = color.c.toFixed(3);
  const hDeg = color.h.toFixed(1);
  return `oklch(${lPct} ${cVal} ${hDeg})`;
}

/**
 * Determine if text on top of this background color should be dark or light.
 * Uses standard relative luminance calculation.
 */
export function getContrastColor(hex: string): 'light' | 'dark' {
  const { r, g, b } = hexToRgbValues(hex);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.5 ? 'dark' : 'light';
}

/**
 * Adjust the brightness of a hex color by a factor (e.g. 1.2 = 20% brighter, 0.8 = 20% darker).
 */
export function adjustBrightness(hex: string, factor: number): string {
  const { r, g, b } = hexToRgbValues(hex);
  return rgbToHex(r * factor, g * factor, b * factor);
}

/**
 * Generate a complete 50-950 Tailwind color scale from a single base accent hex.
 */
export function generateThemeScale(baseHex: string): Record<string, string> {
  const { r, g, b } = hexToRgbValues(baseHex);
  const oklch = rgbToOklch(r, g, b);
  const baseH = oklch.h;
  const baseC = Math.max(0.12, oklch.c);

  const steps: Record<string, { l: number; c: number }> = {
    '50':  { l: 0.96, c: Math.min(0.04, baseC * 0.2) },
    '100': { l: 0.91, c: Math.min(0.08, baseC * 0.35) },
    '200': { l: 0.83, c: Math.min(0.13, baseC * 0.55) },
    '300': { l: 0.74, c: Math.min(0.18, baseC * 0.75) },
    '400': { l: 0.65, c: baseC * 0.95 },
    '500': { l: Math.max(0.48, Math.min(0.62, oklch.l)), c: baseC },
    '600': { l: 0.48, c: baseC * 0.95 },
    '700': { l: 0.38, c: baseC * 0.85 },
    '800': { l: 0.28, c: baseC * 0.70 },
    '900': { l: 0.18, c: baseC * 0.55 },
    '950': { l: 0.11, c: baseC * 0.35 },
  };

  const scale: Record<string, string> = {};
  for (const [key, { l, c }] of Object.entries(steps)) {
    if (key === '500') {
      scale[key] = baseHex.startsWith('#') ? baseHex : `#${baseHex}`;
    } else {
      const rgb = oklchToRgb(l, c, baseH);
      scale[key] = rgbToHex(rgb.r, rgb.g, rgb.b);
    }
  }
  return scale;
}

/**
 * Apply the selected accent color across the entire DOM tree via CSS variables.
 */
export function applyThemeAccent(baseHex: string): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const validHex = isValidHexColor(baseHex) ? baseHex : DEFAULT_ACCENT_HEX;
  const cleanHex = validHex.startsWith('#') ? validHex : `#${validHex}`;
  const scale = generateThemeScale(cleanHex);
  const rgb = hexToRgb(cleanHex);

  root.style.setProperty('--accent-color', cleanHex);
  root.style.setProperty('--accent-rgb', rgb);

  for (const [step, hexVal] of Object.entries(scale)) {
    root.style.setProperty(`--slime-${step}`, hexVal);
  }
}
