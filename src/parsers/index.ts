import { parseHtml } from './html';
import { parseLatex } from './latex';
import { parseMarkdown } from './markdown';
import { parsePlain } from './plain';
import type { ParsedDocument } from './types';

export type { Block, ParsedDocument } from './types';

const PLAIN = ['txt', 'text', 'log', 'csv', 'json', 'rst', 'js', 'ts', 'py', 'java', 'c', 'cpp', 'cs', 'go', 'rs', 'sh', 'sql', 'yml', 'yaml', 'ini'];
export const SUPPORTED = ['tex', 'md', 'markdown', 'html', 'htm', 'xml', ...PLAIN];
export const MAX_BYTES = 10 * 1024 * 1024; // RF-11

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
  if (ext === 'html' || ext === 'htm') return parseHtml(text, fileName, 'html');
  if (ext === 'xml') return parseHtml(text, fileName, 'xml');
  return parsePlain(text, fileName, ext);
}
