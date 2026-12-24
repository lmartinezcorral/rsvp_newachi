import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../app/Icon';
import { FORMATS_LABEL } from '../parsers';
import { PAGE_WPM } from '../settings/defaults';
import type { Book } from './db';

export type OpenMode = 'page' | 'rsvp';
type Sort = 'reciente' | 'titulo' | 'autor';

interface Props {
  books: Book[];
  loading: boolean;
  canPickFolder: boolean;
  sessionMinutes: number;
  children?: React.ReactNode; // árbol de carpeta, si hay una abierta
  onAddFiles(): void;
  onAddFolder(): void;
  onOpen(book: Book, mode: OpenMode): void;
  onToMarkdown(book: Book): void;
  onFinished(book: Book, finished: boolean): void;
  onRemove(book: Book): void;
}

const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const minutes = (words: number) => Math.max(1, Math.round(words / PAGE_WPM));

/** Portada del libro, o una generada con su título cuando el archivo no trae imagen. */
export function Cover({ book, size = 'md' }: { book: Book; size?: 'md' | 'lg' }) {
  const url = useMemo(() => (book.cover ? URL.createObjectURL(book.cover) : null), [book.cover]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  if (url) return <img className={`cover ${size}`} src={url} alt="" loading="lazy" decoding="async" />;
  return (
    <div className={`cover gen ${size}`} aria-hidden>
      <span className="cover-title">{book.title}</span>
      {book.author && <span className="cover-author">{book.author}</span>}
      <span className="cover-format">{book.format.toUpperCase()}</span>
    </div>
  );
}

function Tile({ book, p }: { book: Book; p: Props }) {
  const menuId = `menu-${book.id}`;
  const pct = Math.round(book.progress * 100);
  const state = book.finished ? 'Terminado' : !book.hasText ? 'Vuelve a elegir el archivo' : book.openedAt ? `${pct}%` : `${minutes(book.wordCount)} min`;
  return (
    <li className="tile">
      <button className="tile-open" onClick={() => p.onOpen(book, 'page')} title={book.title}>
        <Cover book={book} />
        <span className="tile-title">{book.title}</span>
        <span className="tile-meta muted">{book.author ? `${book.author} · ` : ''}{state}</span>
        {book.openedAt > 0 && !book.finished && (
          <span className="meter" aria-label={`Avance ${pct}%`}><span style={{ width: `${Math.max(2, pct)}%` }} /></span>
        )}
      </button>
      <button className="ghost tile-more" popoverTarget={menuId} aria-label={`Opciones de «${book.title}»`}>
        <Icon name="more" />
      </button>
      <div className="menu" id={menuId} popover="auto" role="menu">
        <button role="menuitem" onClick={() => p.onOpen(book, 'page')}><Icon name="book" /> Leer en página</button>
        <button role="menuitem" onClick={() => p.onOpen(book, 'rsvp')}><Icon name="bolt" /> Leer en RSVP</button>
        <button role="menuitem" disabled={!book.hasText} onClick={() => p.onToMarkdown(book)}><Icon name="download" /> Guardar como Markdown</button>
        <button role="menuitem" onClick={() => p.onFinished(book, !book.finished)}>
          <Icon name="check" /> {book.finished ? 'Marcar como no terminado' : 'Marcar como terminado'}
        </button>
        <button role="menuitem" className="danger" onClick={() => p.onRemove(book)}><Icon name="trash" /> Quitar de la biblioteca</button>
      </div>
    </li>
  );
}

function Shelf({ title, books, p, start = 8 }: { title: string; books: Book[]; p: Props; start?: number }) {
  const [all, setAll] = useState(false);
  if (!books.length) return null;
  const shown = all ? books : books.slice(0, start);
  return (
    <section className="shelf" aria-label={title}>
      <header className="row between">
        <h2>{title} <span className="muted count">{books.length}</span></h2>
        {books.length > start && (
          <button className="ghost" onClick={() => setAll((v) => !v)} aria-expanded={all}>
            {all ? 'Ver menos' : `Ver todos (${books.length})`}
          </button>
        )}
      </header>
      <ul className="tiles">{shown.map((b) => <Tile key={b.id} book={b} p={p} />)}</ul>
    </section>
  );
}

export function Library(p: Props) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('reciente');
  const q = norm(query.trim());

  const sorted = useMemo(() => {
    const list = q ? p.books.filter((b) => norm(`${b.title} ${b.author ?? ''} ${b.fileName}`).includes(q)) : [...p.books];
    const byText = (f: (b: Book) => string) => (a: Book, b: Book) => f(a).localeCompare(f(b), 'es', { sensitivity: 'base' });
    if (sort === 'titulo') return list.sort(byText((b) => b.title));
    if (sort === 'autor') return list.sort(byText((b) => b.author || '￿'));
    return list.sort((a, b) => (b.openedAt || b.addedAt) - (a.openedAt || a.addedAt));
  }, [p.books, q, sort]);

  const reading = sorted.filter((b) => b.openedAt > 0 && !b.finished);
  const unread = sorted.filter((b) => !b.openedAt && !b.finished);
  const done = sorted.filter((b) => b.finished);
  const today = !q ? [...p.books].filter((b) => b.openedAt > 0 && !b.finished).sort((a, b) => b.openedAt - a.openedAt)[0] : undefined;
  const sessionMin = p.sessionMinutes || 10;
  const empty = !p.loading && p.books.length === 0;

  return (
    <section className="library">
      {empty ? (
        <div className="hero">
          <h1>Tu biblioteca, en este equipo</h1>
          <p className="muted lead">
            Añade tus libros y documentos: léelos en página, como en un lector electrónico, o palabra por palabra
            con RSVP. Retomas siempre donde te quedaste. Tus archivos no salen de este equipo.
          </p>
          <div className="row">
            <button className="primary" onClick={p.onAddFiles}><Icon name="plus" /> Añadir libros</button>
            {p.canPickFolder && <button onClick={p.onAddFolder}><Icon name="folder" /> Abrir una carpeta</button>}
          </div>
          <p className="muted small">También puedes soltarlos en cualquier parte. Formatos: {FORMATS_LABEL}.</p>
        </div>
      ) : (
        today && (
          <section className="today" aria-labelledby="hoy">
            <Cover book={today} size="lg" />
            <div className="today-body">
              <h2 id="hoy" className="today-title">{today.title}</h2>
              {today.author && <p className="muted">{today.author}</p>}
              <p className="today-where">
                {today.section ? <>Sigues en «{today.section}»</> : 'Donde te quedaste'}
                {today.chapterLeft ? <> · {minutes(today.chapterLeft)} min para terminar el capítulo</> : null}
                {' · '}{Math.round(today.progress * 100)}% del libro
              </p>
              <div className="row">
                <button className="primary" onClick={() => p.onOpen(today, 'rsvp')}><Icon name="bolt" /> Leer {sessionMin} min</button>
                <button onClick={() => p.onOpen(today, 'page')}><Icon name="book" /> En página</button>
              </div>
            </div>
          </section>
        )
      )}

      {!empty && (
        <div className="lib-tools">
          <label className="search">
            <Icon name="search" />
            <input type="search" placeholder="Buscar por título o autor" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Buscar en la biblioteca" />
          </label>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Ordenar">
            <option value="reciente">Recientes primero</option>
            <option value="titulo">Por título</option>
            <option value="autor">Por autor</option>
          </select>
          <button className="primary" onClick={p.onAddFiles}><Icon name="plus" /> Añadir libros</button>
          {p.canPickFolder && <button onClick={p.onAddFolder}><Icon name="folder" /> Abrir carpeta</button>}
        </div>
      )}

      {p.children}

      {p.loading && <div className="tiles skeleton" aria-busy="true" aria-label="Cargando biblioteca">{Array.from({ length: 6 }, (_, i) => <span key={i} />)}</div>}
      {q && !sorted.length && <p className="muted">Ningún libro coincide con «{query}».</p>}
      <Shelf title="Leyendo" books={reading} p={p} />
      <Shelf title="Por empezar" books={unread} p={p} start={q ? 999 : 12} />
      <Shelf title="Terminados" books={done} p={p} />
    </section>
  );
}
