import { makeDocument, type Block, type BlockKind } from './types';

// Marcadores internos de bloque (caracteres de control que no aparecen en texto real).
const H = '\u0001H';
const L = '\u0001L\u0001';
const Q = '\u0001Q\u0001';
const BRACED = '\\{([^{}]*(?:\\{[^{}]*\\}[^{}]*)*)\\}'; // admite un nivel de llaves anidadas
const LEVEL: Record<string, number> = { part: 1, chapter: 1, section: 1, subsection: 2, subsubsection: 3, paragraph: 4 };
const DROPPED =
  /\\(cite[tp]?|ref|eqref|pageref|autoref|label|includegraphics|bibliography|bibliographystyle|usepackage|documentclass|vspace|hspace|newpage|clearpage|maketitle|tableofcontents|centering|noindent)\*?(\[[^\]]*\])?(\{[^{}]*\})?/g;
const MATH_ENVS = 'equation|align|gather|multline|eqnarray|displaymath|math';

/** Extrae prosa de un .tex sin compilarlo; tolerante a comandos desconocidos y llaves sin cerrar. */
export function parseLatex(source: string, fileName: string, equations: 'marker' | 'raw' = 'marker') {
  let t = source.replace(/\r\n?/g, '\n').replace(/(^|[^\\])%.*$/gm, '$1');
  const title = t.match(new RegExp('\\\\title' + BRACED))?.[1];
  const body = t.match(/\\begin\{document\}([\s\S]*?)(\\end\{document\}|$)/);
  if (body) t = body[1];

  const eq = (inner: string) => `\n\n${equations === 'raw' ? inner.trim() : '[ecuación]'}\n\n`;
  t = t
    .replace(new RegExp(`\\\\begin\\{(${MATH_ENVS})\\*?\\}([\\s\\S]*?)\\\\end\\{\\1\\*?\\}`, 'g'), (_m, _e, inner) => eq(inner))
    .replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner) => eq(inner))
    .replace(/\$\$([\s\S]*?)\$\$/g, (_m, inner) => eq(inner))
    .replace(new RegExp(`\\\\(part|chapter|section|subsection|subsubsection|paragraph)\\*?(?:\\[[^\\]]*\\])?${BRACED}`, 'g'),
      (_m, cmd, text) => `\n\n${H}${LEVEL[cmd]}\u0001${text}\n\n`)
    .replace(/\\item(\[[^\]]*\])?/g, `\n\n${L}`)
    .replace(/\\begin\{(quote|quotation)\}/g, `\n\n${Q}`)
    .replace(/\\(begin|end)\{[^}]*\}(\[[^\]]*\])?/g, '\n\n')
    .replace(DROPPED, '')
    .replace(/\\\\(\[[^\]]*\])?/g, ' ')
    .replace(/\\([%$&#_{}])/g, (_m, c) => `\u0002${c.charCodeAt(0)}\u0002`) // protege escapes
    .replace(/\$([^$]*)\$/g, '$1'); // matemática en línea: se queda el contenido

  // Comandos con argumento → su contenido (repetir para anidados); el resto se elimina.
  const withArg = /\\[a-zA-Z]+\*?(\[[^\]]*\])?\{([^{}]*)\}/g;
  while (withArg.test(t)) t = t.replace(withArg, '$2');
  t = t
    .replace(/\\[a-zA-Z]+\*?/g, '')
    .replace(/[{}]/g, '')
    .replace(/\u0002(\d+)\u0002/g, (_m, code) => String.fromCharCode(Number(code)))
    .replace(/~/g, ' ')
    .replace(/---/g, '—')
    .replace(/--/g, '–')
    .replace(/``/g, '“')
    .replace(/''/g, '”');

  const blocks: Block[] = title ? [{ kind: 'heading', level: 1, text: title }] : [];
  for (const chunk of t.split(/\n\s*\n/)) {
    let kind: BlockKind = 'paragraph';
    let level: number | undefined;
    let text = chunk;
    const h = chunk.match(/\u0001H(\d)\u0001([\s\S]*)/);
    if (h) { kind = 'heading'; level = Number(h[1]); text = h[2]; }
    else if (chunk.includes(L)) { kind = 'list'; text = chunk.replace(L, ''); }
    else if (chunk.includes(Q)) { kind = 'quote'; text = chunk.replace(Q, ''); }
    blocks.push({ kind, level, text: text.replace(/\u0001/g, '') });
  }
  return makeDocument(blocks, fileName, 'tex');
}
