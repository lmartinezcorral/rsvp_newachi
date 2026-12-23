import type { Block } from './types';

// Libros convertidos de PDF/ePub casi nunca traen títulos marcados: «Capítulo 1» / «LAS MENTALIDADES» llegan
// como párrafos sueltos. Estas reglas los reconocen sin tocar el texto normal. Son conservadoras a propósito:
// un título que se escapa solo queda como párrafo; un falso título partiría el índice.

const MAX_WORDS = 12;
const MAX_CHARS = 90;

/** Palabras que abren un capítulo o una sección conocida del libro. */
const NUM = '([0-9]+|[ivxlcdm]+|primer[oa]?|segund[oa]|tercer[oa]?|cuart[oa]|quint[oa]|sext[oa]|s[eé]ptim[oa]|octav[oa]|noven[oa]|d[eé]cim[oa]|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|fourth|fifth)';
const CHAPTER = new RegExp(`^(cap[ií]tulo|chapter|parte|part|libro|book|secci[oó]n|lecci[oó]n|unidad)\\s+${NUM}\\b`, 'i');
/** Secciones con nombre propio del libro: nivel de capítulo. */
const NAMED = /^(pr[oó]logo|prefacio|pre[aá]mbulo|introducci[oó]n|introduction|foreword|preface|ep[ií]logo|epilogue|conclusi[oó]n|conclusiones|conclusion|ap[eé]ndice|appendix|agradecimientos|acknowledg(e)?ments|bibliograf[ií]a|bibliography|glosario|glossary|sobre (el|la) autor[a]?|about the author|dedicatoria|cr[eé]ditos)\b/i;
/** Apartados que se repiten al cierre de cada capítulo: sección menor, nunca capítulo. */
const MINOR = /^(notas|notes|referencias|references|resumen|summary|ejercicios|exercises|preguntas y respuestas)\b/i;
const CONTENTS = /^(contenido|contenidos|[ií]ndice|tabla de contenidos?|sumario|contents|table of contents)\b/i;

const short = (t: string) => t.length <= MAX_CHARS && t.split(/\s+/).length <= MAX_WORDS;
const endsLikeProse = (t: string) => /[.,;:!?…]["'”’»)\]]*$/.test(t) && !/^[0-9ivxlcdm]+\.$/i.test(t);

function isUpperTitle(t: string): boolean {
  const letters = Array.from(t).filter((c) => /\p{L}/u.test(c));
  if (letters.length < 4) return false;
  const upper = letters.filter((c) => c === c.toUpperCase() && c !== c.toLowerCase()).length;
  return upper / letters.length >= 0.85;
}

/** Nivel de título si el párrafo parece uno; null si es prosa. */
export function titleLevel(text: string): 1 | 2 | null {
  const t = text.trim();
  // «Capítulo 7 PADRES, PROFESORES Y ENTRENADORES: ¿DE DÓNDE VIENEN LAS MENTALIDADES?» es título aunque cierre con «?».
  if (CHAPTER.test(t) && t.length <= 140 && t.split(/\s+/).length <= 18 && !/\.$/.test(t)) return 1;
  if (!short(t) || endsLikeProse(t) || /\b(i\.?s\.?b\.?n|copyright|dep[oó]sito legal)\b|©/i.test(t)) return null;
  if (CONTENTS.test(t) && t.split(/\s+/).length <= 4) return 1;
  if (MINOR.test(t)) return 2;
  if (CHAPTER.test(t) || NAMED.test(t)) return 1;
  if (isUpperTitle(t)) return 2;
  return null;
}

/**
 * Infiere títulos en documentos de libro (md y texto plano). Solo toca párrafos:
 * - une la letra capital suelta («C» + «uando era joven…»);
 * - separa el bloque «Contenido …» del inicio para que no se lea como un párrafo eterno sin nombre;
 * - convierte en título los párrafos cortos con forma de título;
 * - completa títulos solo numéricos («# 2») con la línea corta que los sigue («Alineamiento con el extraño»).
 */
export function inferStructure(blocks: Block[]): Block[] {
  const out: Block[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const next = blocks[i + 1];
    const text = b.text.trim();

    if (b.kind === 'paragraph' && /^\p{Lu}$/u.test(text) && next?.kind === 'paragraph' && /^\p{Ll}/u.test(next.text.trim())) {
      out.push({ kind: 'paragraph', text: text + next.text.trim() });
      i++;
      continue;
    }

    // Párrafo partido por el salto de página del PDF: «Aquí van algunas» + «formas de hacerlo:».
    const prev = out[out.length - 1];
    if (b.kind === 'paragraph' && prev?.kind === 'paragraph' && /^\p{Ll}/u.test(text) && !/[.!?:;…»"”)\]]$/.test(prev.text.trim())) {
      prev.text = `${prev.text.trim()} ${text}`;
      continue;
    }

    if (b.kind === 'paragraph') {
      const contents = text.match(CONTENTS);
      if (contents && !short(text)) {
        out.push({ kind: 'heading', level: 1, text: contents[0] });
        out.push({ kind: 'paragraph', text: text.slice(contents[0].length).trim() });
        continue;
      }
      const level = titleLevel(text);
      if (level) {
        out.push({ kind: 'heading', level, text });
        continue;
      }
    }

    if (b.kind === 'heading' && /^[0-9ivxlcdm]+\.?$/i.test(text) && next?.kind === 'paragraph') {
      const title = next.text.trim();
      if (short(title) && !endsLikeProse(title)) {
        out.push({ ...b, text: `${text.replace(/\.$/, '')} · ${title}` });
        i++;
        continue;
      }
    }

    out.push(b);
  }
  return demoteRepeats(collapseContents(out));
}

const TOC_RUN = 4;

/**
 * Una racha de títulos seguidos sin texto en medio no son capítulos: es el índice impreso del libro.
 * Se lee como lista bajo «Contenido» y no entra al índice de la app (si no, cada capítulo saldría dos veces).
 */
function collapseContents(blocks: Block[]): Block[] {
  const out: Block[] = [];
  for (let i = 0; i < blocks.length; ) {
    const b = blocks[i];
    // Bajo «Tabla de contenidos» / «Índice»: todo es índice hasta el primer párrafo de prosa de verdad.
    if (b.kind === 'heading' && CONTENTS.test(b.text.trim())) {
      out.push({ ...b, level: 1 });
      let j = i + 1;
      while (j < blocks.length && isTocLine(blocks[j], blocks[j + 1])) out.push({ kind: 'list', text: blocks[j++].text });
      i = j;
      continue;
    }
    let j = i;
    while (j < blocks.length && blocks[j].kind === 'heading') j++;
    if (isProse(blocks[j])) j--; // el último título de la racha, seguido de prosa, sí abre el libro
    if (j - i >= TOC_RUN) {
      out.push({ kind: 'heading', level: 1, text: 'Contenido' });
      for (const h of blocks.slice(i, j)) out.push({ kind: 'list', text: h.text });
      i = j;
    } else {
      out.push(b);
      i++;
    }
  }
  return out;
}

const PROSE_WORDS = 60;
const isProse = (b: Block | undefined) => !!b && b.kind === 'paragraph' && b.text.split(/\s+/).length >= PROSE_WORDS;

/**
 * Línea de índice: títulos, elementos de lista y frases cortas (epígrafes citados en el índice).
 * Termina en el primer título seguido de prosa de verdad: ahí empieza el libro.
 */
function isTocLine(b: Block, next: Block | undefined): boolean {
  if (b.kind === 'heading') return !CONTENTS.test(b.text.trim()) && !isProse(next);
  if (b.kind === 'list') return true;
  return b.kind !== 'code' && !isProse(b);
}

/** «Capítulo 1: Algo cambió» y «Algo cambió» son el mismo capítulo. */
const chapterKey = (t: string) =>
  t.toLowerCase().replace(CHAPTER, '').replace(/^[\s:.\-·—–]*([0-9ivxlcdm]+\b)?[\s:.\-·—–]*/i, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const words = (key: string) => new Set(key.split(' ').filter(Boolean));
/** Mismo capítulo aunque cambie una palabra: «Un cambio de "10X"» ≈ «Capítulo 2: Un cambio "10X"». */
function sameChapter(a: Set<string>, b: Set<string>): boolean {
  let common = 0;
  for (const w of a) if (b.has(w)) common++;
  return common / Math.max(a.size, b.size) >= 0.7;
}

/** Un capítulo que repite el título de otro anterior (notas finales por capítulo) baja a sección menor. */
function demoteRepeats(blocks: Block[]): Block[] {
  const seen: Set<string>[] = [];
  return blocks.map((b) => {
    if (b.kind !== 'heading' || b.level !== 1 || CONTENTS.test(b.text.trim())) return b;
    const key = words(chapterKey(b.text));
    if (!key.size) return b;
    if (seen.some((k) => sameChapter(k, key))) return { ...b, level: 2 };
    seen.push(key);
    return b;
  });
}
