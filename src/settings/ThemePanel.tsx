import { contrastRatio, TARGET } from './contrast';
import { FONTS, PALETTES, SIZE_MAX, SIZE_MIN, type FontId, type Settings } from './defaults';

interface Props {
  settings: Settings;
  colors: { text: string; background: string; textAdjusted: boolean };
  onChange(patch: Partial<Settings>): void;
  onClose(): void;
}

export function ThemePanel({ settings: s, colors, onChange, onClose }: Props) {
  const ratio = contrastRatio(colors.text, colors.background);
  const lowManual = s.backgroundMode === 'manual' && ratio < 4.5;
  return (
    <aside className="panel" aria-label="Ajustes de lectura">
      <header className="row between">
        <h2>Ajustes</h2>
        <button onClick={onClose} aria-label="Cerrar ajustes">✕</button>
      </header>

      <fieldset>
        <legend>Paletas</legend>
        <div className="palettes">
          {PALETTES.map((p) => (
            <button
              key={p.id}
              className="swatch"
              style={{ color: p.text, background: p.background }}
              onClick={() => onChange({ textColor: p.text, backgroundColor: p.background, backgroundMode: 'manual' })}
            >
              {p.label}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend>Color</legend>
        <label className="row between">
          Texto
          <input type="color" value={s.textColor} onChange={(e) => onChange({ textColor: e.target.value })} />
        </label>
        <label className="row between">
          Fondo automático
          <input
            type="checkbox"
            checked={s.backgroundMode === 'auto'}
            onChange={(e) => onChange({ backgroundMode: e.target.checked ? 'auto' : 'manual', backgroundColor: colors.background })}
          />
        </label>
        {s.backgroundMode === 'manual' && (
          <label className="row between">
            Fondo
            <input type="color" value={s.backgroundColor} onChange={(e) => onChange({ backgroundColor: e.target.value })} />
          </label>
        )}
        <p className="muted" aria-live="polite">
          Contraste {ratio.toFixed(1)}:1{ratio >= TARGET ? ' · cumple' : ' · bajo'}
          {s.backgroundMode === 'auto' && colors.textAdjusted && ' · Ajusté el tono del texto para mantener el contraste mínimo.'}
        </p>
        {lowManual && (
          <p className="warn" role="alert">
            Ese fondo casi no contrasta con el texto.{' '}
            <button onClick={() => onChange({ backgroundMode: 'auto' })}>Volver al fondo automático</button>
          </p>
        )}
      </fieldset>

      <fieldset>
        <legend>Letra</legend>
        <label className="row between">
          Fuente
          <select value={s.fontFamily} onChange={(e) => onChange({ fontFamily: e.target.value as FontId })}>
            {Object.entries(FONTS).map(([id, f]) => <option key={id} value={id}>{f.label}</option>)}
          </select>
        </label>
        <label className="row between">
          Tamaño {s.fontSize} px
          <input type="range" min={SIZE_MIN} max={SIZE_MAX} value={s.fontSize} onChange={(e) => onChange({ fontSize: Number(e.target.value) })} />
        </label>
      </fieldset>

      <fieldset>
        <legend>Lectura</legend>
        <label className="row between">
          Palabras por golpe
          <select value={s.chunkSize} onChange={(e) => onChange({ chunkSize: Number(e.target.value) as 1 | 2 | 3 })}>
            <option value={1}>1</option>
            <option value={2}>2</option>
            <option value={3}>3</option>
          </select>
        </label>
        <label className="row between">
          Guías de enfoque
          <input type="checkbox" checked={s.showGuides} onChange={(e) => onChange({ showGuides: e.target.checked })} />
        </label>
        <label className="row between">
          Saltar bloques de código
          <input type="checkbox" checked={s.skipCodeBlocks} onChange={(e) => onChange({ skipCodeBlocks: e.target.checked })} />
        </label>
        <label className="row between">
          Pausa para pensar al terminar cada capítulo
          <input type="checkbox" checked={s.pauseAtChapter} onChange={(e) => onChange({ pauseAtChapter: e.target.checked })} />
        </label>
        <label className="row between">
          Ecuaciones LaTeX
          <select value={s.latexEquations} onChange={(e) => onChange({ latexEquations: e.target.value as 'marker' | 'raw' })}>
            <option value="marker">Como [ecuación]</option>
            <option value="raw">Contenido crudo</option>
          </select>
        </label>
      </fieldset>
    </aside>
  );
}
