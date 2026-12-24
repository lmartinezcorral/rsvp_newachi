// Persistencia local: ajustes y biblioteca (solo metadatos, NUNCA el contenido de los archivos).
// Ajustes en localStorage. La biblioteca vive en IndexedDB (db.ts); loadLibrary solo sirve para migrar.
import { DEFAULT_SETTINGS, FONTS, LEADINGS, PAGE_MARGINS, PAGE_SIZE_MAX, PAGE_SIZE_MIN, PAGE_THEMES, SESSION_OPTIONS, SIZE_MAX, SIZE_MIN, WPM_MAX, WPM_MIN, type Settings } from '../settings/defaults';

const SETTINGS_KEY = 'rsvp:settings:v1';
const LIBRARY_KEY = 'rsvp:library:v1';
const MAX_ENTRIES = 50;

export interface LibraryEntry {
  id: string;
  name: string;
  format: string;
  sizeBytes: number;
  wordCount: number;
  tokenIndex: number;
  wordIndex?: number; // posición estable: no cambia con «palabras por golpe» ni al saltar código
  section?: string; // capítulo donde quedó, para mostrarlo en recientes y al retomar
  totalTokens: number;
  updatedAt: number;
  absPath?: string; // escritorio: reabrir sin volver a elegir
}

const clamp = (n: unknown, min: number, max: number, fallback: number) =>
  typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
const isHex = (s: unknown): s is string => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s);

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null; // JSON corrupto o almacenamiento bloqueado: defaults sin romper (S-38)
  }
}

/** Devuelve false si no se pudo guardar (modo privado, cuota llena: S-36/S-37). */
function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function loadSettings(): Settings {
  const s = read<Partial<Settings>>(SETTINGS_KEY) ?? {};
  const d = DEFAULT_SETTINGS;
  return {
    wpm: clamp(s.wpm, WPM_MIN, WPM_MAX, d.wpm),
    chunkSize: ([1, 2, 3] as const).find((n) => n === s.chunkSize) ?? d.chunkSize,
    textColor: isHex(s.textColor) ? s.textColor : d.textColor,
    backgroundMode: s.backgroundMode === 'manual' ? 'manual' : 'auto',
    backgroundColor: isHex(s.backgroundColor) ? s.backgroundColor : d.backgroundColor,
    fontFamily: s.fontFamily && s.fontFamily in FONTS ? s.fontFamily : d.fontFamily,
    fontSize: clamp(s.fontSize, SIZE_MIN, SIZE_MAX, d.fontSize),
    showGuides: typeof s.showGuides === 'boolean' ? s.showGuides : d.showGuides,
    skipCodeBlocks: typeof s.skipCodeBlocks === 'boolean' ? s.skipCodeBlocks : d.skipCodeBlocks,
    latexEquations: s.latexEquations === 'raw' ? 'raw' : 'marker',
    pauseAtChapter: typeof s.pauseAtChapter === 'boolean' ? s.pauseAtChapter : d.pauseAtChapter,
    sessionMinutes: SESSION_OPTIONS.find((n) => n === s.sessionMinutes) ?? d.sessionMinutes,
    pageFont: s.pageFont && s.pageFont in FONTS ? s.pageFont : d.pageFont,
    pageSize: clamp(s.pageSize, PAGE_SIZE_MIN, PAGE_SIZE_MAX, d.pageSize),
    pageMargin: s.pageMargin && s.pageMargin in PAGE_MARGINS ? s.pageMargin : d.pageMargin,
    pageLeading: LEADINGS.find((n) => n === s.pageLeading) ?? d.pageLeading,
    pageTheme: s.pageTheme && s.pageTheme in PAGE_THEMES ? s.pageTheme : d.pageTheme,
    pageFooter: s.pageFooter === 'libro' || s.pageFooter === 'pct' ? s.pageFooter : 'capitulo',
  };
}

export const saveSettings = (s: Settings) => write(SETTINGS_KEY, s);

export function loadLibrary(): LibraryEntry[] {
  const list = read<LibraryEntry[]>(LIBRARY_KEY);
  return Array.isArray(list) ? list.filter((e) => e && typeof e.id === 'string') : [];
}

export function upsertEntry(entry: LibraryEntry): { library: LibraryEntry[]; saved: boolean } {
  const library = [entry, ...loadLibrary().filter((e) => e.id !== entry.id)].slice(0, MAX_ENTRIES);
  return { library, saved: write(LIBRARY_KEY, library) };
}

export function removeEntry(id: string): LibraryEntry[] {
  const library = loadLibrary().filter((e) => e.id !== id);
  write(LIBRARY_KEY, library);
  return library;
}

/** Identidad estable de un archivo sin leer su contenido (FNV-1a de nombre|tamaño|fecha). */
export function entryId(name: string, sizeBytes: number, lastModified: number): string {
  let h = 0x811c9dc5;
  for (const c of `${name}|${sizeBytes}|${lastModified}`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193);
  return (h >>> 0).toString(36);
}
