// Paneles del lector: subrayar (menú sobre la selección), notas, búsqueda y tipografía de página.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../app/Icon';
import type { Mark, MarkColor } from '../library/db';
import { FONTS, LEADINGS, PAGE_MARGINS, PAGE_SIZE_MAX, PAGE_SIZE_MIN, PAGE_THEMES, type FontId, type PageMargin, type PageTheme, type Settings } from '../settings/defaults';
import type { Selection } from './PagedView';
import { searchTokens } from './search';
import { sectionAt, type Section } from './sections';
import type { Token } from './tokenizer';

export const COLORS: { id: MarkColor; label: string }[] = [
  { id: 'amarillo', label: 'Amarillo' },
  { id: 'verde', label: 'Verde' },
  { id: 'azul', label: 'Azul' },
  { id: 'rosa', label: 'Rosa' },
];

const snippet = (tokens: Token[], from: number, to: number) => tokens.slice(Math.max(0, from), Math.min(tokens.length, to)).map((t) => t.text).join(' ');

/** Menú flotante sobre lo seleccionado, o sobre un subrayado existente. */
export function SelectionMenu({ sel, tokens, onMark, onDelete, onSearch, onReadHere, onClose }: {
  sel: Selection;
  tokens: Token[];
  onMark(color: MarkColor, note?: string): void;
  onDelete(): void;
  onSearch(text: string): void;
  onReadHere(): void;
  onClose(): void;
}) {
  const [noting, setNoting] = useState(!!sel.mark?.note);
  const [note, setNote] = useState(sel.mark?.note ?? '');
  const text = sel.mark ? sel.mark.text : snippet(tokens, sel.start, sel.end + 1);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  // Arriba de la selección si cabe; si no, abajo. Nunca fuera de la ventana.
  const top = sel.rect.top > 220 ? sel.rect.top - 8 : sel.rect.bottom + 8;
  const left = Math.min(window.innerWidth - 300, Math.max(12, sel.rect.left + sel.rect.width / 2 - 150));
  return (
    <div
      ref={ref}
      className={`selmenu${sel.rect.top > 220 ? ' above' : ''}`}
      style={{ top, left }}
      role="dialog"
      aria-label={sel.mark ? 'Subrayado' : 'Subrayar selección'}
      onPointerUp={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="row tight">
        {COLORS.map((c) => (
          <button
            key={c.id}
            className={`swatch-dot hl-${c.id}${sel.mark?.color === c.id ? ' on' : ''}`}
            onClick={() => onMark(c.id, noting ? note : sel.mark?.note)}
            aria-label={`Subrayar en ${c.label.toLowerCase()}`}
            aria-pressed={sel.mark?.color === c.id}
          />
        ))}
        <button className="ghost" onClick={() => setNoting((v) => !v)} aria-expanded={noting}><Icon name="notes" /> Nota</button>
        <button className="ghost" onClick={() => { void navigator.clipboard?.writeText(text); onClose(); }}>Copiar</button>
        {!sel.mark && <button className="ghost" onClick={() => onSearch(text)}><Icon name="search" /> Buscar</button>}
        <button className="ghost" onClick={onReadHere}><Icon name="bolt" /> Leer aquí</button>
        {sel.mark && <button className="ghost danger" onClick={onDelete} aria-label="Borrar subrayado"><Icon name="trash" /></button>}
      </div>
      {noting && (
        <form className="note-form" onSubmit={(e) => { e.preventDefault(); onMark(sel.mark?.color ?? 'amarillo', note.trim() || undefined); }}>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="¿Qué te llevas de aquí?" aria-label="Nota" autoFocus />
          <button className="primary" type="submit">Guardar nota</button>
        </form>
      )}
    </div>
  );
}

export function NotesPanel({ marks, title, onGo, onExport, onClose }: {
  marks: Mark[]; title: string; onGo(m: Mark): void; onExport(): void; onClose(): void;
}) {
  const groups = useMemo(() => {
    const out: [string, Mark[]][] = [];
    for (const m of marks) {
      const key = m.section ?? 'Sin capítulo';
      const last = out[out.length - 1];
      if (last && last[0] === key) last[1].push(m); else out.push([key, [m]]);
    }
    return out;
  }, [marks]);
  return (
    <aside className="drawer" aria-label="Subrayados y notas">
      <header className="row between">
        <h2>Subrayados y notas</h2>
        <button className="ghost" onClick={onClose} aria-label="Cerrar"><Icon name="close" /></button>
      </header>
      {marks.length === 0 ? (
        <p className="muted">Selecciona texto en la página para subrayarlo o anotar una idea. Aquí quedan juntos, por capítulo, y puedes guardarlos como Markdown.</p>
      ) : (
        <>
          <button onClick={onExport}><Icon name="download" /> Guardar como Markdown</button>
          {groups.map(([section, list], gi) => (
            <section key={gi} className="note-group">
              <h3>{section}</h3>
              <ul>
                {list.map((m) => (
                  <li key={m.id}>
                    <button className={`note-item hl-edge-${m.color}`} onClick={() => onGo(m)} title={`Ir a este subrayado en «${title}»`}>
                      <span className={`hl hl-${m.color}`}>{m.text}</span>
                      {m.note && <span className="note-text">{m.note}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </aside>
  );
}

export function SearchPanel({ tokens, sections, initial, onGo, onClose }: {
  tokens: Token[]; sections: Section[]; initial: string; onGo(i: number): void; onClose(): void;
}) {
  const [query, setQuery] = useState(initial);
  const [debounced, setDebounced] = useState(initial);
  useEffect(() => { const id = setTimeout(() => setDebounced(query), 220); return () => clearTimeout(id); }, [query]);
  const result = useMemo(() => searchTokens(tokens, debounced), [tokens, debounced]);
  const groups = useMemo(() => {
    const out: [string, number[]][] = [];
    for (const i of result.hits) {
      const key = sectionAt(sections, i)?.title ?? 'Inicio';
      const last = out[out.length - 1];
      if (last && last[0] === key) last[1].push(i); else out.push([key, [i]]);
    }
    return out;
  }, [result, sections]);
  return (
    <aside className="drawer" aria-label="Buscar en el libro">
      <header className="row between">
        <h2>Buscar en el libro</h2>
        <button className="ghost" onClick={onClose} aria-label="Cerrar"><Icon name="close" /></button>
      </header>
      <label className="search">
        <Icon name="search" />
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Palabra o frase" aria-label="Buscar en el libro" autoFocus />
      </label>
      {debounced.trim().length >= 2 && (
        <p className="muted small" aria-live="polite">
          {result.hits.length === 0 ? `No aparece «${debounced}».` : `${result.hits.length}${result.more ? '+' : ''} resultado${result.hits.length === 1 ? '' : 's'}${result.more ? ' (muestro los primeros 500; afina la búsqueda)' : ''}`}
        </p>
      )}
      {groups.map(([section, hits], gi) => (
        <section key={gi} className="note-group">
          <h3>{section} <span className="muted count">{hits.length}</span></h3>
          <ul>
            {hits.map((i) => (
              <li key={i}>
                <button className="note-item" onClick={() => onGo(i)}>
                  …{snippet(tokens, i - 8, i)} <mark>{tokens[i].text}</mark> {snippet(tokens, i + 1, i + 14)}…
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </aside>
  );
}

export function TypePanel({ settings: s, onChange, onMore, onClose }: {
  settings: Settings; onChange(p: Partial<Settings>): void; onMore(): void; onClose(): void;
}) {
  return (
    <aside className="drawer" aria-label="Letra y página">
      <header className="row between">
        <h2>Letra y página</h2>
        <button className="ghost" onClick={onClose} aria-label="Cerrar"><Icon name="close" /></button>
      </header>
      <fieldset>
        <legend>Fondo</legend>
        <div className="page-themes">
          {(Object.keys(PAGE_THEMES) as PageTheme[]).map((id) => {
            const t = PAGE_THEMES[id];
            return (
              <button
                key={id}
                className={`theme-chip${s.pageTheme === id ? ' on' : ''}`}
                style={t.background ? { background: t.background, color: t.text } : { background: 'var(--app-bg)', color: 'var(--app-text)' }}
                aria-pressed={s.pageTheme === id}
                onClick={() => onChange({ pageTheme: id })}
              >
                Aa<span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </fieldset>
      <fieldset>
        <legend>Letra</legend>
        <label className="row between">
          Fuente
          <select value={s.pageFont} onChange={(e) => onChange({ pageFont: e.target.value as FontId })}>
            {Object.entries(FONTS).map(([id, f]) => <option key={id} value={id}>{f.label}</option>)}
          </select>
        </label>
        <div className="row between">
          <span>Tamaño de letra</span>
          <span className="row tight">
            <button onClick={() => onChange({ pageSize: Math.max(PAGE_SIZE_MIN, s.pageSize - 1) })} disabled={s.pageSize <= PAGE_SIZE_MIN} aria-label="Letra más chica">A−</button>
            <button onClick={() => onChange({ pageSize: Math.min(PAGE_SIZE_MAX, s.pageSize + 1) })} disabled={s.pageSize >= PAGE_SIZE_MAX} aria-label="Letra más grande">A+</button>
          </span>
        </div>
      </fieldset>
      <fieldset>
        <legend>Márgenes</legend>
        <div className="segmented" role="radiogroup" aria-label="Márgenes">
          {(Object.keys(PAGE_MARGINS) as PageMargin[]).map((m) => (
            <button key={m} role="radio" aria-checked={s.pageMargin === m} onClick={() => onChange({ pageMargin: m })}>{PAGE_MARGINS[m]}</button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Interlineado</legend>
        <div className="segmented" role="radiogroup" aria-label="Interlineado">
          {LEADINGS.map((l, i) => (
            <button key={l} role="radio" aria-checked={s.pageLeading === l} onClick={() => onChange({ pageLeading: l })}>{['Compacto', 'Normal', 'Amplio'][i]}</button>
          ))}
        </div>
      </fieldset>
      <button className="ghost" onClick={onMore}>Colores, velocidad y más ajustes…</button>
    </aside>
  );
}
