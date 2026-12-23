import type { ParsedDocument } from '../parsers';
import { tokenMs, type Token } from './tokenizer';

export interface Section {
  title: string;
  level: number; // 1 = capítulo (o el nivel más alto del documento), 2+ = apartado
  start: number; // primer token
  end: number; // primer token de la siguiente sección del mismo nivel o superior (exclusivo)
  chapter: boolean; // cuenta para «pausa al terminar el capítulo»
  front: boolean; // preliminares: portada, créditos, índice impreso
}

/** Donde suele empezar «el libro de verdad». */
const MAIN = /^(pr[oó]logo|prefacio|introducci[oó]n|introduction|foreword|preface|cap[ií]tulo\s+(1|uno|i|primero)\b|chapter\s+(1|one|i)\b|parte\s+(1|i|primera)\b|part\s+(1|one|i)\b|primera parte|1\b)/i;

/**
 * Secciones a partir de los títulos del documento. Lo que haya antes del primer título es «Inicio»
 * (portada, créditos…). El nivel de capítulo es el más alto que aparece en el documento.
 */
export function buildSections(doc: ParsedDocument, tokens: Token[]): Section[] {
  const heads: { title: string; level: number; start: number }[] = [];
  let lastBlock = -1;
  tokens.forEach((t, i) => {
    if (!t.isHeading || t.blockIndex === lastBlock) return;
    lastBlock = t.blockIndex;
    heads.push({ title: doc.blocks[t.blockIndex].text, level: doc.blocks[t.blockIndex].level ?? 1, start: i });
  });
  if (!heads.length) return [];
  const top = Math.min(...heads.map((h) => h.level));
  if (heads[0].start > 0) heads.unshift({ title: 'Inicio', level: top, start: 0 });

  const firstMain = heads.findIndex((h) => h.level === top && MAIN.test(h.title.trim()));
  return heads.map((h, i) => {
    let end = tokens.length;
    for (let j = i + 1; j < heads.length; j++) if (heads[j].level <= h.level) { end = heads[j].start; break; }
    const front = firstMain > 0 && i < firstMain;
    return { title: h.title, level: h.level, start: h.start, end, chapter: h.level === top, front };
  });
}

/** Sección más profunda que contiene el token (la del título más cercano hacia atrás). */
export function sectionAt(sections: Section[], index: number): Section | undefined {
  let found: Section | undefined;
  for (const s of sections) {
    if (s.start > index) break;
    if (index < s.end) found = s;
  }
  return found;
}

/** Capítulo (nivel superior) que contiene el token. */
export function chapterAt(sections: Section[], index: number): Section | undefined {
  let found: Section | undefined;
  for (const s of sections) {
    if (s.start > index) break;
    if (s.chapter) found = s;
  }
  return found;
}

/** Primer capítulo después de los preliminares, si el documento los tiene. */
export function mainStart(sections: Section[]): Section | undefined {
  const i = sections.findIndex((s) => s.chapter && !s.front);
  return i > 0 && sections.slice(0, i).some((s) => s.front) ? sections[i] : undefined;
}

export function spanMs(tokens: Token[], from: number, to: number, wpm: number): number {
  let ms = 0;
  for (let i = from; i < to && i < tokens.length; i++) ms += tokenMs(tokens[i], wpm);
  return ms;
}
