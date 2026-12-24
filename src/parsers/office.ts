// Documentos de oficina: DOCX (Word) y ODT (LibreOffice). Los títulos salen de los estilos.
import { inferStructure } from './structure';
import { makeDocument, type Block, type ParsedDocument } from './types';
import { openZip, ZipError } from './zip';

const xml = (text: string) => new DOMParser().parseFromString(text, 'application/xml');
const all = (root: Document | Element, tag: string) => Array.from(root.getElementsByTagName('*')).filter((e) => e.localName === tag);
const attr = (el: Element | undefined, name: string) =>
  el ? (Array.from(el.attributes).find((a) => a.localName === name || a.name.endsWith(`:${name}`))?.value ?? null) : null;

/** «Heading 2», «Título 2», «heading2», «Title» → nivel; otro estilo → 0. */
export function styleLevel(name: string): number {
  const n = name.toLowerCase().replace(/\s+/g, '');
  if (/^(title|t[ií]tulo)$/.test(n)) return 1;
  const m = n.match(/^(heading|t[ií]tulo|encabezado|ttulo)(\d)$/);
  return m ? Math.min(6, Number(m[2])) : 0;
}

async function core(zip: ReturnType<typeof openZip>, path: string) {
  if (!zip.has(path)) return {};
  const d = xml(await zip.text(path));
  const title = all(d, 'title')[0]?.textContent?.trim() || undefined;
  const author = (all(d, 'creator')[0] ?? all(d, 'initial-creator')[0])?.textContent?.trim() || undefined;
  return { title, author };
}

export async function parseDocx(buf: ArrayBuffer, fileName: string): Promise<ParsedDocument> {
  const zip = openZip(buf);
  if (!zip.has('word/document.xml')) throw new ZipError('Este .docx no tiene el contenido donde Word lo guarda.');
  const styles = new Map<string, number>();
  if (zip.has('word/styles.xml')) {
    for (const s of all(xml(await zip.text('word/styles.xml')), 'style')) {
      const id = attr(s, 'styleId');
      const name = attr(all(s, 'name')[0], 'val') ?? '';
      if (id) styles.set(id, styleLevel(name) || styleLevel(id));
    }
  }
  const doc = xml(await zip.text('word/document.xml'));
  const blocks: Block[] = [];
  for (const p of all(doc, 'p')) {
    const pPr = all(p, 'pPr')[0];
    const styleId = attr(all(pPr ?? p, 'pStyle')[0], 'val') ?? '';
    const outline = attr(pPr ? all(pPr, 'outlineLvl')[0] : undefined, 'val');
    const level = styles.get(styleId) ?? styleLevel(styleId) ?? 0;
    let text = '';
    for (const n of Array.from(p.getElementsByTagName('*'))) {
      if (n.localName === 't') text += n.textContent ?? '';
      else if (n.localName === 'tab' || n.localName === 'br') text += ' ';
    }
    if (!text.trim()) continue;
    const lvl = level || (outline !== null && Number(outline) < 6 ? Number(outline) + 1 : 0);
    const isList = !!(pPr && all(pPr, 'numPr').length);
    blocks.push(lvl ? { kind: 'heading', text, level: lvl } : { kind: isList ? 'list' : 'paragraph', text });
  }
  const meta = await core(zip, 'docProps/core.xml');
  const structured = blocks.some((b) => b.kind === 'heading') ? blocks : inferStructure(blocks);
  return { ...makeDocument(structured, fileName, 'docx', meta.title), author: meta.author };
}

export async function parseOdt(buf: ArrayBuffer, fileName: string): Promise<ParsedDocument> {
  const zip = openZip(buf);
  if (!zip.has('content.xml')) throw new ZipError('Este .odt no tiene contenido legible.');
  const doc = xml(await zip.text('content.xml'));
  const blocks: Block[] = [];
  const text = (el: Element): string =>
    Array.from(el.childNodes).map((n) => {
      if (n.nodeType === 3) return n.textContent ?? '';
      const e = n as Element;
      if (e.localName === 's' || e.localName === 'tab' || e.localName === 'line-break') return ' ';
      if (e.localName === 'note') return ''; // notas al pie: fuera del flujo de lectura
      return text(e);
    }).join('');
  const bodyText = all(doc, 'text')[0] ?? doc.documentElement;
  for (const el of Array.from(bodyText.getElementsByTagName('*'))) {
    if (el.localName !== 'h' && el.localName !== 'p') continue;
    if (el.parentElement && ['p', 'h', 'note-body'].includes(el.parentElement.localName)) continue;
    const t = text(el);
    if (!t.trim()) continue;
    if (el.localName === 'h') blocks.push({ kind: 'heading', text: t, level: Math.min(6, Number(attr(el, 'outline-level') ?? 1) || 1) });
    else blocks.push({ kind: el.parentElement?.localName === 'list-item' ? 'list' : 'paragraph', text: t });
  }
  const meta = await core(zip, 'meta.xml');
  const structured = blocks.some((b) => b.kind === 'heading') ? blocks : inferStructure(blocks);
  return { ...makeDocument(structured, fileName, 'odt', meta.title), author: meta.author };
}
