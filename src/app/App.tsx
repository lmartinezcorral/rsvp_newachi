import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Downloads } from '../explorer/Downloads';
import { Explorer } from '../explorer/Explorer';
import { entryId, loadLibrary, loadSettings, removeEntry, saveSettings, upsertEntry, type LibraryEntry } from '../library/storage';
import { decode, extensionOf, isSupported, looksBinary, MAX_BYTES, parseText, SUPPORTED, type ParsedDocument } from '../parsers';
import { platform, PermissionError, type DropResult, type PickedFile, type PickedFolder } from '../platform';
import { Reader } from '../reader/Reader';
import { tokenAtWord, tokenize } from '../reader/tokenizer';
import { autoColors, contrastRatio } from '../settings/contrast';
import { FONTS, type Settings } from '../settings/defaults';
import { ThemePanel } from '../settings/ThemePanel';

const FORMATS = 'Formatos soportados: .tex, .md, .txt, .html, .xml y texto plano.';
const LAST_FOLDER_KEY = 'rsvp:lastFolder';

interface Open { doc: ParsedDocument; entry: LibraryEntry }
type Banner = { text: string; action?: { label: string; run(): void } };

export function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [library, setLibrary] = useState<LibraryEntry[]>(loadLibrary);
  const [folder, setFolder] = useState<PickedFolder | null>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [dragging, setDragging] = useState(false);
  const [panel, setPanel] = useState(false);
  const session = useRef(new Map<string, PickedFile>()); // archivos elegidos en esta sesión, para reabrir sin pedirlos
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

  const doc = open?.doc;
  const tokens = useMemo(
    () => (doc ? tokenize(doc, { chunkSize: settings.chunkSize, skipCode: settings.skipCodeBlocks }) : []),
    [doc, settings.chunkSize, settings.skipCodeBlocks],
  );
  const openRef = useRef(open);
  openRef.current = open;

  const saveProgress = useCallback((tokenIndex: number, section?: string) => {
    const cur = openRef.current;
    if (!cur || !tokens.length) return;
    const entry = {
      ...cur.entry, tokenIndex, wordIndex: tokens[Math.min(tokenIndex, tokens.length - 1)].word, section,
      totalTokens: tokens.length, updatedAt: Date.now(),
    };
    const { library, saved } = upsertEntry(entry);
    setLibrary(library);
    warnStorage(saved, 'No pude guardar tu avance en este navegador.');
    setOpen({ ...cur, entry });
  }, [tokens]);

  const openFile = useCallback(async (file: PickedFile) => {
    setNotice(null);
    if (!isSupported(file.name)) return setNotice(`Ese formato todavía no se puede leer. ${FORMATS}`);
    if (file.sizeBytes === 0) return setNotice('El archivo está vacío, no hay nada que leer.');
    if (file.sizeBytes > MAX_BYTES) {
      const mb = Math.round(file.sizeBytes / 1048576);
      if (!window.confirm(`Este archivo pesa ${mb} MB y puede tardar o trabar la ventana. ¿Lo intento de todos modos?`)) return;
    }
    let doc: ParsedDocument;
    try {
      const buf = await file.read();
      if (looksBinary(buf)) return setNotice('Este archivo no parece texto; no se puede leer.');
      doc = parseText(decode(buf), file.name, { equations: settings.latexEquations });
    } catch {
      return setNotice('No pude leer ese archivo. Vuelve a elegirlo.');
    }
    if (doc.wordCount === 0) return setNotice('No encontré texto legible en este archivo.');
    const id = entryId(file.name, file.sizeBytes, file.lastModified);
    session.current.set(id, file);
    const known = loadLibrary().find((e) => e.id === id);
    const entry: LibraryEntry = {
      id, name: file.name, format: extensionOf(file.name) || 'txt', sizeBytes: file.sizeBytes, wordCount: doc.wordCount,
      tokenIndex: known?.tokenIndex ?? 0, wordIndex: known?.wordIndex, section: known?.section,
      totalTokens: known?.totalTokens ?? 0, updatedAt: Date.now(), absPath: file.absPath,
    };
    setOpen({ doc, entry });
  }, [settings.latexEquations]);

  const showFolder = (f: PickedFolder) => {
    if (!f.fileCount) return setNotice('Esta carpeta está vacía.');
    setFolder(f);
    if (f.absPath) localStorage.setItem(LAST_FOLDER_KEY, f.absPath);
    const anyReadable = (n: PickedFolder['root']): boolean => n.file ? isSupported(n.name) : !!n.children?.some(anyReadable);
    if (!anyReadable(f.root)) setNotice(`No hay archivos legibles aquí. Soportados: .tex, .md, .txt, .html, .xml y texto plano.`);
    else if (f.truncated) setNotice('La carpeta es muy grande: muestro los primeros 5 000 archivos. Abre una subcarpeta para ver el resto.');
    else setNotice(null);
  };

  const addFiles = async () => {
    const files = await platform.pickFiles(SUPPORTED);
    if (files?.length) await openFile(files[0]);
    files?.slice(1).forEach((f) => session.current.set(entryId(f.name, f.sizeBytes, f.lastModified), f));
  };

  const addFolder = async () => {
    try {
      const f = await platform.pickFolder();
      if (f) showFolder(f);
    } catch (e) {
      if (e instanceof PermissionError) setNotice('Sin permiso no puedo leer la carpeta. Puedes añadir archivos sueltos con «Añadir archivo».');
    }
  };

  const openRecent = async (e: LibraryEntry) => {
    const file = session.current.get(e.id) ?? (e.absPath ? await platform.openPath(e.absPath) : null);
    if (file) return openFile(file);
    setNotice(`Vuelve a elegir «${e.name}» para retomar donde ibas.`);
    addFiles();
  };

  const onDrop = useCallback((r: DropResult) => {
    if (open) return; // jamás perder la lectura actual (S-18)
    if (r.failed && !r.files.length && !r.folders.length) {
      return setNotice('Este navegador no acepta carpetas arrastradas. Usa el botón «Añadir carpeta».');
    }
    if (r.folders[0]) showFolder(r.folders[0]);
    const ok = r.files.filter((f) => isSupported(f.name));
    const bad = r.files.filter((f) => !isSupported(f.name));
    ok.slice(1).forEach((f) => session.current.set(entryId(f.name, f.sizeBytes, f.lastModified), f));
    if (ok[0]) openFile(ok[0]).then(() => {
      if (bad.length) {
        const exts = [...new Set(bad.map((f) => '.' + extensionOf(f.name)))].join(', ');
        setNotice(`Añadí ${ok.length} archivo${ok.length > 1 ? 's' : ''}. Ignoré ${bad.length} por formato no soportado (${exts}).`);
      }
    });
    else if (bad.length && !r.folders.length) setNotice(`Ese formato todavía no se puede leer. ${FORMATS}`);
  }, [open, openFile]);

  useEffect(() => platform.listenDrop(setDragging, onDrop), [onDrop]);

  // Escritorio: carpeta recordada (RF-27 / S-50) y aviso de actualización (RF-29).
  useEffect(() => {
    if (platform.kind !== 'desktop') return;
    const last = localStorage.getItem(LAST_FOLDER_KEY);
    if (last) platform.reopenFolder(last).then((f) => {
      if (f) return setFolder(f);
      localStorage.removeItem(LAST_FOLDER_KEY);
      setNotice('Ya no puedo acceder a esa carpeta (se movió, se borró o cambió el permiso). Elige otra con «Añadir carpeta».');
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

  // Retomar por palabra (estable); las entradas viejas solo tienen el índice de token.
  const startIndex = !open || !tokens.length ? 0
    : open.entry.wordIndex !== undefined ? tokenAtWord(tokens, open.entry.wordIndex)
    : Math.min(open.entry.tokenIndex, tokens.length - 1);

  return (
    <div className={`app${panel ? ' with-panel' : ''}${open ? ' reading' : ''}`}>
      <div className="content">
      {banner && (
        <div className="banner" role="status">
          {banner.text}
          {banner.action && !open && <button onClick={banner.action.run}>{banner.action.label}</button>}
          <button className="ghost" onClick={() => setBanner(null)} aria-label="Cerrar aviso">✕</button>
        </div>
      )}
      <nav className="topbar">
        <span className="brand" aria-label="RSVP">RS<span className="focal">V</span>P</span>
        <button onClick={() => setPanel((v) => !v)} aria-expanded={panel}>Ajustes</button>
      </nav>
      {notice && (
        <div className="notice" role="alert">
          {notice}
          <button className="ghost" onClick={() => setNotice(null)} aria-label="Cerrar mensaje">✕</button>
        </div>
      )}
      <main>
        {open && tokens.length ? (
          <Reader
            key={`${open.entry.id}:${settings.chunkSize}:${settings.skipCodeBlocks}`}
            doc={open.doc}
            tokens={tokens}
            startIndex={startIndex}
            wpm={settings.wpm}
            showGuides={settings.showGuides}
            pauseAtChapter={settings.pauseAtChapter}
            sessionMinutes={settings.sessionMinutes}
            onSettings={update}
            onWpm={(wpm) => update({ wpm })}
            onProgress={saveProgress}
            onClose={() => setOpen(null)}
          />
        ) : (
          <>
            <Explorer
              canPickFolder={platform.canPickFolder}
              folder={folder}
              library={library}
              wpm={settings.wpm}
              onAddFiles={addFiles}
              onAddFolder={addFolder}
              onOpenFile={openFile}
              onOpenRecent={openRecent}
              onRemoveRecent={(id) => setLibrary(removeEntry(id))}
            />
            {platform.kind === 'web' && <Downloads />}
          </>
        )}
      </main>
      </div>
      {panel && <ThemePanel settings={settings} colors={colors} onChange={update} onClose={() => setPanel(false)} />}
      {dragging && <div className="dropzone" aria-hidden>Suelta aquí tus archivos o carpetas</div>}
    </div>
  );
}
