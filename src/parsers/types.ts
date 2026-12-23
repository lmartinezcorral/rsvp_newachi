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
}

/** Arma el documento común a partir de bloques ya limpios. */
export function makeDocument(blocks: Block[], fileName: string, sourceFormat: string): ParsedDocument {
  const clean = blocks
    .map((b) => ({ ...b, text: b.text.replace(/\s+/g, ' ').trim() }))
    .filter((b) => b.text.length > 0);
  const plainText = clean.map((b) => b.text).join('\n\n');
  const heading = clean.find((b) => b.kind === 'heading');
  return {
    title: heading?.text || fileName.replace(/\.[^.]+$/, ''),
    blocks: clean,
    plainText,
    wordCount: plainText.match(/\S+/g)?.length ?? 0,
    sourceFormat,
  };
}
