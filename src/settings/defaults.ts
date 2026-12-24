export interface Settings {
  wpm: number; // 100..1500
  chunkSize: 1 | 2 | 3;
  textColor: string;
  backgroundMode: 'auto' | 'manual';
  backgroundColor: string; // solo en manual
  fontFamily: FontId;
  fontSize: number; // px, 24..96
  showGuides: boolean;
  skipCodeBlocks: boolean;
  latexEquations: 'marker' | 'raw';
  pauseAtChapter: boolean; // pausa para pensar al terminar cada capítulo
  sessionMinutes: number; // 0 = sin límite; si no, se detiene al final de la oración
  // Lectura en página (tipo Kindle): independiente del tamaño gigante del RSVP.
  pageFont: FontId;
  pageSize: number; // px
  pageMargin: PageMargin;
  pageLeading: number;
  pageTheme: PageTheme;
  pageFooter: 'capitulo' | 'libro' | 'pct';
}

export type PageMargin = 'estrecho' | 'normal' | 'ancho';
export const PAGE_MARGINS: Record<PageMargin, string> = { estrecho: 'Estrechos', normal: 'Normales', ancho: 'Anchos' };
export const LEADINGS = [1.35, 1.6, 1.9] as const;
export const PAGE_SIZE_MIN = 14;
export const PAGE_SIZE_MAX = 34;
/** Fondos de página tipo Kindle, todos ≥ 7:1. «tema» sigue los colores de Ajustes. */
export const PAGE_THEMES = {
  tema: { label: 'Mi tema', text: '', background: '' },
  blanco: { label: 'Blanco', text: '#1a1a1a', background: '#ffffff' },
  sepia: { label: 'Sepia', text: '#3b2c1e', background: '#f3e9d2' },
  gris: { label: 'Gris', text: '#e9e9e6', background: '#4a4a48' },
  negro: { label: 'Negro', text: '#d6d4cf', background: '#000000' },
} as const;
export type PageTheme = keyof typeof PAGE_THEMES;
/** Ritmo de lectura normal (no RSVP) para calcular «min para terminar el capítulo» en página. */
export const PAGE_WPM = 230;

// Fuentes del sistema: cero peticiones de red y nada que falle sin conexión (RNF-01, S-35).
export const FONTS = {
  sans: { label: 'Sans (sistema)', css: 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif' },
  legible: { label: 'Legible', css: 'Verdana, "DejaVu Sans", "Segoe UI", sans-serif' },
  serif: { label: 'Serif de lectura', css: 'Charter, "Iowan Old Style", Georgia, "DejaVu Serif", "Times New Roman", serif' },
  mono: { label: 'Monoespaciada', css: 'ui-monospace, "Cascadia Mono", Consolas, "DejaVu Sans Mono", monospace' },
} as const;
export type FontId = keyof typeof FONTS;

/** Paletas predefinidas (RF-19), todas ≥ 7:1. */
export const PALETTES = [
  { id: 'noche', label: 'Claro sobre oscuro', text: '#e8e6e3', background: '#121212' },
  { id: 'dia', label: 'Oscuro sobre claro', text: '#1c1c1c', background: '#fafaf7' },
  { id: 'sepia', label: 'Sepia', text: '#3d2f22', background: '#f4ecd8' },
  { id: 'alto', label: 'Alto contraste', text: '#ffff00', background: '#000000' },
] as const;

export const WPM_MIN = 100;
export const WPM_MAX = 1500;
export const SIZE_MIN = 24;
export const SIZE_MAX = 96;

export const DEFAULT_SETTINGS: Settings = {
  wpm: 300,
  chunkSize: 1,
  textColor: '#e8e6e3',
  backgroundMode: 'auto',
  backgroundColor: '#121212',
  fontFamily: 'sans',
  fontSize: 56,
  showGuides: true,
  skipCodeBlocks: false,
  latexEquations: 'marker',
  pauseAtChapter: true,
  sessionMinutes: 0,
  pageFont: 'serif',
  pageSize: 19,
  pageMargin: 'normal',
  pageLeading: 1.6,
  pageTheme: 'tema',
  pageFooter: 'capitulo',
};

export const SESSION_OPTIONS = [0, 5, 10, 15, 20, 30, 45, 60] as const;
