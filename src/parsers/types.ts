export type BlockKind = 'heading' | 'paragraph' | 'list' | 'quote' | 'code';

export interface Block {
  kind: BlockKind;
  text: string; // texto limpio, sin marcas del formato
  level?: number; // solo heading: 1..6
}

export interface ParsedDocument {
  title: string;
  blocks: Block[];
  plainText: string;
  wordCount: number;
  sourceFormat: string;
  author?: string;
  cover?: Blob; // imagen de portada (EPUB); la biblioteca hace la miniatura
}

/** Arma el documento común a partir de bloques ya limpios. */
const NOT_A_TITLE = /^(contenido|contenidos|[ií]ndice|tabla de contenidos?|sumario|contents|table of contents|cover|cover page|portada|cubierta|title page|untitled)\b/i;
/** «02_mindset_la_actitud_del_exito.md» → «mindset la actitud del exito». */
const prettyName = (fileName: string) =>
  fileName.replace(/\.[^.]+$/, '').replace(/\s*\((z-library[^)]*|z-lib[^)]*)\)/gi, '').replace(/^\d+[_\s-]+/, '').replace(/[_]+/g, ' ').trim() || fileName;

export function makeDocument(blocks: Block[], fileName: string, sourceFormat: string, title?: string): ParsedDocument {
  const clean = blocks
    .map((b) => ({ ...b, text: b.text.replace(/\s+/g, ' ').trim() }))
    .filter((b) => b.text.length > 0);
  const plainText = clean.map((b) => b.text).join('\n\n');
  // Título: el declarado, o el primer bloque si es un título de verdad; si no, el nombre del archivo.
  const first = clean[0];
  const fromDoc = first?.kind === 'heading' && !NOT_A_TITLE.test(first.text) ? first.text : '';
  return {
    title: title?.trim() || fromDoc || prettyName(fileName),
    blocks: clean,
    plainText,
    wordCount: plainText.match(/\S+/g)?.length ?? 0,
    sourceFormat,
  };
}
