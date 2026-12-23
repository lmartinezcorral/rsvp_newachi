// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decode, parseText } from '../src/parsers';

const fixture = (name: string) => readFileSync(`tests/fixtures/${name}`, "utf8");
const headings = (doc: ReturnType<typeof parseText>) => doc.blocks.filter((b) => b.kind === 'heading').map((b) => b.text);

describe('parsers', () => {
  it('U-01 LaTeX: prosa limpia, títulos, [ecuación], sin cita', () => {
    const doc = parseText(fixture('ejemplo.tex'), 'ejemplo.tex');
    expect(doc.title).toBe('Lectura rápida con RSVP');
    expect(headings(doc)).toEqual(['Lectura rápida con RSVP', 'Introducción', 'Cómo funciona', 'Conclusión']);
    expect(doc.plainText).not.toMatch(/\\|[{}]/);
    expect(doc.plainText).toContain('[ecuación]');
    expect(doc.plainText).not.toContain('forster1970');
    expect(doc.plainText).toContain('35% de su longitud');
    expect(doc.plainText).toContain('una palabra a la vez');
    expect(doc.blocks.filter((b) => b.kind === 'list')).toHaveLength(3);
  });

  it('U-02 Markdown: sin marcas, enlace como texto, código marcado', () => {
    const doc = parseText(fixture('ejemplo.md'), 'ejemplo.md');
    expect(doc.plainText).not.toMatch(/\*\*|^#|\]\(|titulo:/m);
    expect(doc.plainText).toContain('la documentación del proyecto');
    expect(doc.plainText).toContain('Diagrama del punto focal');
    expect(doc.blocks.find((b) => b.kind === 'code')?.text).toContain('60000');
    expect(doc.blocks.find((b) => b.kind === 'quote')?.text).toMatch(/^Leer no es/);
    expect(headings(doc)).toEqual(['Lectura rápida con RSVP', 'Ventajas', 'Ejemplo de código']);
    expect(doc.blocks.filter((b) => b.kind === 'list')).toHaveLength(3);
  });

  it('U-03 HTML: sin script, nav, header ni footer; títulos en orden', () => {
    const doc = parseText(fixture('ejemplo.html'), 'ejemplo.html');
    expect(doc.plainText).not.toMatch(/nunca debe leerse|tampoco esto|Encabezado del sitio|Contacto|derechos reservados|font-family/);
    expect(headings(doc)).toEqual(['Lectura rápida con RSVP', 'El punto focal']);
    expect(doc.plainText).toContain('35 % de su longitud'); // &nbsp; normalizado a espacio
  });

  it('U-04 texto plano en Latin-1 sin caracteres de reemplazo', () => {
    const latin1 = Uint8Array.from([...'rehabilitación, niño, ¿cómo?'].map((c) => c.charCodeAt(0)));
    const text = decode(latin1.buffer);
    expect(text).toBe('rehabilitación, niño, ¿cómo?');
    expect(parseText(text, 'nota.txt').plainText).not.toContain('�');
  });

  it('UTF-8 con BOM y plano por párrafos', () => {
    const bytes = new TextEncoder().encode('﻿Hola mundo.\nSigue.\n\nOtro párrafo.');
    const doc = parseText(decode(bytes.buffer as ArrayBuffer), 'a.txt');
    expect(doc.blocks.map((b) => b.text)).toEqual(['Hola mundo. Sigue.', 'Otro párrafo.']);
    expect(doc.wordCount).toBe(5);
  });

  it('U-05 LaTeX malformado no lanza y conserva el texto', () => {
    const doc = parseText('\\section{Sin cerrar\n\n\\comandoRaro{texto} y \\otro más', 'x.tex');
    expect(doc.plainText).toContain('Sin cerrar');
    expect(doc.plainText).toContain('texto y más');
  });

  it('XML: texto sin etiquetas', () => {
    const doc = parseText('<?xml version="1.0"?><nota><p>Uno dos</p><p>tres</p></nota>', 'n.xml');
    expect(doc.wordCount).toBe(3);
  });
});
