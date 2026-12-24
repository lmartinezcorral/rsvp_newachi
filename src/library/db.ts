// Biblioteca en IndexedDB: libros (metadatos + miniatura), texto procesado (gzip) y subrayados.
// Todo queda en este equipo. Cumple el «upgrade: IndexedDB» anotado en storage.ts.
import type { ParsedDocument } from '../parsers';
import { gunzip, gzip } from '../parsers/zip';
import { loadLibrary, type LibraryEntry } from './storage';

export interface Book {
  id: string;
  title: string;
  author?: string;
  format: string;
  fileName: string;
  sizeBytes: number;
  wordCount: number;
  addedAt: number;
  openedAt: number; // 0 = nunca abierto
  wordIndex: number; // posición estable
  progress: number; // 0..1
  section?: string; // capítulo donde quedó
  chapterLeft?: number; // palabras que faltan para terminar ese capítulo
  finished?: boolean;
  cover?: Blob; // miniatura ya reducida
  absPath?: string; // escritorio
  hasText: boolean; // false: entrada vieja sin contenido guardado (hay que volver a elegir el archivo)
  legacyId?: string; // id de la biblioteca anterior (nombre|tamaño|fecha)
}

export type MarkColor = 'amarillo' | 'verde' | 'azul' | 'rosa';
export interface Mark {
  id: string;
  bookId: string;
  start: number; // palabra inicial (estable)
  end: number; // palabra final, incluida
  color: MarkColor;
  note?: string;
  text: string;
  section?: string;
  createdAt: number;
}

const NAME = 'rsvp';
const MIGRATED = 'rsvp:library:migrated';
let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('books', { keyPath: 'id' });
      db.createObjectStore('texts');
      db.createObjectStore('marks', { keyPath: 'id' }).createIndex('bookId', 'bookId');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { opening = null; reject(req.error); };
  });
  return opening;
}

function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  return open().then((db) => new Promise<T>((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req ? req.result : (undefined as T));
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

export const listBooks = () => run<Book[]>('books', 'readonly', (s) => s.getAll());
export const getBook = (id: string) => run<Book | undefined>('books', 'readonly', (s) => s.get(id));
export const putBook = (b: Book) => run('books', 'readwrite', (s) => { s.put(b); });

export async function deleteBook(id: string) {
  await run('books', 'readwrite', (s) => { s.delete(id); });
  await run('texts', 'readwrite', (s) => { s.delete(id); });
  for (const m of await listMarks(id)) await deleteMark(m.id);
}

export async function putText(id: string, doc: ParsedDocument) {
  const { cover: _cover, ...rest } = doc; // la portada vive en el libro, ya reducida
  const data = await gzip(new TextEncoder().encode(JSON.stringify(rest)));
  await run('texts', 'readwrite', (s) => { s.put(data, id); });
}

export async function getText(id: string): Promise<ParsedDocument | null> {
  const data = await run<Uint8Array | undefined>('texts', 'readonly', (s) => s.get(id));
  if (!data) return null;
  return JSON.parse(new TextDecoder().decode(await gunzip(data))) as ParsedDocument;
}

export const listMarks = (bookId: string) =>
  run<Mark[]>('marks', 'readonly', (s) => s.index('bookId').getAll(bookId)).then((m) => m.sort((a, b) => a.start - b.start));
export const putMark = (m: Mark) => run('marks', 'readwrite', (s) => { s.put(m); });
export const deleteMark = (id: string) => run('marks', 'readwrite', (s) => { s.delete(id); });

/** Identidad por contenido: el mismo libro añadido dos veces (o con otro nombre) es uno solo. */
export async function bookId(buf: ArrayBuffer): Promise<string> {
  const head = new Uint8Array(buf, 0, Math.min(buf.byteLength, 1048576));
  const sizeTag = new TextEncoder().encode(`|${buf.byteLength}`);
  const data = new Uint8Array(head.length + sizeTag.length);
  data.set(head);
  data.set(sizeTag, head.length);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(hash.slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Miniatura de portada (≤ 320 px de ancho, WebP/JPEG): unos 20 KB por libro. */
export async function thumbnail(cover: Blob): Promise<Blob | undefined> {
  try {
    const img = await createImageBitmap(cover);
    const w = Math.min(320, img.width);
    const h = Math.round((img.height / img.width) * w);
    const canvas = new OffscreenCanvas(w, h);
    canvas.getContext('2d')!.drawImage(img, 0, 0, w, h);
    img.close();
    return await canvas.convertToBlob({ type: 'image/webp', quality: 0.8 });
  } catch {
    return undefined; // imagen dañada o formato raro: se usa la portada generada
  }
}

/** Pide que el navegador no borre la biblioteca al faltar espacio. */
export const persist = () => navigator.storage?.persist?.().catch(() => false);
export const usage = () => navigator.storage?.estimate?.().catch(() => undefined);

/** Pasa los recientes de localStorage a la biblioteca nueva, una sola vez. */
export async function migrateLegacy(): Promise<void> {
  if (localStorage.getItem(MIGRATED)) return;
  const old: LibraryEntry[] = loadLibrary();
  for (const e of old) {
    const progress = e.totalTokens ? Math.min(1, e.tokenIndex / Math.max(1, e.totalTokens - 1)) : 0;
    await putBook({
      id: `legacy-${e.id}`, legacyId: e.id, title: e.name.replace(/\.[^.]+$/, '').replace(/^\d+[_\s-]+/, '').replace(/_+/g, ' '),
      format: e.format, fileName: e.name, sizeBytes: e.sizeBytes, wordCount: e.wordCount, addedAt: e.updatedAt,
      openedAt: e.updatedAt, wordIndex: e.wordIndex ?? 0, progress, section: e.section, finished: progress >= 1,
      absPath: e.absPath, hasText: false,
    });
  }
  localStorage.setItem(MIGRATED, '1');
}
