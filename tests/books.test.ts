// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { parseFile, whyUnreadable } from '../src/parsers';
import { resolveHref } from '../src/parsers/epub';
import { styleLevel } from '../src/parsers/office';
import { pdfToBlocks, type PdfPage } from '../src/parsers/pdf';
import { rtfToText } from '../src/parsers/rtf';
import { crc32, makeZip, openZip } from '../src/parsers/zip';

const buf = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
const heads = (blocks: { kind: string; text: string; level?: number }[]) =>
  blocks.filter((b) => b.kind === 'heading').map((b) => `${b.level}:${b.text}`);
const prose = (n: number, w = 'palabra') => Array.from({ length: n }, (_, i) => `${w}${i}`).join(' ') + '.';

describe('ZIP', () => {
  it('crc32 conocido', () => expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926));
  it.each([false, true])('ida y vuelta (deflate=%s)', async (deflate) => {
    const z = openZip(buf(await makeZip([{ name: 'a.txt', data: 'hola ñandú' }, { name: 'dir/b.xml', data: '<x/>'.repeat(200) }], deflate)));
    expect(z.names).toEqual(['a.txt', 'dir/b.xml']);
    expect(await z.text('a.txt')).toBe('hola ñandú');
    expect(await z.text('DIR/B.XML')).toBe('<x/>'.repeat(200));
  });
});

async function epub(files: Record<string, string>, extra: { name: string; data: Uint8Array }[] = []) {
  const list = [
    { name: 'mimetype', data: 'application/epub+zip' },
    { name: 'META-INF/container.xml', data: '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>' },
    ...Object.entries(files).map(([name, data]) => ({ name, data })),
    ...extra,
  ];
  return buf(await makeZip(list, true));
}
const xhtml = (body: string) => `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body>${body}</body></html>`;

describe('EPUB', () => {
  it('resuelve rutas relativas', () => {
    expect(resolveHref('OEBPS/Text/nav.xhtml', '../Text/c1.xhtml#s2')).toEqual({ file: 'OEBPS/Text/c1.xhtml', anchor: 's2' });
    expect(resolveHref('OEBPS/toc.ncx', 'Text/a%20b.xhtml')).toEqual({ file: 'OEBPS/Text/a b.xhtml', anchor: '' });
  });

  it('EPUB 3: el índice manda, sin títulos repetidos, con portada y autor', async () => {
    const book = await epub({
      'OEBPS/content.opf': `<package xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
        <dc:title>Mentalidad</dc:title><dc:creator>Carol Dweck</dc:creator></metadata>
        <manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
        <item id="c1" href="Text/c1.xhtml" media-type="application/xhtml+xml"/>
        <item id="c2" href="Text/c2.xhtml" media-type="application/xhtml+xml"/>
        <item id="img" href="img/cover.jpg" media-type="image/jpeg" properties="cover-image"/></manifest>
        <spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>`,
      'OEBPS/nav.xhtml': xhtml(`<nav epub:type="toc"><ol><li><a href="Text/c1.xhtml">Capítulo 1. Las mentalidades</a>
        <ol><li><a href="Text/c1.xhtml#s2">¿Qué significa esto?</a></li></ol></li>
        <li><a href="Text/c2.xhtml">Capítulo 2. Dentro</a></li></ol></nav>`),
      'OEBPS/Text/c1.xhtml': xhtml(`<header><h1>CAPÍTULO 1</h1><h2>Las mentalidades</h2></header><p>${prose(30)}</p>
        <h3 id="s2">¿Qué significa esto?</h3><p>${prose(20, 'otra')}</p><h4>Un apartado propio</h4><p>Fin.</p>`),
      'OEBPS/Text/c2.xhtml': xhtml(`<div><div>${prose(10, 'div')}</div><div>Segundo párrafo suelto en div.</div></div>`),
    }, [{ name: 'OEBPS/img/cover.jpg', data: new Uint8Array([0xff, 0xd8, 0xff]) }]);
    const doc = await parseFile(book, 'mindset.epub');
    expect(doc.title).toBe('Mentalidad');
    expect(doc.author).toBe('Carol Dweck');
    expect(doc.cover?.type).toBe('image/jpeg');
    expect(heads(doc.blocks)).toEqual(['1:Capítulo 1. Las mentalidades', '2:¿Qué significa esto?', '3:Un apartado propio', '1:Capítulo 2. Dentro']);
    expect(doc.blocks.at(-1)?.text).toBe('Segundo párrafo suelto en div.');
  });

  it('EPUB 2 con NCX', async () => {
    const book = await epub({
      'OEBPS/content.opf': `<package><metadata><dc:title xmlns:dc="x">Viejo</dc:title></metadata>
        <manifest><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
        <item id="a" href="a.html" media-type="application/xhtml+xml"/><item id="b" href="b.html" media-type="application/xhtml+xml"/></manifest>
        <spine toc="ncx"><itemref idref="a"/><itemref idref="b"/></spine></package>`,
      'OEBPS/toc.ncx': `<ncx><navMap><navPoint><navLabel><text>Uno</text></navLabel><content src="a.html"/></navPoint>
        <navPoint><navLabel><text>Dos</text></navLabel><content src="b.html"/></navPoint></navMap></ncx>`,
      'OEBPS/a.html': xhtml(`<p>${prose(15)}</p>`),
      'OEBPS/b.html': xhtml(`<p>${prose(15)}</p>`),
    });
    expect(heads((await parseFile(book, 'v.epub')).blocks)).toEqual(['1:Uno', '1:Dos']);
  });
});

describe('Word, ODT, FB2 y RTF', () => {
  it('nombres de estilo de título', () => {
    expect([styleLevel('heading 2'), styleLevel('Título 1'), styleLevel('Title'), styleLevel('Normal')]).toEqual([2, 1, 1, 0]);
  });

  it('DOCX: estilos, listas y metadatos', async () => {
    const w = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
    const p = (text: string, style?: string, list = false) =>
      `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${list ? '<w:numPr><w:ilvl w:val="0"/></w:numPr>' : ''}</w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
    const docx = buf(await makeZip([
      { name: 'word/styles.xml', data: `<w:styles ${w}><w:style w:styleId="Ttulo1"><w:name w:val="heading 1"/></w:style></w:styles>` },
      { name: 'word/document.xml', data: `<w:document ${w}><w:body>${p('Introducción', 'Ttulo1')}${p(prose(12))}${p('uno', undefined, true)}${p('Detalle', 'Heading2')}</w:body></w:document>` },
      { name: 'docProps/core.xml', data: '<cp:coreProperties xmlns:cp="c" xmlns:dc="d"><dc:title>Informe</dc:title><dc:creator>Luis</dc:creator></cp:coreProperties>' },
    ], true));
    const doc = await parseFile(docx, 'informe.docx');
    expect(doc.title).toBe('Informe');
    expect(doc.author).toBe('Luis');
    expect(heads(doc.blocks)).toEqual(['1:Introducción', '2:Detalle']);
    expect(doc.blocks.find((b) => b.text === 'uno')?.kind).toBe('list');
  });

  it('ODT: títulos por nivel de esquema, sin notas al pie', async () => {
    const odt = buf(await makeZip([{ name: 'content.xml', data:
      `<office:document-content xmlns:office="o" xmlns:text="t"><office:body><office:text>
        <text:h text:outline-level="1">Parte uno</text:h><text:p>Hola<text:s/>mundo<text:note><text:note-body><text:p>nota</text:p></text:note-body></text:note>.</text:p>
        <text:list><text:list-item><text:p>elemento</text:p></text:list-item></text:list></office:text></office:body></office:document-content>` }]));
    const doc = await parseFile(odt, 'x.odt');
    expect(heads(doc.blocks)).toEqual(['1:Parte uno']);
    expect(doc.blocks[1].text).toBe('Hola mundo.');
    expect(doc.blocks[2]).toMatchObject({ kind: 'list', text: 'elemento' });
  });

  it('FB2: secciones anidadas, epígrafes y autor', async () => {
    const fb2 = `<?xml version="1.0" encoding="utf-8"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0">
      <description><title-info><author><first-name>Ana</first-name><last-name>Ruiz</last-name></author><book-title>Novela</book-title></title-info></description>
      <body><section><title><p>Parte I</p></title><section><title><p>Uno</p></title><epigraph><p>Cita.</p></epigraph><p>Texto.</p></section></section></body></FictionBook>`;
    const doc = await parseFile(buf(new TextEncoder().encode(fb2)), 'n.fb2');
    expect([doc.title, doc.author]).toEqual(['Novela', 'Ana Ruiz']);
    expect(heads(doc.blocks)).toEqual(['1:Parte I', '2:Uno']);
    expect(doc.blocks.find((b) => b.text === 'Cita.')?.kind).toBe('quote');
  });

  it('RTF: acentos, unicode y grupos fuera', () => {
    const rtf = String.raw`{\rtf1\ansi{\fonttbl{\f0 Arial;}}{\*\generator x;}\f0 Cap\'edtulo uno\par Ni\u241?o y {\b negrita}.\par}`;
    expect(rtfToText(rtf).split(/\n+/).map((s) => s.trim())).toEqual(['Capítulo uno', 'Niño y negrita.', '']);
  });

  it('mensajes para formatos que no se abren en la web', () => {
    expect(whyUnreadable('libro.azw')).toMatch(/Amazon/);
    expect(whyUnreadable('viejo.doc')).toMatch(/escritorio/);
    expect(whyUnreadable('x.epub')).toBeNull();
  });
});

describe('PDF (armado de líneas)', () => {
  const line = (text: string, y: number, size = 10, x = 50, width = 400) => ({ text, y, x, size, width });
  const page = (lines: ReturnType<typeof line>[], n: number): PdfPage => ({
    height: 800, lines: [line('Mentalidad — Carol Dweck', 780, 8), ...lines, line(String(n), 20, 8)],
  });

  it('quita encabezados y números, detecta títulos y une párrafos y guiones', () => {
    const pages = [1, 2, 3, 4].map((n) => page(n === 1 ? [
      line('Capítulo 1', 700, 18), line('Esta es la primera línea de un párrafo que se cor-', 650), line('ta en la siguiente línea y termina aquí.', 638, 10, 50, 300),
      line('Otro párrafo empieza con sangría.', 610, 10, 70),
    ] : [line(`Página ${n} con texto corrido del libro sin títulos.`, 650)], n));
    const blocks = pdfToBlocks(pages);
    expect(blocks.some((b) => /Carol Dweck|^\d$/.test(b.text))).toBe(false);
    expect(blocks[0]).toMatchObject({ kind: 'heading', text: 'Capítulo 1', level: 1 });
    expect(blocks[1].text).toBe('Esta es la primera línea de un párrafo que se corta en la siguiente línea y termina aquí.');
    expect(blocks[2].text).toBe('Otro párrafo empieza con sangría.');
  });

  it('el índice del PDF manda y no repite el título al inicio de su página', () => {
    const pages = [page([line('Introducción', 700, 16), line(prose(10), 650)], 1), page([line(prose(10), 650)], 2)];
    const blocks = pdfToBlocks(pages, [{ title: 'Introducción', level: 1, page: 0 }, { title: 'Final', level: 1, page: 1 }]);
    expect(heads(blocks)).toEqual(['1:Introducción', '1:Final']);
  });
});

describe('libros reales: casos que fallaban', () => {
  it('ZIP64: lee el directorio desde el registro de 64 bits', async () => {
    const { makeZip, openZip } = await import('../src/parsers/zip');
    const orig = await makeZip([{ name: 'a.txt', data: 'hola' }, { name: 'b.txt', data: 'adiós' }]);
    const e = orig.length - 22;
    const dv = new DataView(orig.buffer, orig.byteOffset, orig.byteLength);
    const cdSize = dv.getUint32(e + 12, true), cdOff = dv.getUint32(e + 16, true);
    const out = new Uint8Array(e + 56 + 20 + 22);
    out.set(orig.subarray(0, e));
    const o = new DataView(out.buffer);
    o.setUint32(e, 0x06064b50, true); o.setBigUint64(e + 4, 44n, true);
    o.setBigUint64(e + 24, 2n, true); o.setBigUint64(e + 32, 2n, true);
    o.setBigUint64(e + 40, BigInt(cdSize), true); o.setBigUint64(e + 48, BigInt(cdOff), true);
    o.setUint32(e + 56, 0x07064b50, true); o.setBigUint64(e + 64, BigInt(e), true); o.setUint32(e + 72, 1, true);
    const end = e + 76;
    o.setUint32(end, 0x06054b50, true); o.setUint16(end + 8, 0xffff, true); o.setUint16(end + 10, 0xffff, true);
    o.setUint32(end + 12, 0xffffffff, true); o.setUint32(end + 16, 0xffffffff, true);
    const z = openZip(out.buffer);
    expect(z.names).toEqual(['a.txt', 'b.txt']);
    expect(await z.text('b.txt')).toBe('adiós');
  });
  it('XHTML de Kobo: <script/> autocerrado no se traga el capítulo', async () => {
    const { xhtmlForHtml } = await import('../src/parsers/epub');
    const src = '<?xml version="1.0"?><html><head><title/><script src="kobo.js"/></head><body><p>Hola <br/>mundo</p><div/></body></html>';
    const doc = new DOMParser().parseFromString(xhtmlForHtml(src), 'text/html');
    expect(doc.body.textContent).toBe('Hola mundo');
  });
});

describe('EPUB que viene de un PDF', () => {
  it('rearma párrafos de renglones sueltos con <br/> y respeta el orden con los títulos', async () => {
    const { linesToParagraphs } = await import('../src/parsers/epub');
    const lines = [
      'Este es un renglón largo que sigue en el siguiente y no termina aquí',
      'porque el párrafo continúa y termina.',
      'Corto.',
      'Otro párrafo que empieza con un renglón también bastante largo y se par-',
      'te con guion al final del renglón para seguir en el que viene después.',
    ];
    expect(linesToParagraphs(lines)).toEqual([
      'Este es un renglón largo que sigue en el siguiente y no termina aquí porque el párrafo continúa y termina.',
      'Corto.',
      'Otro párrafo que empieza con un renglón también bastante largo y se parte con guion al final del renglón para seguir en el que viene después.',
    ]);
  });
});
