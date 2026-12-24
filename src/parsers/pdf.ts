// PDF con pdf.js, cargado solo cuando se abre un PDF (ponytail: ~1.7 MB que nadie más paga).
// pdf.js da trozos de texto con posición; aquí se arman líneas → párrafos → capítulos.
import { inferStructure } from './structure';
import { makeDocument, type Block, type ParsedDocument } from './types';

export interface PdfLine { text: string; y: number; x: number; size: number; width: number }
export interface PdfPage { lines: PdfLine[]; height: number }
export interface PdfOutline { title: string; level: number; page: number }

export class PdfError extends Error {}

const PAGE_NUM = /^(p[áa]g(ina)?\.?\s*)?(\d{1,4}|[ivxlcdm]{1,7})$/i;
const pattern = (s: string) => s.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().toLowerCase();

function mode(values: number[]): number {
  const count = new Map<number, number>();
  for (const v of values) count.set(v, (count.get(v) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10;
}

/** Arma bloques a partir de las líneas de cada página. Puro, para poder probarlo sin pdf.js. */
export function pdfToBlocks(pages: PdfPage[], outline: PdfOutline[] = []): Block[] {
  // Encabezados y pies repetidos (título del libro, «Capítulo 3», número de página).
  const edge = (l: PdfLine, p: PdfPage) => l.y > p.height * 0.92 || l.y < p.height * 0.08;
  const seen = new Map<string, number>();
  for (const p of pages) {
    for (const key of new Set(p.lines.filter((l) => edge(l, p)).map((l) => pattern(l.text)))) seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  const repeated = (l: PdfLine, p: PdfPage) =>
    edge(l, p) && (PAGE_NUM.test(l.text.trim()) || (pages.length >= 4 && (seen.get(pattern(l.text)) ?? 0) >= Math.max(3, pages.length * 0.3)));

  const all = pages.flatMap((p) => p.lines.filter((l) => !repeated(l, p)));
  const body = mode(all.map((l) => Math.round(l.size)));
  const bigger = [...new Set(all.map((l) => Math.round(l.size)).filter((s) => s >= body * 1.18))].sort((a, b) => b - a);
  const headingLevel = (l: PdfLine) => {
    const i = bigger.indexOf(Math.round(l.size));
    return i < 0 || l.text.length > 120 || /[.,;]$/.test(l.text) ? 0 : Math.min(3, i + 1);
  };
  const outlineAt = new Map<number, PdfOutline[]>();
  for (const o of outline) outlineAt.set(o.page, [...(outlineAt.get(o.page) ?? []), o]);
  const outlineDepth = Math.max(0, ...outline.map((o) => o.level));
  const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();

  const blocks: Block[] = [];
  let para = '';
  const flush = () => { if (para.trim()) blocks.push({ kind: 'paragraph', text: para.trim() }); para = ''; };
  pages.forEach((p, pi) => {
    const marks = outlineAt.get(pi) ?? [];
    if (marks.length) flush();
    for (const o of marks) blocks.push({ kind: 'heading', text: o.title, level: o.level });
    const titles = marks.map((o) => norm(o.title));
    const lines = p.lines.filter((l) => !repeated(l, p));
    const widest = Math.max(1, ...lines.map((l) => l.width));
    const left = Math.min(...lines.map((l) => l.x));
    lines.forEach((l, li) => {
      const text = l.text.replace(/\s+/g, ' ').trim();
      if (!text) return;
      // Título del índice repetido al inicio de su página: ya está puesto.
      if (li < 4 && titles.some((t) => t === norm(text) || (norm(text).length > 3 && t.includes(norm(text))))) return;
      const level = headingLevel(l);
      if (level) {
        flush();
        const prev = blocks[blocks.length - 1];
        // Un título partido en dos líneas del mismo tamaño se une.
        if (prev?.kind === 'heading' && prev.level === level + outlineDepth && li > 0 && headingLevel(lines[li - 1]) === level) prev.text += ` ${text}`;
        else blocks.push({ kind: 'heading', text, level: level + outlineDepth });
        return;
      }
      const prev = lines[li - 1];
      const gap = prev ? prev.y - l.y : 0;
      const indented = l.x - left > body * 1.2;
      const prevShort = prev ? prev.width < widest * 0.72 && /[.!?:»"”)]$/.test(prev.text.trim()) : false;
      if (para && (gap > l.size * 1.9 || indented || prevShort)) flush();
      if (para.endsWith('-') && /^\p{Ll}/u.test(text)) para = para.slice(0, -1) + text; // guion de corte
      else para += (para ? ' ' : '') + text;
    });
    // Un párrafo sigue en la página siguiente si no terminó en punto.
    if (/[.!?:»"”)]$/.test(para.trim())) flush();
  });
  flush();
  return blocks;
}

export interface PdfProgress { page: number; total: number }

export async function parsePdf(
  buf: ArrayBuffer, fileName: string, onProgress?: (p: PdfProgress) => void, signal?: AbortSignal,
): Promise<ParsedDocument> {
  const pdfjs = await import('pdfjs-dist');
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  }
  const task = pdfjs.getDocument({ data: new Uint8Array(buf), disableFontFace: true });
  let pdf;
  try {
    pdf = await task.promise;
  } catch (e) {
    if ((e as Error)?.name === 'PasswordException') throw new PdfError('Este PDF tiene contraseña; ábrelo en otro programa y guárdalo sin ella.');
    throw new PdfError('No pude abrir este PDF; puede estar dañado.');
  }
  try {
    const pages: PdfPage[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      if (signal?.aborted) throw new DOMException('Cancelado', 'AbortError');
      const page = await pdf.getPage(n);
      const height = page.view[3] - page.view[1];
      const content = await page.getTextContent();
      const lines: PdfLine[] = [];
      let cur: PdfLine | null = null;
      for (const it of content.items) {
        if (!('str' in it)) continue;
        // Fuentes sin tabla Unicode dejan caracteres de control (p. ej. ligaduras «ti» como \u0000).
        const str = it.str.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
        const [, , c, d, x, y] = it.transform as number[];
        const size = Math.round(Math.hypot(c, d) * 10) / 10 || it.height;
        if (!cur || Math.abs(cur.y - y) > size * 0.5) {
          if (cur) lines.push(cur);
          cur = { text: str, y, x, size, width: it.width };
        } else {
          const space = cur.text && !/\s$/.test(cur.text) && !/^\s/.test(str) && x - (cur.x + cur.width) > size * 0.15 ? ' ' : '';
          cur.text += space + str;
          cur.width = x + it.width - cur.x;
          cur.size = Math.max(cur.size, size);
        }
        if (it.hasEOL && cur) { lines.push(cur); cur = null; }
      }
      if (cur) lines.push(cur);
      pages.push({ lines: lines.filter((l) => l.text.trim()), height });
      page.cleanup();
      onProgress?.({ page: n, total: pdf.numPages });
    }

    const outline: PdfOutline[] = [];
    const walk = async (items: Awaited<ReturnType<typeof pdf.getOutline>> | null, level: number) => {
      for (const o of items ?? []) {
        try {
          const dest = typeof o.dest === 'string' ? await pdf.getDestination(o.dest) : o.dest;
          if (dest?.[0]) outline.push({ title: o.title.trim(), level: Math.min(4, level), page: await pdf.getPageIndex(dest[0]) });
        } catch { /* destino roto: se omite */ }
        if (level < 3) await walk(o.items, level + 1);
      }
    };
    await walk(await pdf.getOutline().catch(() => null), 1);
    const useOutline = outline.length >= 2;
    const blocks = pdfToBlocks(pages, useOutline ? outline : []);
    const words = blocks.reduce((n, b) => n + (b.text.match(/\S+/g)?.length ?? 0), 0);
    if (words < Math.max(20, pdf.numPages * 5)) throw new PdfError('Este PDF parece escaneado (son imágenes, no texto); no tengo texto que leer.');
    const meta = await pdf.getMetadata().catch(() => null);
    const info = (meta?.info ?? {}) as { Title?: string; Author?: string };
    const doc = makeDocument(useOutline ? blocks : inferStructure(blocks), fileName, 'pdf', info.Title && !/^untitled|\.(docx?|pdf)$/i.test(info.Title) ? info.Title : undefined);
    return { ...doc, author: info.Author?.trim() || undefined };
  } finally {
    void task.destroy();
  }
}
