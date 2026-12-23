import type { ParsedDocument } from '../parsers';

export interface Token {
  text: string;
  blockIndex: number;
  word: number; // índice de su primera palabra en el documento: posición estable aunque cambie «palabras por golpe»
  isHeading: boolean;
  endsSentence: boolean;
  endsClause: boolean;
  isNumber: boolean;
  orpIndex: number;
  durationFactor: number; // multiplicador sobre 60000/ppm
}

// Factores de pausa (02-arquitectura §5.3). Afinables, pero siempre aquí y probados.
export const PAUSE = {
  LONG_WORD_LEN: 8,
  LONG_STEP_LETTERS: 4,
  LONG_STEP: 0.15,
  LONG_MAX: 0.6,
  SHORT_LEN: 3,
  SHORT: 0.85,
  NUMBER: 1.4,
  CLAUSE: 1.5,
  SENTENCE: 2.2,
  HEADING: 2.5,
  ORP_RATIO: 0.35,
} as const;

const LETTER = /[\p{L}\p{N}]/u;
const CLOSERS = `["'”’»)\\]]*$`;
const SENTENCE_END = new RegExp(`[.?!…]${CLOSERS}`);
const CLAUSE_END = new RegExp(`[,;:—–]${CLOSERS}`);

/** Letra focal ≈35% de la parte útil de la palabra (sin puntuación de borde). */
export function orpIndex(word: string): number {
  const chars = Array.from(word);
  let start = chars.findIndex((c) => LETTER.test(c));
  if (start < 0) return 0;
  let end = chars.length - 1;
  while (end > start && !LETTER.test(chars[end])) end--;
  const len = end - start + 1;
  return start + Math.min(len - 1, Math.floor(len * PAUSE.ORP_RATIO));
}

function wordFactor(word: string): number {
  const letters = Array.from(word).filter((c) => LETTER.test(c)).length;
  let f = 1;
  if (letters > PAUSE.LONG_WORD_LEN) {
    f += Math.min(PAUSE.LONG_MAX, Math.ceil((letters - PAUSE.LONG_WORD_LEN) / PAUSE.LONG_STEP_LETTERS) * PAUSE.LONG_STEP);
  } else if (letters > 0 && letters <= PAUSE.SHORT_LEN) {
    f *= PAUSE.SHORT;
  }
  if (/\d/.test(word) && /^[^\p{L}]*$/u.test(word)) f *= PAUSE.NUMBER;
  if (SENTENCE_END.test(word)) f *= PAUSE.SENTENCE;
  else if (CLAUSE_END.test(word)) f *= PAUSE.CLAUSE;
  return f;
}

export function tokenize(doc: ParsedDocument, opts: { chunkSize?: number; skipCode?: boolean } = {}): Token[] {
  const chunk = opts.chunkSize ?? 1;
  const tokens: Token[] = [];
  let wordBase = 0;
  doc.blocks.forEach((block, blockIndex) => {
    const words = block.text.split(/\s+/).filter(Boolean);
    const base = wordBase;
    wordBase += words.length;
    if (opts.skipCode && block.kind === 'code') return;
    const isHeading = block.kind === 'heading';
    for (let i = 0; i < words.length; i += chunk) {
      const group = words.slice(i, i + chunk);
      const text = group.join(' ');
      const last = i + chunk >= words.length;
      let factor = group.reduce((sum, w) => sum + wordFactor(w), 0);
      if (isHeading) factor *= last ? PAUSE.HEADING : 1.2;
      else if (last && !SENTENCE_END.test(text)) factor *= PAUSE.SENTENCE; // fin de bloque = fin de idea
      tokens.push({
        text,
        blockIndex,
        word: base + i,
        isHeading,
        endsSentence: SENTENCE_END.test(text) || last,
        endsClause: CLAUSE_END.test(text),
        isNumber: group.every((w) => /\d/.test(w) && /^[^\p{L}]*$/u.test(w)),
        orpIndex: orpIndex(text),
        durationFactor: factor,
      });
    }
  });
  return tokens;
}

/** Milisegundos de un token a cierta velocidad. */
export const tokenMs = (t: Token, wpm: number) => (60000 / wpm) * t.durationFactor;

/** Índice del inicio de la oración anterior/siguiente (RF-15). */
export function sentenceStart(tokens: Token[], from: number, dir: -1 | 1): number {
  if (dir === 1) {
    for (let i = from; i < tokens.length - 1; i++) if (tokens[i].endsSentence) return i + 1;
    return tokens.length - 1;
  }
  const back = (i: number) => { while (i > 0 && !tokens[i - 1].endsSentence) i--; return i; };
  const start = back(from);
  // Ya al inicio de la oración (o casi): saltar a la anterior.
  return from - start <= 1 && start > 0 ? back(start - 1) : start;
}

/** Token que contiene (o sigue a) cierta palabra del documento. */
export function tokenAtWord(tokens: Token[], word: number): number {
  let lo = 0;
  let hi = tokens.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (tokens[mid].word <= word) lo = mid;
    else hi = mid - 1;
  }
  return Math.max(0, lo);
}

/** Inicio del párrafo (bloque) que contiene el token: para que la barra de avance caiga en lugares con sentido. */
export function blockStart(tokens: Token[], index: number): number {
  let i = Math.max(0, Math.min(tokens.length - 1, index));
  while (i > 0 && tokens[i - 1].blockIndex === tokens[i].blockIndex) i--;
  return i;
}
