// EPUB 2 y 3: OPF (metadatos, spine, portada) + índice (nav o NCX). El índice del libro manda sobre
// la estructura; si no trae, se infiere como en los .md convertidos.
import { htmlBlocks } from './html';
import { inferStructure } from './structure';
import { makeDocument, type Block, type ParsedDocument } from './types';
import { openZip, ZipError, type Zip } from './zip';

interface TocEntry { title: string; level: number; file: string; anchor: string }

const xml = (text: string) => new DOMParser().parseFromString(text, 'application/xml');
const byTag = (root: Document | Element, tag: string) =>
  Array.from(root.getElementsByTagName('*')).filter((e) => e.localName === tag);
const dirOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);

/** Resuelve «../Text/cap1.xhtml#s2» relativo a la carpeta del documento que lo cita. */
export function resolveHref(base: string, href: string): { file: string; anchor: string } {
  const [rawPath, anchor = ''] = href.split('#');
  let path = rawPath ? dirOf(base) + rawPath : base;
  try { path = decodeURIComponent(path); } catch { /* deja el href tal cual */ }
  const out: string[] = [];
  for (const part of path.split('/')) {
    if (part === '..') out.pop();
    else if (part && part !== '.') out.push(part);
  }
  return { file: out.join('/'), anchor };
}

function parseNav(doc: Document, base: string): TocEntry[] {
  const navs = byTag(doc, 'nav');
  const nav = navs.find((n) => /toc/.test(n.getAttribute('epub:type') ?? n.getAttributeNS('http://www.idpf.org/2007/ops', 'type') ?? '')) ?? navs[0];
  if (!nav) return [];
  const out: TocEntry[] = [];
  const walk = (ol: Element, level: number) => {
    for (const li of Array.from(ol.children).filter((c) => c.localName === 'li')) {
      const a = Array.from(li.children).find((c) => c.localName === 'a' || c.localName === 'span');
      const href = a?.getAttribute('href');
      const title = a?.textContent?.replace(/\s+/g, ' ').trim();
      if (href && title) out.push({ title, level, ...resolveHref(base, href) });
      const sub = Array.from(li.children).find((c) => c.localName === 'ol');
      if (sub) walk(sub, level + 1);
    }
  };
  const ol = byTag(nav, 'ol')[0];
  if (ol) walk(ol, 1);
  return out;
}

function parseNcx(doc: Document, base: string): TocEntry[] {
  const out: TocEntry[] = [];
  const walk = (parent: Element, level: number) => {
    for (const np of Array.from(parent.children).filter((c) => c.localName === 'navPoint')) {
      const title = byTag(np, 'text')[0]?.textContent?.replace(/\s+/g, ' ').trim();
      const src = byTag(np, 'content')[0]?.getAttribute('src');
      if (title && src) out.push({ title, level, ...resolveHref(base, src) });
      walk(np, level + 1);
    }
  };
  const map = byTag(doc, 'navMap')[0];
  if (map) walk(map, 1);
  return out;
}

const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i;
/** XHTML → algo que el lector de HTML entienda: en HTML, `<script/>` o `<title/>` no se cierran solos
 * y se tragan el capítulo entero (EPUB de Kobo). Sin <link>/<img>: el texto no los necesita. */
export function xhtmlForHtml(src: string) {
  return src
    .replace(/<link\b[^>]*>|<img\b[^>]*>/gi, '')
    .replace(/<script\b[^>]*\/>|<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<([a-zA-Z][\w:.-]*)(\s[^<>]*?)?\/>/g, (m, tag: string, attrs = '') => (VOID.test(tag) ? m : `<${tag}${attrs}></${tag}>`));
}

const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();

const BLOCK = /^(address|article|aside|blockquote|body|dd|div|dl|dt|figcaption|figure|footer|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|table|tbody|td|th|thead|tr|ul)$/;
const KIND_OF = (tag: string): Block['kind'] =>
  /^h[1-6]$/.test(tag) ? 'heading' : tag === 'li' ? 'list' : tag === 'blockquote' ? 'quote' : tag === 'pre' ? 'code' : 'paragraph';

/** Renglones sueltos (libros que vienen de un PDF: texto con <br/> y sin <p>) → párrafos.
 * Un renglón corto o que cierra con punto final termina el párrafo; los demás se unen. */
export function linesToParagraphs(lines: string[]): string[] {
  const clean = lines.map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (clean.length < 2) return clean;
  const sorted = clean.map((l) => l.length).sort((a, b) => a - b);
  const typical = sorted[Math.floor(sorted.length * 0.75)];
  const out: string[] = [];
  let cur = '';
  for (const line of clean) {
    cur = !cur ? line : cur.endsWith('-') && /^\p{Ll}/u.test(line) ? cur.slice(0, -1) + line : `${cur} ${line}`;
    if (line.length < typical * 0.7 || (/[.!?»"”:]$/.test(line) && line.length < typical * 0.9)) { out.push(cur); cur = ''; }
  }
  if (cur) out.push(cur);
  return out;
}

/** Recorre el capítulo en orden: bloques hoja tal cual y el texto suelto entre ellos, en párrafos. */
function walkBlocks(root: Element) {
  const out: { el: Element; block: Block }[] = [];
  let lines: string[] = [''];
  let anchor: Element | null = null;
  const flush = (next: Element) => {
    for (const text of linesToParagraphs(lines)) out.push({ el: anchor ?? next, block: { kind: 'paragraph', text } });
    lines = [''];
    anchor = null;
  };
  const visit = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 3) { lines[lines.length - 1] += child.textContent ?? ''; anchor ??= child.parentElement; continue; }
      if (!(child instanceof Element)) continue;
      const tag = child.localName.toLowerCase();
      if (/^(script|style|noscript|template)$/.test(tag)) continue;
      if (tag === 'br') { lines.push(''); continue; }
      if (!BLOCK.test(tag)) { lines[lines.length - 1] += child.textContent ?? ''; anchor ??= child; continue; }
      flush(child);
      if (child.querySelector('address,article,aside,blockquote,div,dl,figure,h1,h2,h3,h4,h5,h6,li,ol,p,pre,section,table,ul') || /<br/i.test(child.innerHTML)) visit(child);
      else if ((child.textContent ?? '').trim()) {
        out.push({ el: child, block: { kind: KIND_OF(tag), text: child.textContent ?? '', level: /^h[1-6]$/.test(tag) ? Number(tag[1]) : undefined } });
      }
    }
  };
  visit(root);
  flush(root);
  return out;
}

/** Bloques de un capítulo; si los <p> no cubren el texto (divs, texto suelto con <br/>), recorre todo. */
function chapterBlocks(doc: Document) {
  const body = doc.body ?? byTag(doc, 'body')[0] ?? doc.documentElement;
  const total = (body.textContent ?? '').replace(/\s+/g, '').length;
  const found = htmlBlocks(body, true);
  const covered = found.reduce((n, b) => n + b.block.text.replace(/\s+/g, '').length, 0);
  if (total === 0 || covered >= total * 0.6) return found;
  return walkBlocks(body);
}

export async function parseEpub(buf: ArrayBuffer, fileName: string): Promise<ParsedDocument> {
  const zip: Zip = openZip(buf);
  if (zip.has('META-INF/encryption.xml')) {
    const enc = await zip.text('META-INF/encryption.xml');
    if (/EncryptedData/.test(enc) && !/obfuscation|font/i.test(enc)) throw new ZipError('Este libro tiene protección (DRM) y no se puede abrir fuera de su tienda.');
  }
  const container = xml(await zip.text('META-INF/container.xml'));
  const opfPath = byTag(container, 'rootfile')[0]?.getAttribute('full-path');
  if (!opfPath) throw new ZipError('No encontré el contenido del libro (falta el OPF).');
  const opf = xml(await zip.text(opfPath));

  const manifest = new Map<string, { href: string; type: string; props: string }>();
  for (const it of byTag(opf, 'item')) {
    manifest.set(it.getAttribute('id') ?? '', {
      href: resolveHref(opfPath, it.getAttribute('href') ?? '').file,
      type: it.getAttribute('media-type') ?? '',
      props: it.getAttribute('properties') ?? '',
    });
  }
  const title = byTag(opf, 'title')[0]?.textContent?.trim();
  const author = byTag(opf, 'creator').map((c) => c.textContent?.trim()).filter(Boolean).join(', ') || undefined;

  // Portada: EPUB 3 (properties="cover-image") o EPUB 2 (<meta name="cover" content="id">).
  const coverId = byTag(opf, 'meta').find((m) => m.getAttribute('name') === 'cover')?.getAttribute('content');
  const coverItem = [...manifest.values()].find((m) => /cover-image/.test(m.props)) ?? (coverId ? manifest.get(coverId) : undefined);
  let cover: Blob | undefined;
  if (coverItem && /^image\//.test(coverItem.type) && zip.has(coverItem.href)) {
    cover = new Blob([(await zip.bytes(coverItem.href)) as BlobPart], { type: coverItem.type });
  }

  // Índice: nav de EPUB 3, si no NCX de EPUB 2.
  let toc: TocEntry[] = [];
  const navItem = [...manifest.values()].find((m) => /\bnav\b/.test(m.props));
  if (navItem && zip.has(navItem.href)) toc = parseNav(new DOMParser().parseFromString(await zip.text(navItem.href), 'text/html'), navItem.href);
  if (!toc.length) {
    const spineEl = byTag(opf, 'spine')[0];
    const ncx = manifest.get(spineEl?.getAttribute('toc') ?? '') ?? [...manifest.values()].find((m) => m.type === 'application/x-dtbncx+xml');
    if (ncx && zip.has(ncx.href)) toc = parseNcx(xml(await zip.text(ncx.href)), ncx.href);
  }
  // Un índice que solo apunta a la portada o a una sola entrada no sirve como estructura.
  const useToc = toc.length >= 2;
  const deepest = Math.min(5, Math.max(1, ...toc.map((t) => t.level)));

  const blocks: Block[] = [];
  const spine = byTag(opf, 'itemref')
    .filter((r) => r.getAttribute('linear') !== 'no')
    .map((r) => manifest.get(r.getAttribute('idref') ?? ''))
    .filter((m): m is NonNullable<typeof m> => !!m && /html|xml/.test(m.type) && !/\bnav\b/.test(m.props));
  for (const item of spine) {
    if (!zip.has(item.href)) continue;
    const html = xhtmlForHtml(await zip.text(item.href));
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const here = useToc ? toc.filter((t) => t.file === item.href) : [];
    const found = chapterBlocks(doc);
    // Cada entrada del índice se ancla al primer bloque en o después de su destino.
    const marks = new Map<number, TocEntry[]>();
    for (const t of here) {
      let at = 0;
      const target = t.anchor ? doc.getElementById(t.anchor) : null;
      if (target) {
        at = found.findIndex((f) => f.el === target || target.contains(f.el) ||
          !!(target.compareDocumentPosition(f.el) & Node.DOCUMENT_POSITION_FOLLOWING));
        if (at < 0) at = found.length;
      }
      marks.set(at, [...(marks.get(at) ?? []), t]);
    }
    const tocTitles = here.map((t) => norm(t.title));
    let lastMark = -10;
    for (let i = 0; i <= found.length; i++) {
      for (const t of marks.get(i) ?? []) { blocks.push({ kind: 'heading', text: t.title, level: t.level }); lastMark = i; }
      const f = found[i];
      if (!f) continue;
      if (useToc && f.block.kind === 'heading') {
        // El título que el índice ya puso no se repite (tampoco sus partes: «CAPÍTULO 1» + «Las
        // mentalidades» junto a la entrada «Capítulo 1. Las mentalidades»); los demás quedan debajo.
        const h = norm(f.block.text);
        if (h && tocTitles.some((t) => t === h || (i - lastMark <= 3 && t.includes(h)))) continue;
        blocks.push({ ...f.block, level: Math.min(6, deepest + 1) });
      } else blocks.push(f.block);
    }
  }
  const finalBlocks = useToc ? blocks : inferStructure(blocks);
  return { ...makeDocument(finalBlocks, fileName, 'epub', title), author, cover };
}
