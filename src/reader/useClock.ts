import { useCallback, useEffect, useRef, useState } from 'react';
import { tokenMs, type Token } from './tokenizer';

/**
 * Paso puro del reloj: consume el tiempo acumulado token por token (sin deriva: el sobrante se conserva).
 * `shouldStop(i)` se consulta al llegar a cada token nuevo; si dice que sí, el reloj se detiene ahí
 * (fin de capítulo, fin de sesión) antes de mostrarlo.
 */
export function advance(tokens: Token[], index: number, acc: number, wpm: number, shouldStop?: (i: number) => boolean) {
  while (acc >= tokenMs(tokens[index], wpm)) {
    acc -= tokenMs(tokens[index], wpm);
    if (index >= tokens.length - 1) return { index, acc, done: true, stopped: false };
    index++;
    if (shouldStop?.(index)) return { index, acc: 0, done: false, stopped: true };
  }
  return { index, acc, done: false, stopped: false };
}

/**
 * Reloj RSVP: requestAnimationFrame + acumulador (sin deriva, RNF-02). Cambiar la velocidad en vivo solo
 * cambia el divisor; el acumulador sigue (RF-13). Pestaña oculta → pausa sola (S-28).
 */
export function useClock(tokens: Token[], wpm: number, startIndex: number, shouldStop?: (i: number) => boolean) {
  const [index, setIndex] = useState(startIndex);
  const [playing, setPlaying] = useState(false);
  const [finished, setFinished] = useState(false);
  const indexRef = useRef(startIndex);
  const wpmRef = useRef(wpm);
  const playedMs = useRef(0);
  const stopRef = useRef(shouldStop);
  wpmRef.current = wpm;
  stopRef.current = shouldStop;

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const frame = (now: number) => {
      const dt = Math.min(now - last, 1000); // tras una suspensión larga no dispara una ráfaga de palabras
      last = now;
      acc += dt;
      playedMs.current += dt;
      const step = advance(tokens, indexRef.current, acc, wpmRef.current, stopRef.current);
      acc = step.acc;
      if (step.stopped) {
        setIndex((indexRef.current = step.index));
        setPlaying(false);
        return;
      }
      if (step.done) {
        setPlaying(false);
        setFinished(true);
        return;
      }
      if (step.index !== indexRef.current) setIndex((indexRef.current = step.index));
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [playing, tokens]);

  useEffect(() => {
    const onHide = () => { if (document.hidden) setPlaying(false); };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, []);

  const seek = useCallback((i: number) => {
    const next = Math.max(0, Math.min(tokens.length - 1, i));
    setIndex((indexRef.current = next));
    setFinished(false);
  }, [tokens.length]);

  const play = useCallback(() => {
    if (finished) seek(0);
    setPlaying(true);
  }, [finished, seek]);

  return { index, playing, finished, play, pause: () => setPlaying(false), seek, playedMs };
}
