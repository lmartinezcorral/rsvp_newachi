import { makeDocument, type Block, type BlockKind } from './types';

const DROP = 'script,style,noscript,template,nav,footer,header,aside,form,button,iframe,svg';
const KIND: Record<string, BlockKind> = {
  h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading', h5: 'heading', h6: 'heading',
  p: 'paragraph', li: 'list', blockquote: 'quote', pre: 'code', dd: 'paragraph', dt: 'paragraph', td: 'paragraph',
};

/** Extrae texto con DOMParser. El documento nunca se inserta en el DOM vivo (RNF-08). */
export function parseHtml(text: string, fileName: string, ext: 'html' | 'xml') {
  const doc = new DOMParser().parseFromString(text, ext === 'xml' ? 'text/xml' : 'text/html');
  doc.querySelectorAll(DROP).forEach((el) => el.remove());
  const blocks: Block[] = [];
  const selector = Object.keys(KIND).join(',');
  const nodes = Array.from(doc.querySelectorAll(selector)).filter(
    (el) => !el.parentElement?.closest(selector), // evita duplicar (p dentro de li, etc.)
  );
  for (const el of nodes) {
    const tag = el.tagName.toLowerCase();
    blocks.push({ kind: KIND[tag], text: el.textContent ?? '', level: tag[0] === 'h' ? Number(tag[1]) : undefined });
  }
  if (!blocks.length) blocks.push({ kind: 'paragraph', text: doc.documentElement?.textContent ?? '' });
  const parsed = makeDocument(blocks, fileName, ext);
  const title = doc.querySelector('title')?.textContent?.trim();
  return parsed.blocks.some((b) => b.kind === 'heading') || !title ? parsed : { ...parsed, title };
}
