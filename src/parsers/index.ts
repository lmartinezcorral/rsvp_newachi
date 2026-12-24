import { parseFb2 } from './fb2';
import { parseHtml } from './html';
import { parseLatex } from './latex';
import { parseMarkdown } from './markdown';
import { parsePlain } from './plain';
import { parseRtf } from './rtf';
import type { ParsedDocument } from './types';
import { isZip } from './zip';

export type { Block, ParsedDocument } from './types';

const PLAIN = ['txt', 'text', 'log', 'csv', 'json', 'rst', 'js', 'ts', 'py', 'java', 'c', 'cpp', 'cs', 'go', 'rs', 'sh', 'sql', 'yml', 'yaml', 'ini'];
/** Libros y documentos binarios: se leen en el navegador sin convertir. */
export const BOOKS = ['epub', 'pdf', 'docx', 'odt'];
export const SUPPORTED = ['tex', 'md', 'markdown', 'html', 'htm', 'xhtml', 'xml', 'fb2', 'rtf', ...BOOKS, ...PLAIN];
/** Formatos que solo la app de escritorio convierte (con Calibre o LibreOffice instalados). */
export const DESKTOP_ONLY = ['doc', 'mobi', 'azw3', 'prc'];
/** Con DRM de Amazon: nadie fuera de Kindle los abre. */
export const LOCKED = ['azw', 'kfx', 'kfx-zip', 'tpz'];
export const MAX_BYTES = 10 * 1024 * 1024; // RF-11: texto
export const MAX_BOOK_BYTES = 150 * 1024 * 1024; // libros binarios (PDF con imágenes pesan mucho)
export const FORMATS_LABEL = 'EPUB, PDF, Word (.docx), ODT, Markdown, texto, HTML, LaTeX, FB2 y RTF';

export function extensionOf(name: string): string {
  const m = name.toLowerCase().match(/\.([a-z0-9]+)$/);
  return m ? m[1] : '';
}

/** Sin extensión se trata como texto plano (RF-06). */
export function isSupported(name: string): boolean {
  const ext = extensionOf(name);
  return ext === '' || SUPPORTED.includes(ext);
}

/** BOM → UTF-8 estricto → windows-1252 (superset práctico de Latin-1). */
export function decode(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf);
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return new TextDecoder('utf-8').decode(b.subarray(3));
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2));
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch {
    return new TextDecoder('windows-1252').decode(b);
  }
}

/** Detecta binarios (PDF, imágenes renombradas) por bytes nulos al inicio. */
export function looksBinary(buf: ArrayBuffer): boolean {
  const b = new Uint8Array(buf, 0, Math.min(buf.byteLength, 4096));
  return b.includes(0) && !(b[0] === 0xff && b[1] === 0xfe) && !(b[0] === 0xfe && b[1] === 0xff);
}

export function parseText(text: string, fileName: string, opts: { equations?: 'marker' | 'raw' } = {}): ParsedDocument {
  const ext = extensionOf(fileName);
  if (ext === 'tex') return parseLatex(text, fileName, opts.equations);
  if (ext === 'md' || ext === 'markdown') return parseMarkdown(text, fileName);
  if (ext === 'html' || ext === 'htm' || ext === 'xhtml') return parseHtml(text, fileName, 'html');
  if (ext === 'fb2') return parseFb2(text, fileName);
  if (ext === 'rtf') return parseRtf(text, fileName);
  if (ext === 'xml') return parseHtml(text, fileName, 'xml');
  return parsePlain(text, fileName, ext);
}

export class ReadError extends Error {}
export interface ParseOptions { equations?: 'marker' | 'raw'; onProgress?: (done: number, total: number) => void; signal?: AbortSignal }

/** Por qué no se puede abrir, en palabras del lector; null si sí se puede. */
export function whyUnreadable(name: string): string | null {
  const ext = extensionOf(name);
  if (LOCKED.includes(ext)) return 'Este libro está protegido por Amazon (DRM) y no se puede abrir fuera de Kindle.';
  if (DESKTOP_ONLY.includes(ext)) return `Los archivos .${ext} se abren con la app de escritorio (convierte con Calibre o LibreOffice). En la web, guárdalo como ${ext === 'doc' ? '.docx' : '.epub'}.`;
  if (!isSupported(name)) return `Ese formato todavía no se puede leer. Formatos: ${FORMATS_LABEL}.`;
  return null;
}

/** Entrada única para cualquier archivo: binarios por su parser, texto por parseText. */
export async function parseFile(buf: ArrayBuffer, fileName: string, opts: ParseOptions = {}): Promise<ParsedDocument> {
  const ext = extensionOf(fileName);
  try {
    if (ext === 'epub') return await (await import('./epub')).parseEpub(buf, fileName);
    if (ext === 'docx') return await (await import('./office')).parseDocx(buf, fileName);
    if (ext === 'odt') return await (await import('./office')).parseOdt(buf, fileName);
    if (ext === 'pdf') return await (await import('./pdf')).parsePdf(buf, fileName, (p) => opts.onProgress?.(p.page, p.total), opts.signal);
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    throw new ReadError(e instanceof Error && /[áéíóú]|no /i.test(e.message) ? e.message : 'No pude leer este libro; puede estar dañado.');
  }
  if (isZip(buf)) throw new ReadError('Este archivo es un comprimido (.zip), no un documento.');
  if (looksBinary(buf)) throw new ReadError('Este archivo no parece texto; no se puede leer.');
  return parseText(decode(buf), fileName, opts);
}
