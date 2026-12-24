// Contraste WCAG 2.1 y cálculo automático de colores (RF-20).

type RGB = [number, number, number];

export function hexToRgb(hex: string): RGB {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h.padEnd(6, '0').slice(0, 6);
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) || 0) as RGB;
}

export function rgbToHex([r, g, b]: RGB): string {
  return '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
}

export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function rgbToHsl([r, g, b]: RGB): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

export function hsl(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return rgbToHex([f(0), f(8), f(4)]);
}

/** Lightness entre `from` (no cumple) y `to` (extremo que cumple) más cercana a `from` que alcanza `target`. */
function fit(h: number, s: number, from: number, to: number, against: string, target: number): number {
  if (contrastRatio(hsl(h, s, from), against) >= target) return from;
  for (let i = 0; i < 24; i++) {
    const mid = (from + to) / 2;
    if (contrastRatio(hsl(h, s, mid), against) >= target) to = mid; else from = mid;
  }
  return to;
}

export interface AutoColors {
  text: string; // texto efectivo (puede aclararse/oscurecerse si el elegido no permite 7:1)
  background: string;
  accent: string; // letra focal, ≥ 4.5:1 contra el fondo
  textAdjusted: boolean;
}

export const TARGET = 7;
export const ACCENT_TARGET = 4.5;

/** Acento de marca que se lee sobre un fondo dado (fondos de página: blanco, sepia, gris, negro). */
export function accentOn(background: string): string {
  const toward = contrastRatio('#000000', background) > contrastRatio('#ffffff', background) ? 0 : 1;
  return hsl(14, 0.85, fit(14, 0.85, 0.5, toward, background, ACCENT_TARGET));
}

/**
 * Fondo automático para un color de texto. Preferencia: fondo con el tono del texto, apagado y cerca del
 * extremo opuesto. Si ni el negro ni el blanco puros alcanzan 7:1 (grises y rojos medios), se ajusta la
 * luminosidad del texto lo mínimo necesario: se sacrifica el tono exacto, nunca la legibilidad (S-32).
 */
export function autoColors(textHex: string): AutoColors {
  const [h, s, l] = rgbToHsl(hexToRgb(textHex));
  const dark = contrastRatio(textHex, '#000000') >= contrastRatio(textHex, '#ffffff');
  const extreme = dark ? 0 : 1;
  let text = textHex;
  let textAdjusted = false;
  if (contrastRatio(textHex, hsl(0, 0, extreme)) < TARGET) {
    text = hsl(h, s, fit(h, s, l, 1 - extreme, hsl(0, 0, extreme), TARGET));
    textAdjusted = true;
  }
  const bgSat = Math.min(s, 0.25);
  const fitted = fit(h, bgSat, 0.5, extreme, text, TARGET);
  const bgL = dark ? Math.min(fitted, 0.12) : Math.max(fitted, 0.93);
  const background = hsl(h, bgSat, bgL);
  // Acento de marca (naranja) salvo que el texto ya sea de ese tono: entonces su complementario.
  const BRAND_HUE = 14;
  const nearBrand = s > 0.15 && Math.abs(((h - BRAND_HUE + 540) % 360) - 180) < 40;
  const accentHue = nearBrand ? (h + 180) % 360 : BRAND_HUE;
  const accent = hsl(accentHue, 0.85, fit(accentHue, 0.85, 0.5, 1 - extreme, background, ACCENT_TARGET));
  return { text, background, accent, textAdjusted };
}
