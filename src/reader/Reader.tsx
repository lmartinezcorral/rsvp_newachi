import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { ParsedDocument } from '../parsers';
import { SESSION_OPTIONS, WPM_MAX, WPM_MIN, type Settings } from '../settings/defaults';
import { buildSections, chapterAt, mainStart, sectionAt, spanMs, type Section } from './sections';
import { blockStart, sentenceStart, tokenMs, type Token } from './tokenizer';
import { useClock } from './useClock';

interface Props {
  doc: ParsedDocument;
  tokens: Token[];
  startIndex: number;
  wpm: number;
  showGuides: boolean;
  pauseAtChapter: boolean;
  sessionMinutes: number;
  onSettings(patch: Partial<Settings>): void;
  onWpm(wpm: number): void;
  onProgress(index: number, section?: string): void;
  onClose(): void;
}

type View = 'rsvp' | 'index' | 'page';
type Stop = { kind: 'chapter'; done: Section; next?: Section } | { kind: 'session'; ms: number; words: number };

const fmtMin = (ms: number) => {
  const min = Math.round(ms / 60000);
  return min < 1 ? 'menos de 1 min' : `${min} min`;
};
const pct = (i: number, n: number) => `${Math.round(((i + 1) / n) * 100)}%`;
/** Página completa: el capítulo entero si cabe; si no, un tramo alrededor de la posición. */
const PAGE_MAX = 6000;

/** Divide el token en antes / letra focal / después (por puntos de código, no por unidades UTF-16). */
function splitOrp(t: Token) {
  const chars = Array.from(t.text);
  return [chars.slice(0, t.orpIndex).join(''), chars[t.orpIndex] ?? '', chars.slice(t.orpIndex + 1).join('')] as const;
}

export function Reader(p: Props) {
  const { doc, tokens, startIndex, wpm, showGuides, pauseAtChapter, sessionMinutes, onSettings, onWpm, onProgress, onClose } = p;
  const sections = useMemo(() => buildSections(doc, tokens), [doc, tokens]);
  const chapterStarts = useMemo(() => new Set(sections.filter((s) => s.chapter).map((s) => s.start)), [sections]);

  // Paradas: fin de capítulo (si está activo) y fin de sesión (al cerrar la oración en curso).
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
  const [view, setView] = useState<View>('rsvp');
  const [stop, setStop] = useState<Stop | null>(null);
  const [started, setStarted] = useState(false);
  const [page, setPage] = useState<[number, number] | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef(onProgress);
  progressRef.current = onProgress;
  const indexRef = useRef(index);
  indexRef.current = index;
  const chapter = chapterAt(sections, index);
  const here = sectionAt(sections, index);
  const save = () => progressRef.current(indexRef.current, chapterAt(sections, indexRef.current)?.title);

  // Posición persistente: al pausar, cada 5 s leyendo, al ocultar y al salir (RF-17).
  useEffect(() => {
    if (playing) return;
    save();
    if (stopReason.current) { setStop(stopReason.current); stopReason.current = null; }
  }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(save, 5000);
    return () => clearInterval(id);
  }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    window.addEventListener('pagehide', save);
    return () => window.removeEventListener('pagehide', save);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // Al abrir la página completa, llevarla a la palabra marcada.
  useEffect(() => {
    if (view === 'page') document.querySelector('.page .w.here')?.scrollIntoView({ block: 'center' });
  }, [view, page]);

  const remainingMs = useMemo(() => {
    let ms = 0;
    for (let i = index; i < tokens.length; i++) ms += tokenMs(tokens[i], wpm);
    return ms;
  }, [index, tokens, wpm]);

  const play = () => {
    setStop(null);
    setView('rsvp');
    setStarted(true);
    if (!started || stop?.kind === 'session') session.current = { ms: clock.playedMs.current, word: indexRef.current };
    clock.play();
  };
  const close = () => { save(); onClose(); };
  const toggle = () => (playing ? clock.pause() : play());
  const goTo = (i: number, then: View = 'rsvp') => {
    clock.pause();
    clock.seek(i);
    setStop(null);
    setStarted(true);
    setView(then);
  };
  const step = (dir: -1 | 1) => { setStop(null); clock.seek(sentenceStart(tokens, index, dir)); };
  const setWpm = (v: number) => onWpm(Math.max(WPM_MIN, Math.min(WPM_MAX, v)));
  const fullscreen = () =>
    document.fullscreenElement ? document.exitFullscreen() : stageRef.current?.closest('.reader')?.requestFullscreen();

  const openPage = (around = index) => {
    clock.pause();
    const ch = chapterAt(sections, around);
    if (ch && ch.end - ch.start <= PAGE_MAX) setPage([ch.start, ch.end]);
    else {
      const a = blockStart(tokens, Math.max(0, around - PAGE_MAX / 3));
      setPage([a, Math.min(tokens.length, a + PAGE_MAX)]);
    }
    setView('page');
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Con foco en un control, el control manda (S-31): no duplicar la acción.
      const onControl = e.target instanceof Element && e.target.closest('input, select, textarea, button, .panel');
      if (onControl && e.key !== 'Escape') return;
      if (view !== 'rsvp' && e.key !== 'Escape') return;
      const keys: Record<string, () => void> = {
        ' ': toggle,
        ArrowLeft: () => step(-1),
        ArrowRight: () => step(1),
        ArrowUp: () => setWpm(wpm + 25),
        '+': () => setWpm(wpm + 25),
        ArrowDown: () => setWpm(wpm - 25),
        '-': () => setWpm(wpm - 25),
        f: fullscreen,
        i: () => { clock.pause(); setView('index'); },
        p: () => openPage(),
        Escape: () => (view !== 'rsvp' ? setView('rsvp') : playing ? clock.pause() : close()),
      };
      const action = keys[e.key];
      if (action) { e.preventDefault(); action(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (finished) {
    const minutes = clock.playedMs.current / 60000;
    return (
      <section className="reader-end" aria-live="polite">
        <h2>Terminaste «{doc.title}»</h2>
        <p>
          {doc.wordCount.toLocaleString('es-MX')} palabras · {fmtMin(clock.playedMs.current)} de lectura
          {minutes > 0.05 && <> · {Math.round(doc.wordCount / minutes).toLocaleString('es-MX')} ppm promedio</>}
        </p>
        <div className="row">
          <button className="primary" onClick={() => { clock.seek(0); play(); }}>Releer</button>
          <button onClick={close}>Volver al explorador</button>
        </div>
      </section>
    );
  }

  const header = (
    <header className="reader-bar">
      <button onClick={close} aria-label="Volver al explorador">← Explorador</button>
      <div className="reader-where">
        <h1 className="reader-title" title={doc.title}>{doc.title}</h1>
        {chapter && <span className="muted" title={here?.title}>{here && here !== chapter ? `${chapter.title} · ${here.title}` : chapter.title}</span>}
      </div>
      <div className="row tight">
        {sections.length > 0 && (
          <button className={view === 'index' ? 'primary' : ''} onClick={() => (view === 'index' ? setView('rsvp') : (clock.pause(), setView('index')))} title="Índice (I)">
            Índice
          </button>
        )}
        <button className={view === 'page' ? 'primary' : ''} onClick={() => (view === 'page' ? setView('rsvp') : openPage())} title="Página completa (P)">
          Página
        </button>
      </div>
    </header>
  );

  if (view === 'index') {
    return (
      <section className="reader">
        {header}
        <nav className="toc" aria-label="Índice del documento">
          <ol>
            {sections.map((s, i) => {
              const current = s === here;
              return (
                <li key={i} className={`lvl${Math.min(s.level, 3)}${s.front ? ' front' : ''}${current ? ' current' : ''}`}>
                  <button className="ghost" onClick={() => goTo(s.start)} aria-current={current ? 'true' : undefined}>
                    <span>{s.title}</span>
                    <span className="muted">
                      {s.front ? 'preliminares · ' : ''}{fmtMin(spanMs(tokens, s.start, s.end, wpm))}
                      {index >= s.start && index < s.end ? ' · aquí vas' : index >= s.end ? ' · leído' : ''}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>
      </section>
    );
  }

  if (view === 'page' && page) {
    const [a, b] = page;
    const byBlock: [number, [Token, number][]][] = [];
    for (let i = a; i < b; i++) {
      const t = tokens[i];
      const last = byBlock[byBlock.length - 1];
      if (last && last[0] === t.blockIndex) last[1].push([t, i]);
      else byBlock.push([t.blockIndex, [[t, i]]]);
    }
    const ch = chapterAt(sections, a);
    const chIdx = ch ? sections.indexOf(ch) : -1;
    const prevCh = sections.slice(0, Math.max(0, chIdx)).reverse().find((s) => s.chapter);
    const prevPage = a > 0 ? (prevCh && ch && a === ch.start ? prevCh.start : Math.max(0, a - PAGE_MAX)) : null;
    const nextPage = b < tokens.length ? b : null;
    return (
      <section className="reader">
        {header}
        <article className="page" aria-label="Página completa">
          <p className="muted page-hint">Toca cualquier palabra para empezar a leer desde ahí.</p>
          {byBlock.map(([bi, list]) => {
            const block = doc.blocks[bi];
            const words = list.map(([t, i]) => (
              <Fragment key={i}>
                <span className={`w${i === index ? ' here' : ''}`} onClick={() => goTo(i)} role="button" tabIndex={-1}>{t.text}</span>{' '}
              </Fragment>
            ));
            return block.kind === 'heading' ? <h2 key={bi} className={`page-h lvl${Math.min(block.level ?? 1, 3)}`}>{words}</h2>
              : block.kind === 'code' ? <pre key={bi}>{words}</pre>
              : <p key={bi} className={block.kind}>{words}</p>;
          })}
        </article>
        <footer className="controls">
          <div className="row">
            <button disabled={prevPage === null} onClick={() => prevPage !== null && openPage(prevPage)}>← Anterior</button>
            <button className="primary" onClick={play}>Leer desde lo marcado</button>
            <button disabled={nextPage === null} onClick={() => nextPage !== null && openPage(nextPage)}>Siguiente →</button>
          </div>
        </footer>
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
    <section className="reader">
      {header}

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
            <p>{doc.wordCount.toLocaleString('es-MX')} palabras · {fmtMin(remainingMs)} a {wpm} ppm</p>
            <div className="row center">
              <button className="primary" onClick={play}>Empezar</button>
              {skipTo && <button onClick={() => { clock.seek(skipTo.start); play(); }}>Saltar preliminares: «{skipTo.title}»</button>}
              {sections.length > 0 && <button onClick={() => setView('index')}>Elegir capítulo</button>}
            </div>
            <p className="muted">Espacio o toca para empezar</p>
          </div>
        ) : resuming ? (
          <div className="rcard" onClick={(e) => e.stopPropagation()}>
            <h2>Retomas donde te quedaste</h2>
            <p>{chapter ? <>«{chapter.title}» · </> : null}{pct(index, tokens.length)} del documento · quedan {fmtMin(remainingMs)}</p>
            {block && (
              <p className="quote">
                …{blockTokens.slice(Math.max(0, at - 12), Math.max(0, at - 12) + 30).map(([t, i]) => (
                  <span key={i}>{i === index ? <mark>{t.text}</mark> : t.text} </span>
                ))}…
              </p>
            )}
            <div className="row center">
              <button className="primary" onClick={play}>Seguir leyendo</button>
              <button onClick={() => openPage()}>Ver la página</button>
              {sections.length > 0 && <button onClick={() => setView('index')}>Elegir capítulo</button>}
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
              <button onClick={() => openPage(stop.done.start)}>Repasar en página</button>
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
              <button onClick={() => openPage()}>Ver la página</button>
              <button className="ghost" onClick={close}>Terminar por hoy</button>
            </div>
          </div>
        )}
        {!stop && !playing && started && block && (
          <div className="context" onClick={(e) => e.stopPropagation()}>
            <p>
              {blockTokens.map(([t, i]) => (
                <span key={i} className="w" onClick={() => clock.seek(i)}>{i === index ? <mark>{t.text}</mark> : t.text} </span>
              ))}
            </p>
            <div className="row">
              <button onClick={() => step(-1)}>Oración anterior</button>
              <button className="primary" onClick={play}>Seguir</button>
              <button onClick={() => step(1)}>Oración siguiente</button>
              <button onClick={() => openPage()}>Ver página</button>
            </div>
          </div>
        )}
      </div>

      <footer className="controls">
        <div className="row">
          <button onClick={() => step(-1)} aria-label="Oración anterior" title="Oración anterior (←)">⏮</button>
          <button className="primary play" onClick={toggle} aria-label={playing ? 'Pausar' : 'Reproducir'} title="Espacio">
            {playing ? '❚❚' : '▶'}
          </button>
          <button onClick={() => step(1)} aria-label="Oración siguiente" title="Oración siguiente (→)">⏭</button>
          <label className="wpm">
            <span>{wpm} ppm</span>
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
          <button onClick={fullscreen} aria-label="Pantalla completa" title="Pantalla completa (F)">⛶</button>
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
