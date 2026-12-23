import { inferStructure } from './structure';
import { makeDocument, type Block } from './types';

// Formatos donde cada línea cuenta (no se unen líneas sueltas).
const LINE_FORMATS = new Set(['log', 'csv', 'json', 'js', 'ts', 'py', 'java', 'c', 'cpp', 'cs', 'go', 'rs', 'sh', 'sql', 'yml', 'yaml', 'ini']);

export function parsePlain(text: string, fileName: string, ext: string) {
  const byLine = LINE_FORMATS.has(ext);
  const blocks: Block[] = text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .flatMap((para): Block[] =>
      byLine
        ? para.split('\n').map((line) => ({ kind: 'paragraph', text: line }))
        : [{ kind: 'paragraph', text: para.replace(/\n/g, ' ') }],
    );
  // Código, logs y datos se leen línea por línea; solo la prosa pasa por la inferencia de títulos.
  return makeDocument(byLine ? blocks : inferStructure(blocks), fileName, ext || 'txt');
}
