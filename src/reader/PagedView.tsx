// Lectura en páginas (tipo Kindle): el capítulo fluye en columnas CSS y se avanza de página en página.
// La posición sigue siendo un token: la primera palabra visible de la página.
import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Mark } from '../library/db';
import type { ParsedDocument } from '../parsers';
import type { PageMargin } from '../settings/defaults';
import { chapterAt, type Section } from './sections';
import { blockStart, type Token } from './tokenizer';

const CHUNK_MAX = 6000; // tokens por tramo: el capítulo entero si cabe
const PAD: Record<PageMargin, number> = { estrecho: 16, normal: 40, ancho: 88 };

export interface Selection { start: number; end: number; rect: DOMRect; mark?: Mark }

interface Props {
  doc: ParsedDocument;
  tokens: Token[];
  sections: Section[];
  index: number;
  marks: Mark[];
  flash: number | null;
  margin: PageMargin;
  /** Cambia con letra, tamaño o interlineado: obliga a volver a paginar. */
  typeKey: string;
  turnRef: React.MutableRefObject<((dir: -1 | 1) => void) | null>;
  onPosition(i: number): void;
  onSelect(s: Selection | null): void;
  onToggleChrome(): void;
}

function chunkFor(tokens: Token[], sections: Section[], i: number): [number, number] {
  const ch = chapterAt(sections, i);
  if (ch && ch.end - ch.start <= CHUNK_MAX) return [ch.start, ch.end];
  const base = ch ? ch.start : 0;
  // Tramos fijos desde el inicio del capítulo, cortados en inicio de párrafo.
  const a = blockStart(tokens, base + Math.floor((i - base) / CHUNK_MAX) * CHUNK_MAX);
  return [a, Math.min(ch?.end ?? tokens.length, a + CHUNK_MAX)];
}

const Flow = memo(function Flow({ doc, tokens, a, b, markOf }: { doc: ParsedDocument; tokens: Token[]; a: number; b: number; markOf: (Mark | undefined)[] }) {
  const byBlock: [number, number[]][] = [];
  for (let i = a; i < b; i++) {
    const last = byBlock[byBlock.length - 1];
    if (last && last[0] === tokens[i].blockIndex) last[1].push(i);
    else byBlock.push([tokens[i].blockIndex, [i]]);
  }
  return (
    <>
      {byBlock.map(([bi, list]) => {
        const block = doc.blocks[bi];
        const words = list.map((i, k) => {
          const m = markOf[i - a];
          // Dentro de un subrayado el espacio también se pinta, para que se vea continuo.
          const joined = !!m && k < list.length - 1 && markOf[i + 1 - a] === m;
          return (
            <Fragment key={i}>
              <span data-i={i} className={m ? `hl hl-${m.color}${m.note ? ' has-note' : ''}` : undefined}>{tokens[i].text}{joined ? ' ' : ''}</span>{joined ? '' : ' '}
            </Fragment>
          );
        });
        return block.kind === 'heading' ? <h2 key={bi} className={`page-h lvl${Math.min(block.level ?? 1, 3)}`}>{words}</h2>
          : block.kind === 'code' ? <pre key={bi}>{words}</pre>
          : block.kind === 'quote' ? <blockquote key={bi}>{words}</blockquote>
          : <p key={bi} className={block.kind}>{words}</p>;
      })}
    </>
  );
});

export function PagedView(p: Props) {
  const { tokens, sections, index, marks, margin } = p;
  // La posición que esta vista reportó. Si `index` llega distinto, es un salto de afuera (índice,
  // búsqueda, nota, barra) y hay que ir a la página que lo contiene; si es igual, no hacer nada.
  const reported = useRef(index);
  const onPositionRef = useRef(p.onPosition);
  onPositionRef.current = p.onPosition;
  const report = useCallback((i: number) => { reported.current = i; onPositionRef.current(i); }, []);
  const viewport = useRef<HTMLDivElement>(null);
  const flow = useRef<HTMLDivElement>(null);
  const [chunk, setChunk] = useState<[number, number]>(() => chunkFor(tokens, sections, index));
  const [page, setPage] = useState(0);
  const [pages, setPages] = useState(1);
  const [step, setStep] = useState(0);
  const [cols, setCols] = useState(1);
  const anchor = useRef(index); // token que debe quedar visible tras medir (abrir, girar, cambiar tamaño)
  const goLast = useRef(false);
  const [a, b] = chunk;

  const measureRef = useRef<() => void>(() => {});
  // Salto de afuera: otro tramo si cae fuera; si no, la página que lo contiene.
  useEffect(() => {
    if (index === reported.current) return;
    reported.current = index;
    anchor.current = index;
    if (index < a || index >= b) setChunk(chunkFor(tokens, sections, index));
    else measureRef.current();
  }, [index, a, b, tokens, sections]);

  const markOf = useMemo(() => {
    const out: (Mark | undefined)[] = new Array(b - a);
    for (const m of marks) {
      for (let i = a; i < b; i++) if (tokens[i].word >= m.start && tokens[i].word <= m.end) out[i - a] = m;
    }
    return out;
  }, [marks, a, b, tokens]);

  const spans = () => Array.from(flow.current?.querySelectorAll<HTMLElement>('[data-i]') ?? []);
  const firstOnPage = useCallback((pg: number, st: number) => {
    const list = spans();
    let lo = 0, hi = list.length - 1, found = b; // sin palabras en esa página: el fin del tramo
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].offsetLeft >= pg * st - 2) { found = Number(list[mid].dataset.i); hi = mid - 1; } else lo = mid + 1;
    }
    return found;
  }, [b]);

  // Medir: ancho de página, columnas y en qué página cae el ancla.
  const measure = useCallback(() => {
    const vp = viewport.current, fl = flow.current;
    if (!vp || !fl) return;
    const width = vp.clientWidth;
    const pad = Math.min(PAD[margin], width * 0.08);
    // Renglones de ~70 caracteres como en un libro: columna de 34em como máximo. Con espacio para
    // dos columnas cómodas se abre como libro; si no, una columna centrada.
    const em = parseFloat(getComputedStyle(fl).fontSize) || 19;
    const maxCol = em * 34, minCol = em * 20;
    const avail = width - pad * 2;
    const two = avail >= minCol * 2 + Math.max(pad * 2, em * 3);
    const col = two ? Math.min(maxCol, (avail - Math.max(pad * 2, em * 3)) / 2) : Math.min(maxCol, avail);
    // El hueco entre columnas es el mismo entre páginas: lo bastante ancho para que la página vecina no asome.
    const gap = two ? Math.max(pad * 2, em * 3, (width - col * 2) / 3) : Math.max(pad * 2, (width - col) / 2);
    const pageW = two ? col * 2 + gap : col;
    fl.style.width = `${pageW}px`;
    fl.style.marginLeft = `${(width - pageW) / 2}px`;
    fl.style.columnGap = `${gap}px`;
    fl.style.columnWidth = `${col}px`;
    const st = pageW + gap;
    const count = Math.max(1, Math.round((fl.scrollWidth + gap) / st));
    let pg = 0;
    if (goLast.current) { pg = count - 1; goLast.current = false; }
    else {
      const el = fl.querySelector<HTMLElement>(`[data-i="${Math.max(a, Math.min(b - 1, anchor.current))}"]`);
      if (el) pg = Math.min(count - 1, Math.floor(el.offsetLeft / st));
    }
    setCols(two ? 2 : 1);
    setStep(st);
    setPages(count);
    setPage(pg);
    const first = firstOnPage(pg, st);
    // El ancla se queda (no se mueve a la primera palabra): así, al cambiar letra o ventana varias
    // veces seguidas, la lectura no «retrocede» una página cada vez.
    if (first !== reported.current && !(anchor.current >= first && anchor.current < firstOnPage(pg + 1, st))) report(first);
  }, [margin, a, b, firstOnPage, report]);
  measureRef.current = measure;

  useLayoutEffect(() => { measure(); }, [chunk, measure, p.typeKey]);
  useEffect(() => {
    const vp = viewport.current;
    if (!vp) return;
    const ro = new ResizeObserver(() => measureRef.current());
    ro.observe(vp);
    document.fonts?.ready.then(() => measureRef.current());
    return () => ro.disconnect();
  }, []);

  const turn = useCallback((dir: -1 | 1) => {
    window.getSelection()?.removeAllRanges();
    p.onSelect(null);
    const next = page + dir;
    if (next >= 0 && next < pages) {
      setPage(next);
      const first = firstOnPage(next, step);
      anchor.current = first;
      report(first);
    } else if (dir > 0 && b < tokens.length) {
      anchor.current = b;
      setChunk(chunkFor(tokens, sections, b));
    } else if (dir < 0 && a > 0) {
      goLast.current = true;
      setChunk(chunkFor(tokens, sections, a - 1));
    }
  }, [page, pages, step, a, b, tokens, sections, firstOnPage, report, p]);
  p.turnRef.current = turn;

  // Toques: borde izquierdo atrás, derecho adelante, centro muestra u oculta controles. Deslizar también gira.
  const down = useRef<{ x: number; y: number; t: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => { down.current = { x: e.clientX, y: e.clientY, t: Date.now() }; };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = down.current;
    down.current = null;
    if (!d) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && flow.current?.contains(sel.anchorNode)) {
      const span = (n: Node | null) => (n instanceof Element ? n : n?.parentElement)?.closest<HTMLElement>('[data-i]');
      const s1 = span(sel.anchorNode), s2 = span(sel.focusNode);
      if (s1 && s2) {
        const [x, y] = [Number(s1.dataset.i), Number(s2.dataset.i)].sort((m, n) => m - n);
        p.onSelect({ start: x, end: y, rect: sel.getRangeAt(0).getBoundingClientRect() });
      }
      return;
    }
    const dx = e.clientX - d.x;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(e.clientY - d.y) && Date.now() - d.t < 800) return turn(dx < 0 ? 1 : -1);
    const hit = (e.target as Element).closest<HTMLElement>('[data-i].hl');
    if (hit) {
      const i = Number(hit.dataset.i);
      const mark = markOf[i - a];
      if (mark) return p.onSelect({ start: i, end: i, rect: hit.getBoundingClientRect(), mark });
    }
    const box = viewport.current!.getBoundingClientRect();
    const rel = (e.clientX - box.left) / box.width;
    if (rel < 0.25) turn(-1);
    else if (rel > 0.6) turn(1);
    else p.onToggleChrome();
  };

  // Destello sobre el resultado de una búsqueda o el destino de una nota.
  useEffect(() => {
    if (p.flash === null) return;
    const el = flow.current?.querySelector(`[data-i="${p.flash}"]`);
    el?.classList.add('flash');
    const id = setTimeout(() => el?.classList.remove('flash'), 2400);
    return () => clearTimeout(id);
  }, [p.flash, chunk]);

  return (
    <div
      ref={viewport}
      className={`paged-viewport cols-${cols}`}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      aria-label={`Página ${page + 1} de ${pages} en este capítulo`}
    >
      <div ref={flow} className="paged-flow" style={{ transform: `translateX(${-page * step}px)` }}>
        <Flow doc={p.doc} tokens={tokens} a={a} b={b} markOf={markOf} />
      </div>
      <span className="page-count muted" aria-hidden>{page + 1} / {pages}</span>
    </div>
  );
}
