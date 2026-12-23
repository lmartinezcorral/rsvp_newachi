import { describe, expect, it } from 'vitest';
import { parseText } from '../src/parsers';
import { titleLevel } from '../src/parsers/structure';
import { buildSections, chapterAt, mainStart } from '../src/reader/sections';
import { blockStart, tokenAtWord, tokenize } from '../src/reader/tokenizer';
import { advance } from '../src/reader/useClock';

const prose = (n: number, seed = 'palabra') => Array.from({ length: n }, (_, i) => `${seed}${i}`).join(' ') + '.';

// Forma real de un libro convertido de ePub (Mindset): índice impreso, créditos, «Capítulo N» + título en
// línea aparte, letra capital separada, «NOTAS» al cierre de cada capítulo.
const BOOK = [
  'Contenido', '', 'INTRODUCCIÓN', 'LAS MENTALIDADES', 'DENTRO DE LAS MENTALIDADES', 'NOTAS', '',
  'Diseño de portada: Editorial', '', '© 2006 Autora', '',
  'Introducción', '', prose(80, 'intro'), '',
  'Capítulo 1', 'LAS MENTALIDADES', '', 'C', '', 'uando era joven ' + prose(70, 'uno'), '',
  'NOTAS', '', '1. Una nota breve de referencia.', '',
  'Capítulo 2', 'DENTRO DE LAS MENTALIDADES', '', prose(90, 'dos'), '',
  'Capítulo 7', 'PADRES, PROFESORES Y ENTRENADORES:', '¿DE DÓNDE VIENEN LAS MENTALIDADES?', '', prose(60, 'siete'),
].join('\n');

describe('estructura de libros sin títulos marcados', () => {
  const doc = parseText(BOOK, 'mindset.md');
  const heads = doc.blocks.filter((b) => b.kind === 'heading');

  it('reconoce capítulos, apartados menores y el índice impreso', () => {
    const l1 = heads.filter((h) => h.level === 1).map((h) => h.text);
    expect(l1).toEqual([
      'Contenido', 'Introducción', 'Capítulo 1 LAS MENTALIDADES', 'Capítulo 2 DENTRO DE LAS MENTALIDADES',
      'Capítulo 7 PADRES, PROFESORES Y ENTRENADORES: ¿DE DÓNDE VIENEN LAS MENTALIDADES?',
    ]);
    expect(heads.find((h) => h.text === 'NOTAS')?.level).toBe(2);
  });

  it('une la letra capital suelta con el resto de la palabra', () => {
    expect(doc.plainText).toContain('Cuando era joven');
    expect(doc.blocks.some((b) => b.text === 'C')).toBe(false);
  });

  it('no confunde prosa con títulos', () => {
    expect(titleLevel('Esto es una oración normal que termina en punto.')).toBeNull();
    expect(titleLevel('Parte del problema es que nadie lo nota')).toBeNull();
    expect(titleLevel('Capítulo 3: La transformación de la industria')).toBe(1);
    expect(titleLevel('LA DELEGACIÓN COMO PALANCA')).toBe(2);
  });

  it('completa títulos solo numéricos con la línea que los sigue', () => {
    const d = parseText(['# 2', '', 'Alineamiento con el extraño', '', prose(70)].join('\n'), 'c.md');
    expect(d.blocks[0]).toMatchObject({ kind: 'heading', text: '2 · Alineamiento con el extraño' });
  });

  it('una racha de títulos sin texto es un índice impreso, no capítulos duplicados', () => {
    const d = parseText(['Capítulo 1: Algo cambió', '', 'Capítulo 2: Un cambio', '', 'Capítulo 3: Otro', '', 'Capítulo 4: Fin', '', 'Capítulo 1: Algo cambió', '', prose(70)].join('\n'), 't.md');
    const l1 = d.blocks.filter((b) => b.kind === 'heading' && b.level === 1).map((b) => b.text);
    expect(l1).toEqual(['Contenido', 'Capítulo 1: Algo cambió']);
  });

  it('las notas finales que repiten capítulos bajan a apartado', () => {
    const d = parseText(['# Algo cambió', '', prose(70), '', 'Notas', '', 'Capítulo 1: Algo cambió', '', 'Nota corta.'].join('\n'), 'n.md');
    expect(d.blocks.find((b) => b.text === 'Capítulo 1: Algo cambió')?.level).toBe(2);
  });
});

describe('secciones, preliminares y posición', () => {
  const doc = parseText(BOOK, 'mindset.md');
  const tokens = tokenize(doc);
  const sections = buildSections(doc, tokens);

  it('marca preliminares y sugiere dónde empieza el libro', () => {
    expect(sections[0].title).toBe('Contenido');
    expect(sections[0].front).toBe(true);
    expect(mainStart(sections)?.title).toBe('Introducción');
  });

  it('el capítulo se encuentra desde cualquier palabra suya, incluidas sus NOTAS', () => {
    const notas = sections.find((s) => s.title === 'NOTAS')!;
    expect(chapterAt(sections, notas.start + 1)?.title).toBe('Capítulo 1 LAS MENTALIDADES');
  });

  it('la posición por palabra sobrevive a cambiar «palabras por golpe»', () => {
    const t3 = tokenize(doc, { chunkSize: 3 });
    const word = tokens[150].word;
    expect(t3[tokenAtWord(t3, word)].word).toBeLessThanOrEqual(word);
    expect(word - t3[tokenAtWord(t3, word)].word).toBeLessThan(3);
  });

  it('la barra de avance cae en el inicio del párrafo', () => {
    const i = blockStart(tokens, 160);
    expect(tokens[i].blockIndex).toBe(tokens[160].blockIndex);
    expect(i === 0 || tokens[i - 1].blockIndex !== tokens[i].blockIndex).toBe(true);
  });

  it('el reloj se detiene al llegar al siguiente capítulo', () => {
    const ch2 = sections.find((s) => s.title.startsWith('Capítulo 2'))!;
    const starts = new Set([ch2.start]);
    const r = advance(tokens, ch2.start - 3, 1e9, 300, (i) => starts.has(i));
    expect(r).toMatchObject({ index: ch2.start, stopped: true, done: false });
  });
});
