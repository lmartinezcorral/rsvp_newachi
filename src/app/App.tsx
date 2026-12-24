import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Converter } from '../convert/Converter';
import { Downloads } from '../explorer/Downloads';
import { Explorer } from '../explorer/Explorer';
import { bookId, deleteBook, getText, listBooks, migrateLegacy, persist, putBook, putText, thumbnail, type Book } from '../library/db';
import { Library, type OpenMode } from '../library/Library';
import { entryId, loadSettings, saveSettings } from '../library/storage';
import { BOOKS, extensionOf, isSupported, MAX_BOOK_BYTES, MAX_BYTES, parseFile, SUPPORTED, whyUnreadable, type ParsedDocument } from '../parsers';
import { markdownName, toMarkdown } from '../parsers/toMarkdown';
import { platform, PermissionError, type DropResult, type PickedFile, type PickedFolder } from '../platform';
import { Reader, type Progress } from '../reader/Reader';
import { tokenAtWord, tokenize } from '../reader/tokenizer';
import { autoColors, contrastRatio } from '../settings/contrast';
import { FONTS, type Settings } from '../settings/defaults';
import { ThemePanel } from '../settings/ThemePanel';
import { Icon } from './Icon';

const LAST_FOLDER_KEY = 'rsvp:lastFolder';

interface Open { doc: ParsedDocument; book: Book; mode: OpenMode }
type Banner = { text: string; action?: { label: string; run(): void } };
type Busy = { name: string; done: number; total: number; abort: AbortController };
type View = 'library' | 'convert';

export function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [books, setBooks] = useState<Book[]>([]);
  const [loading, setLoading] = useState(true);
  const [folder, setFolder] = useState<PickedFolder | null>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const [view, setView] = useState<View>('library');
  const [notice, setNotice] = useState<string | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [busy, setBusy] = useState<Busy | null>(null);
  const [dragging, setDragging] = useState(false);
  const [panel, setPanel] = useState(false);
  const session = useRef(new Map<string, PickedFile>()); // archivos de esta sesión, para reabrir libros sin texto guardado
  const dropToConverter = useRef<((files: PickedFile[]) => void) | null>(null);
  const warnedStorage = useRef(false);

  const warnStorage = (saved: boolean, text: string) => {
    if (!saved && !warnedStorage.current) { warnedStorage.current = true; setNotice(text); }
  };

  const update = useCallback((patch: Partial<Settings>) => {
    setSettings((s) => {
      const next = { ...s, ...patch };
      warnStorage(saveSettings(next), 'No pude guardar tus ajustes en este navegador; se perderán al cerrar.');
      return next;
    });
  }, []);

  // Colores efectivos (RF-19/RF-20) aplicados como variables CSS.
  const colors = useMemo(() => {
    const auto = autoColors(settings.textColor);
    if (settings.backgroundMode === 'auto') return auto;
    const accent = contrastRatio(auto.accent, settings.backgroundColor) >= 4.5 ? auto.accent : settings.textColor;
    return { text: settings.textColor, background: settings.backgroundColor, accent, textAdjusted: false };
  }, [settings.textColor, settings.backgroundMode, settings.backgroundColor]);

  useEffect(() => {
    const root = document.documentElement.style;
    root.setProperty('--rsvp-text', colors.text);
    root.setProperty('--rsvp-bg', colors.background);
    root.setProperty('--rsvp-accent', colors.accent);
    root.setProperty('--rsvp-font', FONTS[settings.fontFamily].css);
    root.setProperty('--rsvp-size', `${settings.fontSize}px`);
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', colors.background);
  }, [colors, settings.fontFamily, settings.fontSize]);

  // Biblioteca: migra los recientes viejos una vez y carga.
  const reload = useCallback(() => listBooks().then(setBooks), []);
  useEffect(() => {
    migrateLegacy().then(reload).catch(() => setNotice('No pude abrir la biblioteca de este navegador (¿modo privado?). Puedes leer, pero no se guardará.'))
      .finally(() => setLoading(false));
  }, [reload]);

  const saveBook = useCallback(async (b: Book) => {
    setBooks((list) => [b, ...list.filter((x) => x.id !== b.id)]);
    try { await putBook(b); } catch { warnStorage(false, 'No pude guardar tu avance en este navegador.'); }
  }, []);

  /** Abrir = queda como el libro de «Hoy» aunque no se pase de página. */
  const show = useCallback((doc: ParsedDocument, book: Book, mode: OpenMode) => {
    const opened = { ...book, openedAt: Date.now() };
    setOpen({ doc, book: opened, mode });
    void saveBook(opened);
  }, [saveBook]);

  const doc = open?.doc;
  const tokens = useMemo(
    () => (doc ? tokenize(doc, { chunkSize: settings.chunkSize, skipCode: settings.skipCodeBlocks }) : []),
    [doc, settings.chunkSize, settings.skipCodeBlocks],
  );
  const openRef = useRef(open);
  openRef.current = open;

  const saveProgress = useCallback((pr: Progress) => {
    const cur = openRef.current;
    if (!cur) return;
    const book: Book = {
      ...cur.book, wordIndex: pr.word, progress: pr.fraction, section: pr.section, chapterLeft: pr.chapterLeft,
      finished: cur.book.finished || pr.fraction >= 0.999, openedAt: Date.now(),
    };
    openRef.current = { ...cur, book };
    void saveBook(book);
  }, [saveBook]);

  /** Lee, procesa y guarda un archivo nuevo en la biblioteca; luego lo abre. */
  const addFile = useCallback(async (file: PickedFile, mode: OpenMode = 'page', openIt = true) => {
    setNotice(null);
    const why = whyUnreadable(file.name);
    if (why) return setNotice(why);
    if (file.sizeBytes === 0) return setNotice('El archivo está vacío, no hay nada que leer.');
    const limit = BOOKS.includes(extensionOf(file.name)) ? MAX_BOOK_BYTES : MAX_BYTES;
    if (file.sizeBytes > limit) {
      const mb = Math.round(file.sizeBytes / 1048576);
      if (!window.confirm(`Este archivo pesa ${mb} MB y puede tardar o trabar la ventana. ¿Lo intento de todos modos?`)) return;
    }
    const abort = new AbortController();
    setBusy({ name: file.name, done: 0, total: 0, abort });
    try {
      const buf = await file.read();
      const id = await bookId(buf);
      const known = books.find((b) => b.id === id);
      const legacy = books.find((b) => b.legacyId === entryId(file.name, file.sizeBytes, file.lastModified));
      const parsed = await parseFile(buf, file.name, {
        equations: settings.latexEquations, signal: abort.signal,
        onProgress: (done, total) => setBusy((b) => b && { ...b, done, total }),
      });
      if (parsed.wordCount === 0) return setNotice('No encontré texto legible en este archivo.');
      const prev = known ?? legacy;
      const book: Book = {
        id, title: parsed.title, author: parsed.author, format: extensionOf(file.name) || 'txt', fileName: file.name,
        sizeBytes: file.sizeBytes, wordCount: parsed.wordCount, addedAt: prev?.addedAt ?? Date.now(),
        openedAt: prev?.openedAt ?? 0, wordIndex: prev?.wordIndex ?? 0, progress: prev?.progress ?? 0, section: prev?.section,
        chapterLeft: prev?.chapterLeft, finished: prev?.finished, absPath: file.absPath, hasText: true,
        cover: known?.cover ?? (parsed.cover ? await thumbnail(parsed.cover) : undefined),
      };
      session.current.set(id, file);
      try {
        await putText(id, parsed);
        await putBook(book);
        if (legacy) await deleteBook(legacy.id);
        void persist();
      } catch {
        warnStorage(false, 'No pude guardar el libro en este navegador (¿sin espacio?). Puedes leerlo ahora, pero no quedará en la biblioteca.');
      }
      setBooks((list) => [book, ...list.filter((b) => b.id !== id && b.id !== legacy?.id)]);
      if (openIt) show(parsed, book, mode);
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') setNotice((e as Error)?.message || 'No pude leer ese archivo. Vuelve a elegirlo.');
    } finally {
      setBusy(null);
    }
  }, [books, settings.latexEquations, show]);

  const openBook = useCallback(async (book: Book, mode: OpenMode) => {
    setNotice(null);
    const text = book.hasText ? await getText(book.id).catch(() => null) : null;
    if (text) return show(text, book, mode);
    const file = session.current.get(book.id) ?? (book.absPath ? await platform.openPath(book.absPath) : null);
    if (file) return addFile(file, mode);
    setNotice(`Vuelve a elegir «${book.fileName}» para retomar donde ibas.`);
    const files = await platform.pickFiles(SUPPORTED);
    if (files?.[0]) await addFile(files[0], mode);
  }, [addFile, show]);

  const saveMarkdown = useCallback(async (book: Book) => {
    const text = await getText(book.id).catch(() => null);
    if (!text) return setNotice('Ese libro no tiene el texto guardado; ábrelo de nuevo para convertirlo.');
    await platform.saveFile(markdownName(book.fileName), new TextEncoder().encode(toMarkdown({ ...text, author: book.author })), 'text/markdown');
  }, []);

  const removeBook = useCallback(async (book: Book) => {
    if (!window.confirm(`¿Quitar «${book.title}» de la biblioteca? Se borran su avance y sus subrayados de este equipo; tu archivo original no se toca.`)) return;
    await deleteBook(book.id);
    setBooks((list) => list.filter((b) => b.id !== book.id));
  }, []);

  const showFolder = (f: PickedFolder) => {
    if (!f.fileCount) return setNotice('Esta carpeta está vacía.');
    setFolder(f);
    if (f.absPath) localStorage.setItem(LAST_FOLDER_KEY, f.absPath);
    const anyReadable = (n: PickedFolder['root']): boolean => n.file ? isSupported(n.name) : !!n.children?.some(anyReadable);
    if (!anyReadable(f.root)) setNotice('No hay libros ni documentos legibles en esta carpeta.');
    else if (f.truncated) setNotice('La carpeta es muy grande: muestro los primeros 5 000 archivos. Abre una subcarpeta para ver el resto.');
    else setNotice(null);
  };

  /** Varios archivos: el primero se abre y el resto entra a la biblioteca en orden. */
  const addMany = useCallback(async (files: PickedFile[]) => {
    const ok = files.filter((f) => !whyUnreadable(f.name));
    const bad = files.filter((f) => whyUnreadable(f.name));
    for (const [i, f] of ok.entries()) await addFile(f, 'page', i === 0);
    if (bad.length) {
      const exts = [...new Set(bad.map((f) => '.' + extensionOf(f.name)))].join(', ');
      setNotice(ok.length ? `Añadí ${ok.length} archivo${ok.length > 1 ? 's' : ''}. Ignoré ${bad.length} (${exts}): ${whyUnreadable(bad[0].name)}` : whyUnreadable(bad[0].name));
    }
  }, [addFile]);

  const addFiles = async () => {
    const files = await platform.pickFiles(SUPPORTED);
    if (files?.length) await addMany(files);
  };

  const addFolder = async () => {
    try {
      const f = await platform.pickFolder();
      if (f) showFolder(f);
    } catch (e) {
      if (e instanceof PermissionError) setNotice('Sin permiso no puedo leer la carpeta. Puedes añadir archivos sueltos con «Añadir libros».');
    }
  };

  const onDrop = useCallback((r: DropResult) => {
    if (open || busy) return; // jamás perder la lectura actual (S-18)
    if (view === 'convert' && dropToConverter.current) {
      const fromFolders = r.folders.flatMap((f) => { const all: PickedFile[] = []; const walk = (n: PickedFolder['root']) => n.file ? all.push(n.file) : n.children?.forEach(walk); walk(f.root); return all; });
      return dropToConverter.current([...r.files, ...fromFolders]);
    }
    if (r.failed && !r.files.length && !r.folders.length) {
      return setNotice('Este navegador no acepta carpetas arrastradas. Usa el botón «Abrir carpeta».');
    }
    if (r.folders[0]) showFolder(r.folders[0]);
    if (r.files.length) void addMany(r.files);
  }, [open, busy, view, addMany]);

  useEffect(() => platform.listenDrop(setDragging, onDrop), [onDrop]);

  // Escritorio: carpeta recordada (RF-27 / S-50) y aviso de actualización (RF-29).
  useEffect(() => {
    if (platform.kind !== 'desktop') return;
    const last = localStorage.getItem(LAST_FOLDER_KEY);
    if (last) platform.reopenFolder(last).then((f) => {
      if (f) return setFolder(f);
      localStorage.removeItem(LAST_FOLDER_KEY);
      setNotice('Ya no puedo acceder a esa carpeta (se movió, se borró o cambió el permiso). Elige otra con «Abrir carpeta».');
    });
    platform.checkForUpdate().then((u) => u && setBanner({
      text: `Hay una versión nueva (${u.version}).`,
      action: {
        label: 'Actualizar y reiniciar',
        run: () => platform.installUpdateAndRestart().catch(() =>
          setNotice('No se pudo completar la actualización; sigues en la versión anterior. Reintenta con conexión o descarga el instalador desde el sitio.')),
      },
    })).catch(() => {});
  }, []);

  // Web: nueva versión del service worker (S-40).
  useEffect(() => {
    const onUpdate = (e: Event) => setBanner({
      text: 'Hay una versión nueva. Recarga para actualizar.',
      action: { label: 'Recargar', run: (e as CustomEvent<() => void>).detail },
    });
    window.addEventListener('rsvp:update', onUpdate);
    return () => window.removeEventListener('rsvp:update', onUpdate);
  }, []);

  const startIndex = open && tokens.length ? tokenAtWord(tokens, open.book.wordIndex) : 0;
  const reading = !!(open && tokens.length);

  return (
    <div className={`app${panel ? ' with-panel' : ''}${reading ? ' reading' : ''}`}>
      <div className="content">
      {banner && (
        <div className="banner" role="status">
          {banner.text}
          {banner.action && !open && <button onClick={banner.action.run}>{banner.action.label}</button>}
          <button className="ghost" onClick={() => setBanner(null)} aria-label="Cerrar aviso"><Icon name="close" /></button>
        </div>
      )}
      {!reading && (
        <nav className="topbar" aria-label="Principal">
          <span className="brand" aria-label="RSVP">RS<span className="focal">V</span>P</span>
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={view === 'library'} onClick={() => setView('library')}><Icon name="book" /> Biblioteca</button>
            <button role="tab" aria-selected={view === 'convert'} onClick={() => setView('convert')}><Icon name="convert" /> Convertir<span className="hide-sm"> a Markdown</span></button>
          </div>
          <button onClick={() => setPanel((v) => !v)} aria-expanded={panel}><Icon name="settings" /> Ajustes</button>
        </nav>
      )}
      {notice && (
        <div className="notice" role="alert">
          {notice}
          <button className="ghost" onClick={() => setNotice(null)} aria-label="Cerrar mensaje"><Icon name="close" /></button>
        </div>
      )}
      {busy && (
        <div className="busy" role="status" aria-live="polite">
          <span>Preparando «{busy.name}»{busy.total ? ` · página ${busy.done} de ${busy.total}` : '…'}</span>
          {busy.total > 0 && <progress value={busy.done} max={busy.total} />}
          <button className="ghost" onClick={() => busy.abort.abort()}>Cancelar</button>
        </div>
      )}
      <main>
        {reading ? (
          <Reader
            key={`${open!.book.id}:${settings.chunkSize}:${settings.skipCodeBlocks}`}
            doc={open!.doc}
            bookId={open!.book.id}
            tokens={tokens}
            startIndex={startIndex}
            initialMode={open!.mode}
            settings={settings}
            onSettings={update}
            onProgress={saveProgress}
            onSaveMarkdown={() => saveMarkdown(open!.book)}
            onOpenSettings={() => setPanel(true)}
            onClose={() => setOpen(null)}
          />
        ) : view === 'convert' ? (
          <Converter
            settings={settings}
            onRegisterDrop={(fn) => { dropToConverter.current = fn; }}
            onAddToLibrary={(f) => addFile(f, 'page', false)}
            onOpen={(f) => addFile(f, 'page', true)}
          />
        ) : (
          <>
            <Library
              books={books}
              loading={loading}
              canPickFolder={platform.canPickFolder}
              sessionMinutes={settings.sessionMinutes}
              onAddFiles={addFiles}
              onAddFolder={addFolder}
              onOpen={(b, mode) => { if (mode === 'rsvp' && !settings.sessionMinutes) update({ sessionMinutes: 10 }); void openBook(b, mode); }}
              onToMarkdown={saveMarkdown}
              onFinished={(b, finished) => saveBook({ ...b, finished, progress: finished ? 1 : b.progress })}
              onRemove={removeBook}
            >
              {folder && <Explorer folder={folder} onOpenFile={(f) => addFile(f)} onClose={() => { setFolder(null); localStorage.removeItem(LAST_FOLDER_KEY); }} />}
            </Library>
            {platform.kind === 'web' && <Downloads />}
          </>
        )}
      </main>
      </div>
      {panel && <ThemePanel settings={settings} colors={colors} onChange={update} onClose={() => setPanel(false)} />}
      {dragging && <div className="dropzone" aria-hidden>{view === 'convert' ? 'Suelta aquí para convertir a Markdown' : 'Suelta aquí tus libros o carpetas'}</div>}
    </div>
  );
}
