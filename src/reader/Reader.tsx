import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../app/Icon';
import { deleteMark, listMarks, putMark, type Mark, type MarkColor } from '../library/db';
import type { OpenMode } from '../library/Library';
import type { ParsedDocument } from '../parsers';
import { markdownName } from '../parsers/toMarkdown';
import { platform } from '../platform';
import { accentOn } from '../settings/contrast';
import { FONTS, PAGE_THEMES, PAGE_WPM, SESSION_OPTIONS, WPM_MAX, WPM_MIN, type Settings } from '../settings/defaults';
import { PagedView, type Selection } from './PagedView';
import { NotesPanel, SearchPanel, SelectionMenu, TypePanel } from './Panels';
import { marksToMarkdown } from './search';
import { buildSections, chapterAt, mainStart, sectionAt, spanMs, type Section } from './sections';
import { blockStart, sentenceStart, tokenMs, type Token } from './tokenizer';
import { useClock } from './useClock';

export interface Progress { word: number; fraction: number; section?: string; chapterLeft?: number }

interface Props {
  doc: ParsedDocument;
  bookId: string;
  tokens: Token[];
  startIndex: number;
  initialMode: OpenMode;
  settings: Settings;
  onSettings(patch: Partial<Settings>): void;
  onProgress(p: Progress): void;
  onSaveMarkdown(): void;
  onOpenSettings(): void;
  onClose(): void;
}

type Drawer = null | 'index' | 'search' | 'notes' | 'type';
type Stop = { kind: 'chapter'; done: Section; next?: Section } | { kind: 'session'; ms: number; words: number };

const fmtMin = (ms: number) => {
  const min = Math.round(ms / 60000);
  return min < 1 ? 'menos de 1 min' : `${min} min`;
};
const pct = (i: number, n: number) => `${Math.round(((i + 1) / n) * 100)}%`;
const wordsMin = (words: number) => fmtMin((words / PAGE_WPM) * 60000);

/** Divide el token en antes / letra focal / después (por puntos de código, no por unidades UTF-16). */
function splitOrp(t: Token) {
  const chars = Array.from(t.text);
  return [chars.slice(0, t.orpIndex).join(''), chars[t.orpIndex] ?? '', chars.slice(t.orpIndex + 1).join('')] as const;
}

export function Reader(p: Props) {
  const { doc, tokens, startIndex, settings, onSettings } = p;
  const { wpm, showGuides, pauseAtChapter, sessionMinutes } = settings;
  const sections = useMemo(() => buildSections(doc, tokens), [doc, tokens]);
  const chapterStarts = useMemo(() => new Set(sections.filter((s) => s.chapter).map((s) => s.start)), [sections]);

  // Paradas del RSVP: fin de capítulo (si está activo) y fin de sesión (al cerrar la oración en curso).
  const stopReason = useRef<Stop | null>(null);
  const session = useRef({ ms: 0, word: startIndex });
  const optsRef = useRef({ pauseAtChapter, sessionMinutes });
  optsRef.current = { pauseAtChapter, sessionMinutes };
  const playedRef = useRef<{ current: number }>({ current: 0 });
  const shouldStop = (i: number) => {
    const o = optsRef.current;
    if (o.pauseAtChapter && chapterStarts.has(i)) {
      const done = chapterAt(sections, i - 1);
      if (done) {
        stopReason.current = { kind: 'chapter', done, next: sections.find((s) => s.start === i && s.chapter) };
        return true;
      }
    }
    const elapsed = playedRef.current.current - session.current.ms;
    if (o.sessionMinutes > 0 && elapsed >= o.sessionMinutes * 60000 && tokens[i - 1]?.endsSentence) {
      stopReason.current = { kind: 'session', ms: elapsed, words: Math.max(0, tokens[i].word - tokens[session.current.word].word) };
      return true;
    }
    return false;
  };

  const clock = useClock(tokens, wpm, startIndex, shouldStop);
  playedRef.current = clock.playedMs;
  const { index, playing, finished } = clock;
  const token = tokens[index];
  const [mode, setMode] = useState<OpenMode>(p.initialMode);
  const [drawer, setDrawer] = useState<Drawer>(null);
  const [stop, setStop] = useState<Stop | null>(null);
  const [started, setStarted] = useState(false);
  const [chrome, setChrome] = useState(true);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [sel, setSel] = useState<Selection | null>(null);
  const [flash, setFlash] = useState<number | null>(null);
  const [searchSeed, setSearchSeed] = useState('');
  const turnRef = useRef<((dir: -1 | 1) => void) | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const indexRef = useRef(index);
  indexRef.current = index;
  const chapter = chapterAt(sections, index);
  const here = sectionAt(sections, index);

  useEffect(() => { listMarks(p.bookId).then(setMarks).catch(() => {}); }, [p.bookId]);

  const progressRef = useRef(p.onProgress);
  progressRef.current = p.onProgress;
  const save = useCallback(() => {
    const i = indexRef.current;
    const ch = chapterAt(sections, i);
    progressRef.current({
      word: tokens[i]?.word ?? 0,
      fraction: tokens.length > 1 ? i / (tokens.length - 1) : 1,
      section: ch?.title,
      chapterLeft: ch ? Math.max(0, (tokens[ch.end - 1]?.word ?? 0) - (tokens[i]?.word ?? 0)) : undefined,
    });
  }, [sections, tokens]);

  // Posición persistente: al pausar, cada 5 s leyendo, al pasar de página, al ocultar y al salir (RF-17).
  useEffect(() => {
    if (playing) return;
    save();
    if (stopReason.current) { setStop(stopReason.current); stopReason.current = null; }
  }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(save, 5000);
    return () => clearInterval(id);
  }, [playing, save]);
  useEffect(() => {
    window.addEventListener('pagehide', save);
    return () => window.removeEventListener('pagehide', save);
  }, [save]);
  const pageSave = useRef<ReturnType<typeof setTimeout>>(undefined);

  const remainingMs = useMemo(() => {
    let ms = 0;
    for (let i = index; i < tokens.length; i++) ms += tokenMs(tokens[i], wpm);
    return ms;
  }, [index, tokens, wpm]);

  const play = () => {
    setStop(null);
    setMode('rsvp');
    setDrawer(null);
    setStarted(true);
    if (!started || stop?.kind === 'session') session.current = { ms: clock.playedMs.current, word: indexRef.current };
    clock.play();
  };
  const close = () => { clock.pause(); save(); p.onClose(); };
  const toggle = () => (playing ? clock.pause() : play());
  /** Ir a un token (índice, búsqueda, nota): en página lo marca; en RSVP queda listo para seguir. */
  const goTo = (i: number, mark = false) => {
    clock.pause();
    clock.seek(i);
    setStop(null);
    setStarted(true);
    setSel(null);
    if (window.innerWidth < 900) setDrawer(null);
    if (mark) setFlash(i);
  };
  const toPage = (i = index) => { goTo(i); setMode('page'); setDrawer(null); };
  const step = (dir: -1 | 1) => { setStop(null); clock.seek(sentenceStart(tokens, index, dir)); };
  const setWpm = (v: number) => onSettings({ wpm: Math.max(WPM_MIN, Math.min(WPM_MAX, v)) });
  const fullscreen = () =>
    document.fullscreenElement ? document.exitFullscreen() : stageRef.current?.closest('.reader')?.requestFullscreen();
  const openDrawer = (d: Exclude<Drawer, null>) => { clock.pause(); setSel(null); setDrawer((cur) => (cur === d ? null : d)); };

  const seekRef = useRef(clock.seek);
  seekRef.current = clock.seek;
  const onPosition = useCallback((i: number) => {
    if (indexRef.current !== i) seekRef.current(i);
  }, []);
  // Cualquier cambio de lugar sin reproducir (pasar página, índice, búsqueda, nota, barra) se guarda.
  useEffect(() => {
    if (playing) return;
    clearTimeout(pageSave.current);
    pageSave.current = setTimeout(save, 700);
    return () => clearTimeout(pageSave.current);
  }, [index, playing, save]);

  // Subrayados: se guardan por palabra, así sobreviven a cualquier ajuste.
  const saveMark = async (color: MarkColor, note?: string) => {
    if (!sel) return;
    const m: Mark = sel.mark ? { ...sel.mark, color, note } : {
      id: crypto.randomUUID(), bookId: p.bookId, start: tokens[sel.start].word,
      end: tokens[sel.end].word + tokens[sel.end].text.split(/\s+/).length - 1, color, note,
      text: tokens.slice(sel.start, sel.end + 1).map((t) => t.text).join(' '), section: chapterAt(sections, sel.start)?.title,
      createdAt: Date.now(),
    };
    await putMark(m).catch(() => {});
    setMarks((list) => [...list.filter((x) => x.id !== m.id), m].sort((a, b) => a.start - b.start));
    window.getSelection()?.removeAllRanges();
    setSel(null);
  };
  const removeMark = async () => {
    if (!sel?.mark) return;
    await deleteMark(sel.mark.id).catch(() => {});
    setMarks((list) => list.filter((x) => x.id !== sel.mark!.id));
    setSel(null);
  };
  const exportMarks = () => platform.saveFile(
    `subrayados_${markdownName(doc.title)}`, new TextEncoder().encode(marksToMarkdown(doc.title, doc.author, marks)), 'text/markdown',
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Con foco en un control, el control manda (S-31): no duplicar la acción.
      const onControl = e.target instanceof Element && e.target.closest('input, select, textarea, button, .panel, .drawer, .selmenu');
      if (onControl && e.key !== 'Escape') return;
      const common: Record<string, () => void> = {
        i: () => openDrawer('index'),
        b: () => openDrawer('search'),
        n: () => openDrawer('notes'),
        f: fullscreen,
        Escape: () => (sel ? setSel(null) : drawer ? setDrawer(null) : mode === 'rsvp' && playing ? clock.pause() : close()),
      };
      const keys: Record<string, () => void> = mode === 'page' ? {
        ...common,
        ArrowLeft: () => turnRef.current?.(-1),
        ArrowRight: () => turnRef.current?.(1),
        PageUp: () => turnRef.current?.(-1),
        PageDown: () => turnRef.current?.(1),
        ' ': () => turnRef.current?.(e.shiftKey ? -1 : 1),
        r: play,
      } : {
        ...common,
        ' ': toggle,
        ArrowLeft: () => step(-1),
        ArrowRight: () => step(1),
        ArrowUp: () => setWpm(wpm + 25),
        '+': () => setWpm(wpm + 25),
        ArrowDown: () => setWpm(wpm - 25),
        '-': () => setWpm(wpm - 25),
        p: () => toPage(),
      };
      const action = keys[e.key];
      if (action) { e.preventDefault(); action(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const theme = PAGE_THEMES[settings.pageTheme];
  const pageStyle = {
    '--page-font': FONTS[settings.pageFont].css,
    '--page-size': `${settings.pageSize}px`,
    '--page-leading': settings.pageLeading,
    ...(theme.background ? { '--page-bg': theme.background, '--page-text': theme.text, '--rsvp-accent': accentOn(theme.background) } : {}),
  } as React.CSSProperties;

  if (finished && mode === 'rsvp') {
    const minutes = clock.playedMs.current / 60000;
    return (
      <section className="reader-end" aria-live="polite">
        <h2>Terminaste «{doc.title}»</h2>
        <p>
          {doc.wordCount.toLocaleString('es-MX')} palabras · {fmtMin(clock.playedMs.current)} de lectura
          {minutes > 0.05 && <> · {Math.round(doc.wordCount / minutes).toLocaleString('es-MX')} palabras por minuto en promedio</>}
        </p>
        <div className="row">
          <button className="primary" onClick={() => { clock.seek(0); play(); }}>Releer</button>
          <button onClick={() => setDrawer('notes')}>Ver mis subrayados</button>
          <button onClick={close}>Volver a la biblioteca</button>
        </div>
      </section>
    );
  }

  const header = (
    <header className="reader-bar">
      <button className="ghost" onClick={close} aria-label="Volver a la biblioteca" title="Biblioteca (Esc)"><Icon name="back" /> <span className="hide-sm">Biblioteca</span></button>
      <div className="reader-where">
        <h1 className="reader-title" title={doc.title}>{doc.title}</h1>
        {chapter && <span className="muted" title={here?.title}>{here && here !== chapter ? `${chapter.title} · ${here.title}` : chapter.title}</span>}
      </div>
      <div className="row tight reader-tools">
        <div className="segmented mode" role="radiogroup" aria-label="Modo de lectura">
          <button role="radio" aria-checked={mode === 'page'} onClick={() => toPage()} title="Página (P)" aria-label="Página"><Icon name="book" /> <span className="hide-sm">Página</span></button>
          <button role="radio" aria-checked={mode === 'rsvp'} onClick={() => { setMode('rsvp'); setDrawer(null); setSel(null); }} title="RSVP (R)" aria-label="RSVP, palabra por palabra"><Icon name="bolt" /> <span className="hide-sm">RSVP</span></button>
        </div>
        {sections.length > 0 && <button className="ghost" aria-pressed={drawer === 'index'} onClick={() => openDrawer('index')} title="Índice (I)" aria-label="Índice"><Icon name="toc" /></button>}
        <button className="ghost" aria-pressed={drawer === 'search'} onClick={() => { setSearchSeed(''); openDrawer('search'); }} title="Buscar (B)" aria-label="Buscar en el libro"><Icon name="search" /></button>
        <button className="ghost" aria-pressed={drawer === 'notes'} onClick={() => openDrawer('notes')} title="Subrayados y notas (N)" aria-label="Subrayados y notas">
          <Icon name="notes" />{marks.length > 0 && <span className="badge">{marks.length}</span>}
        </button>
        <button className="ghost" aria-pressed={drawer === 'type'} onClick={() => openDrawer('type')} title="Letra y página" aria-label="Letra y página"><Icon name="type" /></button>
        <button className="ghost" onClick={p.onSaveMarkdown} title="Guardar el libro como Markdown" aria-label="Guardar como Markdown"><Icon name="download" /></button>
      </div>
    </header>
  );

  const drawerEl = drawer === 'index' ? (
    <aside className="drawer" aria-label="Índice del documento">
      <header className="row between">
        <h2>Índice</h2>
        <button className="ghost" onClick={() => setDrawer(null)} aria-label="Cerrar"><Icon name="close" /></button>
      </header>
      <nav className="toc">
        <ol>
          {sections.map((s, i) => {
            const current = s === here;
            return (
              <li key={i} className={`lvl${Math.min(s.level, 3)}${s.front ? ' front' : ''}${current ? ' current' : ''}`}>
                <button className="ghost" onClick={() => goTo(s.start)} aria-current={current ? 'true' : undefined}>
                  <span>{s.title}</span>
                  <span className="muted">
                    {s.front ? 'preliminares · ' : ''}{mode === 'page' ? wordsMin((tokens[s.end - 1]?.word ?? 0) - (tokens[s.start]?.word ?? 0)) : fmtMin(spanMs(tokens, s.start, s.end, wpm))}
                    {index >= s.start && index < s.end ? ' · aquí vas' : index >= s.end ? ' · leído' : ''}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
    </aside>
  ) : drawer === 'search' ? (
    <SearchPanel tokens={tokens} sections={sections} initial={searchSeed} onGo={(i) => { goTo(i, true); setMode('page'); }} onClose={() => setDrawer(null)} />
  ) : drawer === 'notes' ? (
    <NotesPanel marks={marks} title={doc.title} onGo={(m) => { goTo(tokens.findIndex((t) => t.word >= m.start), true); setMode('page'); }} onExport={exportMarks} onClose={() => setDrawer(null)} />
  ) : drawer === 'type' ? (
    <TypePanel settings={settings} onChange={onSettings} onMore={p.onOpenSettings} onClose={() => setDrawer(null)} />
  ) : null;

  if (mode === 'page') {
    const ch = chapter;
    const chLeft = ch ? (tokens[ch.end - 1]?.word ?? 0) - (token?.word ?? 0) : 0;
    const bookLeft = (tokens[tokens.length - 1]?.word ?? 0) - (token?.word ?? 0);
    const footer = settings.pageFooter === 'capitulo' && ch ? `${wordsMin(chLeft)} para terminar el capítulo`
      : settings.pageFooter === 'pct' ? `${pct(index, tokens.length)} del libro`
      : `${wordsMin(bookLeft)} para terminar el libro`;
    const nextFooter = { capitulo: 'libro', libro: 'pct', pct: 'capitulo' } as const;
    return (
      <section className={`reader page-mode${chrome ? '' : ' immersive'}${theme.background ? ' themed' : ''}`} style={pageStyle}>
        {header}
        <div className="reader-body">
          <PagedView
            doc={doc}
            tokens={tokens}
            sections={sections}
            index={index}
            marks={marks}
            flash={flash}
            margin={settings.pageMargin}
            typeKey={`${settings.pageFont}:${settings.pageSize}:${settings.pageLeading}`}
            turnRef={turnRef}
            onPosition={onPosition}
            onSelect={setSel}
            onToggleChrome={() => setChrome((v) => !v)}
          />
          {drawerEl}
        </div>
        <footer className="page-foot">
          <button className="ghost" onClick={() => turnRef.current?.(-1)} aria-label="Página anterior"><Icon name="back" /></button>
          <button className="ghost foot-info" onClick={() => onSettings({ pageFooter: nextFooter[settings.pageFooter] })} title="Toca para cambiar lo que se muestra">
            {footer}
          </button>
          <button className="ghost" onClick={play} title="Seguir en RSVP desde esta página (R)" aria-label="Leer en RSVP desde esta página"><Icon name="bolt" /> <span className="hide-sm">Leer en RSVP</span></button>
          <button className="ghost" onClick={() => turnRef.current?.(1)} aria-label="Página siguiente"><Icon name="forward" /></button>
        </footer>
        {sel && (
          <SelectionMenu
            sel={sel}
            tokens={tokens}
            onMark={saveMark}
            onDelete={removeMark}
            onSearch={(text) => { setSel(null); setSearchSeed(text); setDrawer('search'); }}
            onReadHere={() => { clock.seek(sel.start); setSel(null); play(); }}
            onClose={() => { window.getSelection()?.removeAllRanges(); setSel(null); }}
          />
        )}
      </section>
    );
  }

  const [before, focal, after] = splitOrp(token);
  const side = Math.max(Array.from(before).length, Array.from(after).length) + 0.5;
  const block = doc.blocks[token.blockIndex];
  const blockTokens = tokens.map((t, i) => [t, i] as const).filter(([t]) => t.blockIndex === token.blockIndex);
  const skipTo = mainStart(sections);
  const resuming = !started && startIndex > 0;
  const fresh = !started && startIndex === 0;
  const at = blockTokens.findIndex(([, i]) => i === index);

  return (
    // El mismo libro conserva su fondo de página también en RSVP.
    <section className={`reader${theme.background ? ' themed' : ''}`} style={pageStyle}>
      {header}
      <div className="reader-body">
      <div
        ref={stageRef}
        className={`stage${showGuides ? ' guides' : ''}`}
        onClick={() => !stop && !resuming && toggle()}
        role="button"
        tabIndex={-1}
        aria-label={playing ? 'Pausar' : 'Reproducir'}
      >
        {fresh ? (
          <div className="stage-intro" onClick={(e) => e.stopPropagation()}>
            <p>{doc.wordCount.toLocaleString('es-MX')} palabras · {fmtMin(remainingMs)} a {wpm} palabras por minuto</p>
            <div className="row center">
              <button className="primary" onClick={play}>Empezar</button>
              {skipTo && <button onClick={() => { clock.seek(skipTo.start); play(); }}>Saltar preliminares: «{skipTo.title}»</button>}
              {sections.length > 0 && <button onClick={() => setDrawer('index')}>Elegir capítulo</button>}
            </div>
            <p className="muted">Espacio o toca para empezar</p>
          </div>
        ) : resuming ? (
          <div className="rcard" onClick={(e) => e.stopPropagation()}>
            <h2>Retomas donde te quedaste</h2>
            <p>{chapter ? <>«{chapter.title}» · </> : null}{pct(index, tokens.length)} del libro · quedan {fmtMin(remainingMs)}</p>
            {block && (
              <p className="quote">
                …{blockTokens.slice(Math.max(0, at - 12), Math.max(0, at - 12) + 30).map(([t, i]) => (
                  <span key={i}>{i === index ? <mark>{t.text}</mark> : t.text} </span>
                ))}…
              </p>
            )}
            <div className="row center">
              <button className="primary" onClick={play}>Seguir leyendo</button>
              <button onClick={() => toPage()}>Ver la página</button>
              {sections.length > 0 && <button onClick={() => setDrawer('index')}>Elegir capítulo</button>}
              <button className="ghost" onClick={() => goTo(0)}>Desde el principio</button>
            </div>
          </div>
        ) : (
          <div className={`word${token.isHeading ? ' heading' : ''}`} style={{ '--side': side } as React.CSSProperties} aria-live="off">
            <span className="before">{before}</span>
            <span className="focal">{focal}</span>
            <span className="after">{after}</span>
          </div>
        )}

        {stop?.kind === 'chapter' && (
          <div className="context rcard" onClick={(e) => e.stopPropagation()} aria-live="polite">
            <h2>Terminaste «{stop.done.title}»</h2>
            <p>Antes de seguir, tómate un momento: ¿cuál es la idea que te llevas? Dila en voz alta o anótala en una línea.</p>
            <div className="row">
              <button className="primary" onClick={play}>
                Seguir{stop.next ? <>: «{stop.next.title}» · {fmtMin(spanMs(tokens, stop.next.start, stop.next.end, wpm))}</> : null}
              </button>
              <button onClick={() => toPage(stop.done.start)}>Repasar en página</button>
              <button className="ghost" onClick={close}>Terminar por hoy</button>
            </div>
          </div>
        )}
        {stop?.kind === 'session' && (
          <div className="context rcard" onClick={(e) => e.stopPropagation()} aria-live="polite">
            <h2>Llevas {fmtMin(stop.ms)} de lectura</h2>
            <p>{stop.words.toLocaleString('es-MX')} palabras{chapter ? <> · vas en «{chapter.title}»</> : null}. Tu lugar queda guardado.</p>
            <div className="row">
              <button className="primary" onClick={play}>Seguir {sessionMinutes} min más</button>
              <button onClick={() => toPage()}>Ver la página</button>
              <button className="ghost" onClick={close}>Terminar por hoy</button>
            </div>
          </div>
        )}
        {!stop && !playing && started && block && (
          <div className="context" onClick={(e) => e.stopPropagation()} ref={(el) => {
            // En un párrafo largo, la palabra marcada puede quedar fuera de la vista: se centra.
            const m = el?.querySelector('mark');
            if (el && m) el.scrollTop = Math.max(0, m.offsetTop - el.clientHeight / 2);
          }}>
            <p>
              {blockTokens.map(([t, i]) => (
                <span key={i} className="w" onClick={() => clock.seek(i)}>{i === index ? <mark>{t.text}</mark> : t.text} </span>
              ))}
            </p>
            <div className="row">
              <button onClick={() => step(-1)}>Oración anterior</button>
              <button className="primary" onClick={play}>Seguir</button>
              <button onClick={() => step(1)}>Oración siguiente</button>
              <button onClick={() => toPage()}>Ver página</button>
            </div>
          </div>
        )}
      </div>
      {drawerEl}
      </div>

      <footer className="controls">
        <div className="row">
          <button onClick={() => step(-1)} aria-label="Oración anterior" title="Oración anterior (←)"><Icon name="prev" /></button>
          <button className="primary play" onClick={toggle} aria-label={playing ? 'Pausar' : 'Reproducir'} title="Espacio">
            <Icon name={playing ? 'pause' : 'play'} size={22} />
          </button>
          <button onClick={() => step(1)} aria-label="Oración siguiente" title="Oración siguiente (→)"><Icon name="next" /></button>
          <label className="wpm">
            <span>{wpm} por min</span>
            <input type="range" min={WPM_MIN} max={WPM_MAX} step={25} value={wpm} onChange={(e) => setWpm(Number(e.target.value))} aria-label="Velocidad en palabras por minuto" />
          </label>
          <select
            className="session"
            value={sessionMinutes}
            onChange={(e) => { session.current = { ms: clock.playedMs.current, word: index }; onSettings({ sessionMinutes: Number(e.target.value) }); }}
            aria-label="Duración de la sesión"
            title="Se detiene al terminar la oración"
          >
            {SESSION_OPTIONS.map((m) => <option key={m} value={m}>{m ? `Sesión: ${m} min` : 'Sesión: libre'}</option>)}
          </select>
          <button onClick={fullscreen} aria-label="Pantalla completa" title="Pantalla completa (F)"><Icon name="expand" /></button>
        </div>
        <label className="progress">
          <input
            type="range"
            min={0}
            max={Math.max(0, tokens.length - 1)}
            value={index}
            // La barra cae siempre al inicio de un párrafo: un lugar desde donde se puede leer con sentido.
            onChange={(e) => { setStop(null); setStarted(true); clock.seek(blockStart(tokens, Number(e.target.value))); }}
            aria-label="Posición en el documento"
          />
          <span className="muted">{pct(index, tokens.length)} · quedan {fmtMin(remainingMs)}{chapter ? ` · ${chapter.title}` : ''}</span>
        </label>
      </footer>
    </section>
  );
}
