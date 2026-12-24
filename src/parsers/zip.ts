// ZIP mínimo para EPUB, DOCX y ODT (lectura) y para bajar varios .md juntos (escritura).
// ponytail: sin jszip; el navegador ya trae (de)compresión «deflate-raw». Lee ZIP64 (algunas herramientas
// lo escriben aunque el libro pese poco); sin cifrado.

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const utf8 = new TextDecoder('utf-8');

export async function pump(stream: { readable: ReadableStream<Uint8Array>; writable: WritableStream<BufferSource> }, data: Uint8Array) {
  const w = stream.writable.getWriter();
  void w.write(data as BufferSource).then(() => w.close()).catch(() => {});
  const reader = stream.readable.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    parts.push(value);
    total += value.length;
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

export interface Zip {
  names: string[];
  has(name: string): boolean;
  bytes(name: string): Promise<Uint8Array>;
  text(name: string): Promise<string>;
}

export class ZipError extends Error {}

export function isZip(buf: ArrayBuffer): boolean {
  const b = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
  return b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
}

export function openZip(buf: ArrayBuffer): Zip {
  const v = new DataView(buf);
  let end = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) {
    if (v.getUint32(i, true) === EOCD) { end = i; break; }
  }
  if (end < 0) throw new ZipError('El archivo está dañado o no es un ZIP.');
  let count = v.getUint16(end + 10, true);
  let p = v.getUint32(end + 16, true);
  const big = (at: number) => Number(v.getBigUint64(at, true));
  // ZIP64: el directorio real lo indica el localizador que precede al fin de directorio.
  if ((count === 0xffff || p === 0xffffffff) && end >= 20 && v.getUint32(end - 20, true) === 0x07064b50) {
    const z64 = big(end - 12);
    if (z64 + 56 > buf.byteLength || v.getUint32(z64, true) !== 0x06064b50) throw new ZipError('El archivo está dañado o no es un ZIP.');
    count = big(z64 + 32);
    p = big(z64 + 48);
  }
  const entries = new Map<string, { method: number; size: number; offset: number }>();
  for (let i = 0; i < count && v.getUint32(p, true) === CENTRAL; i++) {
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const name = utf8.decode(new Uint8Array(buf, p + 46, nameLen));
    let size = v.getUint32(p + 20, true);
    let offset = v.getUint32(p + 42, true);
    if (size === 0xffffffff || offset === 0xffffffff) {
      // Campo extra ZIP64 (0x0001): trae, en orden, solo los valores que no cupieron en 32 bits.
      for (let x = p + 46 + nameLen; x + 4 <= p + 46 + nameLen + extraLen; x += 4 + v.getUint16(x + 2, true)) {
        if (v.getUint16(x, true) !== 1) continue;
        let at = x + 4;
        if (v.getUint32(p + 24, true) === 0xffffffff) at += 8; // tamaño sin comprimir: no lo usamos
        if (size === 0xffffffff) { size = big(at); at += 8; }
        if (offset === 0xffffffff) offset = big(at);
        break;
      }
    }
    entries.set(name, { method: v.getUint16(p + 10, true), size, offset });
    p += 46 + nameLen + extraLen + v.getUint16(p + 32, true);
  }
  // Las rutas internas no distinguen mayúsculas en la práctica (OEBPS/Text vs oebps/text).
  const lower = new Map([...entries.keys()].map((k) => [k.toLowerCase(), k]));
  const find = (name: string) => entries.get(name) ?? entries.get(lower.get(name.toLowerCase()) ?? '');

  const bytes = async (name: string) => {
    const e = find(name);
    if (!e) throw new ZipError(`Falta «${name}» dentro del archivo.`);
    if (e.offset + 30 > buf.byteLength || v.getUint32(e.offset, true) !== LOCAL) throw new ZipError('El archivo está dañado.');
    const start = e.offset + 30 + v.getUint16(e.offset + 26, true) + v.getUint16(e.offset + 28, true);
    const data = new Uint8Array(buf, start, e.size);
    if (e.method === 0) return data;
    if (e.method === 8) return pump(new DecompressionStream('deflate-raw'), data);
    throw new ZipError('El archivo usa una compresión que no conozco.');
  };
  return {
    names: [...entries.keys()],
    has: (name) => !!find(name),
    bytes,
    text: async (name) => utf8.decode(await bytes(name)),
  };
}

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Arma un ZIP con los archivos dados; `deflate` comprime (más lento, más chico). */
export async function makeZip(files: { name: string; data: Uint8Array | string }[], deflate = false): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const raw = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const body = deflate ? await pump(new CompressionStream('deflate-raw'), raw) : raw;
    const name = enc.encode(f.name);
    const crc = crc32(raw);
    const head = (sig: number, size: number) => {
      const h = new DataView(new ArrayBuffer(size));
      h.setUint32(0, sig, true);
      return h;
    };
    const l = head(LOCAL, 30);
    l.setUint16(4, 20, true); l.setUint16(6, 0x0800, true); l.setUint16(8, deflate ? 8 : 0, true);
    l.setUint32(14, crc, true); l.setUint32(18, body.length, true); l.setUint32(22, raw.length, true);
    l.setUint16(26, name.length, true);
    const c = head(CENTRAL, 46);
    c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, deflate ? 8 : 0, true);
    c.setUint32(16, crc, true); c.setUint32(20, body.length, true); c.setUint32(24, raw.length, true);
    c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
    locals.push(new Uint8Array(l.buffer), name, body);
    centrals.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + body.length;
  }
  const cdSize = centrals.reduce((n, a) => n + a.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, EOCD, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, cdSize, true); e.setUint32(16, offset, true);
  const parts = [...locals, ...centrals, new Uint8Array(e.buffer)];
  const out = new Uint8Array(parts.reduce((n, a) => n + a.length, 0));
  let at = 0;
  for (const a of parts) { out.set(a, at); at += a.length; }
  return out;
}

/** gzip / gunzip para guardar documentos procesados en la biblioteca. */
export const gzip = (data: Uint8Array) => pump(new CompressionStream('gzip'), data);
export const gunzip = (data: Uint8Array) => pump(new DecompressionStream('gzip'), data);
