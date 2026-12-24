// FictionBook 2 (.fb2): XML con <section>/<title> anidados y la portada en base64.
import { makeDocument, type Block, type ParsedDocument } from './types';

const kids = (el: Element) => Array.from(el.children);
const clean = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();

export function parseFb2(text: string, fileName: string): ParsedDocument {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const q = (root: Element | Document, tag: string) => Array.from(root.getElementsByTagName('*')).filter((e) => e.localName === tag);
  const info = q(doc, 'title-info')[0];
  const title = info && q(info, 'book-title')[0] ? clean(q(info, 'book-title')[0]) : undefined;
  const author = info ? q(info, 'author').map((a) => ['first-name', 'middle-name', 'last-name'].map((t) => q(a, t)[0]).filter(Boolean).map((e) => clean(e!)).join(' ')).filter(Boolean).join(', ') : '';

  const blocks: Block[] = [];
  const walk = (el: Element, depth: number) => {
    for (const c of kids(el)) {
      const tag = c.localName;
      if (tag === 'section') walk(c, depth + 1);
      else if (tag === 'title') blocks.push({ kind: 'heading', text: kids(c).map(clean).join(' · ') || clean(c), level: Math.max(1, Math.min(6, depth)) });
      else if (tag === 'subtitle') blocks.push({ kind: 'heading', text: clean(c), level: Math.min(6, depth + 1) });
      else if (tag === 'p' || tag === 'v' || tag === 'text-author') blocks.push({ kind: 'paragraph', text: clean(c) });
      else if (tag === 'epigraph' || tag === 'cite' || tag === 'poem' || tag === 'stanza') {
        for (const p of q(c, 'p').concat(q(c, 'v'))) blocks.push({ kind: 'quote', text: clean(p) });
      }
    }
  };
  // El primer <body> es el libro; los siguientes (notas) van al final como apartado.
  q(doc, 'body').forEach((b, i) => {
    if (i > 0 && b.getAttribute('name')) blocks.push({ kind: 'heading', text: b.getAttribute('name') === 'notes' ? 'Notas' : b.getAttribute('name')!, level: 1 });
    walk(b, 0);
  });

  let cover: Blob | undefined;
  const href = q(doc, 'coverpage')[0] && q(q(doc, 'coverpage')[0], 'image')[0];
  const id = href && Array.from(href.attributes).find((a) => a.localName === 'href' || a.name.endsWith(':href'))?.value.replace(/^#/, '');
  const bin = id ? q(doc, 'binary').find((b) => b.getAttribute('id') === id) : undefined;
  if (bin) {
    try {
      const raw = atob((bin.textContent ?? '').replace(/\s+/g, ''));
      cover = new Blob([Uint8Array.from(raw, (ch) => ch.charCodeAt(0))], { type: bin.getAttribute('content-type') ?? 'image/jpeg' });
    } catch { /* portada dañada: se genera una */ }
  }
  return { ...makeDocument(blocks, fileName, 'fb2', title), author: author || undefined, cover };
}
