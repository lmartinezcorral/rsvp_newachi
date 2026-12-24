// Búsqueda en el libro, exportación de subrayados y Markdown de ida y vuelta (RSVP-LECTOR-02).
import { describe, expect, it } from 'vitest';
import type { Mark } from '../src/library/db';
import { parseMarkdown } from '../src/parsers/markdown';
import { markdownName, toMarkdown } from '../src/parsers/toMarkdown';
import type { ParsedDocument } from '../src/parsers';
import { makeDocument } from '../src/parsers/types';
import { fold, marksToMarkdown, searchTokens } from '../src/reader/search';
import { tokenize } from '../src/reader/tokenizer';

const doc = (blocks: ParsedDocument['blocks'], title = 'Libro'): ParsedDocument => makeDocument(blocks, 'libro.md', 'md', title);

describe('búsqueda', () => {
  const d = doc([
    { kind: 'heading', level: 1, text: 'Capítulo uno' },
    { kind: 'paragraph', text: 'La Educación física y el éxito.' },
    { kind: 'paragraph', text: 'Otra educacion distinta, sin acento.' },
  ]);
  it('ignora acentos y mayúsculas', () => {
    expect(fold('Éxito ÑANDÚ')).toBe('exito nandu');
    const t = tokenize(d);
    const r = searchTokens(t, 'EDUCACIÓN');
    expect(r.hits.map((i) => t[i].text)).toEqual(['Educación', 'educacion']);
  });
  it('encuentra frases que cruzan palabras y devuelve el token donde empiezan', () => {
    const t = tokenize(d);
    const [i] = searchTokens(t, 'física y el').hits;
    expect(t[i].text).toBe('física');
  });
  it('con varias palabras por golpe sigue encontrando el token correcto', () => {
    const t = tokenize(d, { chunkSize: 3 });
    const [i] = searchTokens(t, 'éxito').hits;
    expect(t[i].text).toContain('éxito');
  });
  it('limita los resultados y avisa que hay más', () => {
    const many = doc([{ kind: 'paragraph', text: Array(30).fill('casa').join(' ') }]);
    const r = searchTokens(tokenize(many), 'casa', 10);
    expect(r.hits).toHaveLength(10);
    expect(r.more).toBe(true);
  });
  it('no busca con menos de 2 letras', () => {
    expect(searchTokens(tokenize(d), 'a').hits).toEqual([]);
  });
});

describe('subrayados', () => {
  it('el rango por palabra no cambia con las palabras por golpe', () => {
    const d = doc([{ kind: 'paragraph', text: 'uno dos tres cuatro cinco seis' }]);
    const one = tokenize(d), three = tokenize(d, { chunkSize: 3 });
    // «cuatro» es la palabra 3 en ambos: un subrayado guardado ahí sigue en su lugar.
    expect(one[3].word).toBe(3);
    expect(three.find((t) => t.word <= 3 && t.word + t.text.split(' ').length > 3)?.text).toBe('cuatro cinco seis');
  });
  it('exporta por capítulo, en orden, con notas', () => {
    const marks: Mark[] = [
      { id: 'b', bookId: 'x', start: 50, end: 52, color: 'azul', text: 'segunda cita', section: 'Dos', createdAt: 2, note: 'idea' },
      { id: 'a', bookId: 'x', start: 5, end: 7, color: 'amarillo', text: 'primera cita', section: 'Uno', createdAt: 1 },
    ];
    expect(marksToMarkdown('Mi libro', 'Autora', marks)).toBe(
      '# Subrayados de «Mi libro»\n\n*Autora*\n\n## Uno\n\n> primera cita\n\n## Dos\n\n> segunda cita\n\n**Nota:** idea\n',
    );
  });
});

describe('Markdown', () => {
  it('ida y vuelta: los títulos y párrafos sobreviven', () => {
    const d: ParsedDocument = { ...doc([
      { kind: 'heading', level: 1, text: 'Primera parte' },
      { kind: 'paragraph', text: 'Un párrafo normal.' },
      { kind: 'heading', level: 2, text: 'Sección' },
      { kind: 'list', text: 'elemento' },
      { kind: 'quote', text: 'una cita' },
      { kind: 'paragraph', text: '# no soy título' },
    ], 'El libro'), author: 'Alguien' };
    const md = toMarkdown(d);
    expect(md).toContain('**Autor:** Alguien');
    const back = parseMarkdown(md, 'x.md');
    const heads = back.blocks.filter((b) => b.kind === 'heading').map((b) => [b.level, b.text]);
    expect(heads).toEqual(expect.arrayContaining([[1, 'Primera parte'], [2, 'Sección']]));
    expect(back.blocks.some((b) => b.kind === 'heading' && b.text.includes('no soy título'))).toBe(false);
    expect(back.blocks.find((b) => b.kind === 'quote')?.text).toBe('una cita');
  });
  it('nombre de archivo seguro', () => {
    expect(markdownName('Cien años de soledad (Z-Library).epub')).toMatch(/^[a-z0-9_.-]+\.md$/i);
  });
});

describe('búsqueda desde el inicio de palabra', () => {
  it('«sol» no encuentra «consola»', () => {
    const t = tokenize(doc([{ kind: 'paragraph', text: 'La consola y el sol soleado.' }]));
    expect(searchTokens(t, 'sol').hits.map((i) => t[i].text)).toEqual(['sol', 'soleado.']);
  });
});
