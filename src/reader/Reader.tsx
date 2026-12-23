import { useEffect, useMemo, useRef } from 'react';
import type { ParsedDocument } from '../parsers';
import { WPM_MAX, WPM_MIN } from '../settings/defaults';
import { sentenceStart, tokenMs, type Token } from './tokenizer';
import { useClock } from './useClock';

interface Props {
  doc: ParsedDocument;
  tokens: Token[];
  startIndex: number;
  wpm: number;
  showGuides: boolean;
  onWpm(wpm: number): void;
  onProgress(index: number): void;
  onClose(): void;
}

const fmtMin = (ms: number) => {
  const min = Math.round(ms / 60000);
  return min < 1 ? 'menos de 1 min' : `${min} min`;
};

/** Divide el token en antes / letra focal / después (por puntos de código, no por unidades UTF-16). */
function splitOrp(t: Token) {
  const chars = Array.from(t.text);
  return [chars.slice(0, t.orpIndex).join(''), chars[t.orpIndex] ?? '', chars.slice(t.orpIndex + 1).join('')] as const;
}

export function Reader({ doc, tokens, startIndex, wpm, showGuides, onWpm, onProgress, onClose }: Props) {
  const clock = useClock(tokens, wpm, startIndex);
  const { index, playing, finished } = clock;
  const token = tokens[index];
  const stageRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef(onProgress);
  progressRef.current = onProgress;
  const indexRef = useRef(index);
  indexRef.current = index;

  // Posición persistente: al pausar, cada 5 s leyendo, al ocultar y al salir (RF-17).
  useEffect(() => { if (!playing) progressRef.current(indexRef.current); }, [playing]);
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => progressRef.current(indexRef.current), 5000);
    return () => clearInterval(id);
  }, [playing]);
  useEffect(() => {
    const save = () => progressRef.current(indexRef.current);
    window.addEventListener('pagehide', save);
    return () => window.removeEventListener('pagehide', save);
  }, []);

  const remainingMs = useMemo(() => {
    let ms = 0;
    for (let i = index; i < tokens.length; i++) ms += tokenMs(tokens[i], wpm);
    return ms;
  }, [index, tokens, wpm]);

  const close = () => { onProgress(index); onClose(); };
  const toggle = () => (playing ? clock.pause() : clock.play());
  const step = (dir: -1 | 1) => clock.seek(sentenceStart(tokens, index, dir));
  const setWpm = (v: number) => onWpm(Math.max(WPM_MIN, Math.min(WPM_MAX, v)));
  const fullscreen = () =>
    document.fullscreenElement ? document.exitFullscreen() : stageRef.current?.parentElement?.requestFullscreen();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Con foco en un control, el control manda (S-31): no duplicar la acción.
      const onControl = e.target instanceof Element && e.target.closest('input, select, textarea, button, .panel');
      if (onControl && e.key !== 'Escape') return;
      const keys: Record<string, () => void> = {
        ' ': toggle,
        ArrowLeft: () => step(-1),
        ArrowRight: () => step(1),
        ArrowUp: () => setWpm(wpm + 25),
        '+': () => setWpm(wpm + 25),
        ArrowDown: () => setWpm(wpm - 25),
        '-': () => setWpm(wpm - 25),
        f: fullscreen,
        Escape: () => (playing ? clock.pause() : close()),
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
          <button className="primary" onClick={() => { clock.seek(0); clock.play(); }}>Releer</button>
          <button onClick={close}>Volver al explorador</button>
        </div>
      </section>
    );
  }

  const [before, focal, after] = splitOrp(token);
  const side = Math.max(Array.from(before).length, Array.from(after).length) + 0.5;
  const block = doc.blocks[token.blockIndex];
  const blockTokens = tokens.map((t, i) => [t, i] as const).filter(([t]) => t.blockIndex === token.blockIndex);

  return (
    <section className="reader">
      <header className="reader-bar">
        <button onClick={close} aria-label="Volver al explorador">← Explorador</button>
        <h1 className="reader-title" title={doc.title}>{doc.title}</h1>
        <span className="muted">{doc.wordCount.toLocaleString('es-MX')} palabras</span>
      </header>

      <div
        ref={stageRef}
        className={`stage${showGuides ? ' guides' : ''}`}
        onClick={toggle}
        role="button"
        tabIndex={-1}
        aria-label={playing ? 'Pausar' : 'Reproducir'}
      >
        {playing || index > 0 || startIndex > 0 ? (
          <div className={`word${token.isHeading ? ' heading' : ''}`} style={{ '--side': side } as React.CSSProperties} aria-live="off">
            <span className="before">{before}</span>
            <span className="focal">{focal}</span>
            <span className="after">{after}</span>
          </div>
        ) : (
          <div className="stage-intro">
            <p>{doc.wordCount.toLocaleString('es-MX')} palabras · {fmtMin(remainingMs)} a {wpm} ppm</p>
            <p className="muted">Espacio o toca para empezar</p>
          </div>
        )}
        {!playing && (index > 0 || startIndex > 0) && block && (
          <div className="context" onClick={(e) => e.stopPropagation()}>
            <p>
              {blockTokens.map(([t, i]) => (
                <span key={i}>{i === index ? <mark>{t.text}</mark> : t.text} </span>
              ))}
            </p>
            <div className="row">
              <button onClick={() => step(-1)}>Oración anterior</button>
              <button className="primary" onClick={clock.play}>Seguir</button>
              <button onClick={() => step(1)}>Oración siguiente</button>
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
          <button onClick={fullscreen} aria-label="Pantalla completa" title="Pantalla completa (F)">⛶</button>
        </div>
        <label className="progress">
          <input
            type="range"
            min={0}
            max={Math.max(0, tokens.length - 1)}
            value={index}
            onChange={(e) => clock.seek(Number(e.target.value))}
            aria-label="Posición en el documento"
          />
          <span className="muted">{Math.round(((index + 1) / tokens.length) * 100)}% · quedan {fmtMin(remainingMs)}</span>
        </label>
      </footer>
    </section>
  );
}
