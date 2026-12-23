import { inferStructure } from './structure';
import { makeDocument, type Block } from './types';

/** Quita marcas inline de Markdown y deja solo el texto legible. */
export function stripInline(s: string): string {
  return s
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1') // imagen → alt
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1') // enlace → texto
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1') // enlace por referencia
    .replace(/<(https?:[^>]+)>/g, '$1')
    .replace(/<[^>]+>/g, '') // HTML embebido
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*{1,3}([^*]+?)\*{1,3}/g, '$1')
    .replace(/(^|[^\w])_{1,3}([^_]+?)_{1,3}(?=[^\w]|$)/g, '$1$2')
    .replace(/~~([^~]+)~~/g, '$1');
}

export function parseMarkdown(text: string, fileName: string) {
  // Exportaciones de Kindle/Calibre traen «**Title:** …» al inicio.
  const declared = text.slice(0, 2000).match(/^\*\*(?:Title|Título):\*\*\s*(.+)$/m)?.[1];
  const lines = text.replace(/\r\n?/g, '\n').replace(/^---\n[\s\S]*?\n---\n/, '').split('\n');
  const blocks: Block[] = [];
  let para: string[] = [];
  let quote: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ kind: 'paragraph', text: stripInline(para.join(' ')) });
    if (quote.length) blocks.push({ kind: 'quote', text: stripInline(quote.join(' ')) });
    para = [];
    quote = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = line.match(/^\s*(```|~~~)/);
    if (fence) {
      flush();
      const code: string[] = [];
      while (++i < lines.length && !lines[i].trim().startsWith(fence[1])) code.push(lines[i]);
      blocks.push({ kind: 'code', text: code.join('\n') });
      continue;
    }
    if (!line.trim()) { flush(); continue; }
    if (para.length === 1 && /^(=+|-+)\s*$/.test(line)) {
      blocks.push({ kind: 'heading', level: line.trim()[0] === '=' ? 1 : 2, text: stripInline(para[0]) });
      para = [];
      continue;
    }
    if (/^\s*([-*_]\s*){3,}$/.test(line)) { flush(); continue; } // regla horizontal
    const h = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (h) { flush(); blocks.push({ kind: 'heading', level: h[1].length, text: stripInline(h[2]) }); continue; }
    const li = line.match(/^\s*(?:[-*+]|\d+[.)])\s+(.*)$/);
    if (li) { flush(); blocks.push({ kind: 'list', text: stripInline(li[1]) }); continue; }
    const q = line.match(/^\s*>\s?(.*)$/);
    if (q) { if (para.length) flush(); quote.push(q[1]); continue; }
    if (/^\s*\|?\s*:?-{3,}/.test(line) && line.includes('|')) continue; // separador de tabla
    if (quote.length) flush();
    para.push(line.replace(/\|/g, ' '));
  }
  flush();
  return makeDocument(inferStructure(blocks), fileName, 'md', declared && stripInline(declared));
}
