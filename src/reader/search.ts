import type { Token } from './tokenizer';
import type { Mark } from '../library/db';

/** Minúsculas y sin acentos: «Éxito» encuentra «exito» y viceversa. */
export const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export interface SearchResult { hits: number[]; more: boolean }

/** Busca una palabra o frase en todo el libro (cruza tokens) y devuelve los índices de token. */
export function searchTokens(tokens: Token[], query: string, limit = 500): SearchResult {
  const q = fold(query).replace(/\s+/g, ' ').trim();
  if (q.length < 2) return { hits: [], more: false };
  const offsets: number[] = [];
  let text = '';
  for (const t of tokens) { offsets.push(text.length); text += fold(t.text) + ' '; }
  const hits: number[] = [];
  for (let at = text.indexOf(q); at >= 0; at = text.indexOf(q, at + 1)) {
    // Desde el inicio de una palabra, como Kindle: «sol» halla «sol» y «soleado», no «consola».
    if (at > 0 && /[\p{L}\p{N}]/u.test(text[at - 1])) continue;
    let lo = 0, hi = offsets.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (offsets[mid] <= at) lo = mid; else hi = mid - 1; }
    if (hits[hits.length - 1] !== lo) hits.push(lo);
    if (hits.length > limit) return { hits: hits.slice(0, limit), more: true };
  }
  return { hits, more: false };
}

/** Subrayados y notas de un libro, por capítulo, listos para guardar como .md. */
export function marksToMarkdown(title: string, author: string | undefined, marks: Mark[]): string {
  const out = [`# Subrayados de «${title}»`, ''];
  if (author) out.push(`*${author}*`, '');
  let section: string | undefined;
  for (const m of [...marks].sort((a, b) => a.start - b.start)) {
    if (m.section !== section) { section = m.section; if (section) out.push(`## ${section}`, ''); }
    out.push(`> ${m.text}`, '');
    if (m.note) out.push(`**Nota:** ${m.note}`, '');
  }
  return out.join('\n').trimEnd() + '\n';
}
