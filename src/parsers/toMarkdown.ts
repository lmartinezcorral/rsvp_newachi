import type { ParsedDocument } from './types';

// Un párrafo que empieza como sintaxis de Markdown se escapa para que no cambie de tipo al releerlo.
const escape = (t: string) => t.replace(/^(#{1,6}\s|>|[-*+]\s|\d+[.)]\s|```)/, '\\$1');

/** Documento → Markdown con los capítulos como títulos `#`. Los metadatos van como en la biblioteca
 *  convertida (`**Título:**`), que parseMarkdown ya reconoce al volver a abrirlo. */
export function toMarkdown(doc: ParsedDocument): string {
  const out: string[] = [`**Título:** ${doc.title}`];
  if (doc.author) out.push(`**Autor:** ${doc.author}`);
  out.push('');
  for (const b of doc.blocks) {
    if (b.kind === 'heading') out.push(`${'#'.repeat(Math.min(6, b.level ?? 1))} ${b.text}`);
    else if (b.kind === 'list') out.push(`- ${b.text}`);
    else if (b.kind === 'quote') out.push(`> ${b.text}`);
    else if (b.kind === 'code') out.push('```', b.text, '```');
    else out.push(escape(b.text));
    out.push('');
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

/** «Mindset: la actitud del éxito.epub» → «mindset_la_actitud_del_exito.md». */
export function markdownName(fileName: string): string {
  const stem = fileName.replace(/\.[^.]+$/, '').replace(/\s*\((z-library|z-lib)[^)]*\)/gi, '');
  const ascii = stem.normalize('NFD').replace(/\p{M}/gu, '');
  return `${ascii.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase().slice(0, 80) || 'documento'}.md`;
}
