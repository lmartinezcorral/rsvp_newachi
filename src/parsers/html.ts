import { makeDocument, type Block, type BlockKind } from './types';

const DROP = 'script,style,noscript,template,nav,footer,header,aside,form,button,iframe,svg';
const KIND: Record<string, BlockKind> = {
  h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading', h5: 'heading', h6: 'heading',
  p: 'paragraph', li: 'list', blockquote: 'quote', pre: 'code', dd: 'paragraph', dt: 'paragraph', td: 'paragraph', th: 'paragraph',
  figcaption: 'paragraph', caption: 'paragraph',
};
const SELECTOR = Object.keys(KIND).join(',');

/** Bloques con su elemento de origen (EPUB lo usa para ubicar el índice). En libros se conserva
 *  <header>/<nav>, porque ahí suele ir el título del capítulo. */
export function htmlBlocks(doc: Document | Element, book = false): { el: Element; block: Block }[] {
  (book ? doc.querySelectorAll('script,style,noscript,template') : doc.querySelectorAll(DROP)).forEach((el) => el.remove());
  const nodes = Array.from(doc.querySelectorAll(SELECTOR)).filter(
    (el) => !el.parentElement?.closest(SELECTOR), // evita duplicar (p dentro de li, etc.)
  );
  return nodes.map((el) => {
    const tag = el.tagName.toLowerCase();
    return { el, block: { kind: KIND[tag], text: el.textContent ?? '', level: tag[0] === 'h' ? Number(tag[1]) : undefined } };
  });
}

/** Extrae texto con DOMParser. El documento nunca se inserta en el DOM vivo (RNF-08). */
export function parseHtml(text: string, fileName: string, ext: 'html' | 'xml') {
  const doc = new DOMParser().parseFromString(text, ext === 'xml' ? 'text/xml' : 'text/html');
  const blocks: Block[] = htmlBlocks(doc).map((b) => b.block);
  if (!blocks.length) blocks.push({ kind: 'paragraph', text: doc.documentElement?.textContent ?? '' });
  const parsed = makeDocument(blocks, fileName, ext);
  const title = doc.querySelector('title')?.textContent?.trim();
  return parsed.blocks.some((b) => b.kind === 'heading') || !title ? parsed : { ...parsed, title };
}
