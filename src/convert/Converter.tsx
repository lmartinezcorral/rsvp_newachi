// «Convertir a Markdown»: lista de trabajo. Web: convertidores propios en el navegador. Escritorio:
// también markitdown (y Calibre/LibreOffice/pdftotext) instalados en el equipo. Nada sale del equipo.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../app/Icon';
import { DESKTOP_ONLY, extensionOf, FORMATS_LABEL, parseFile, SUPPORTED, whyUnreadable } from '../parsers';
import { parseMarkdown } from '../parsers/markdown';
import { makeZip } from '../parsers/zip';
import { markdownName, toMarkdown } from '../parsers/toMarkdown';
import { platform, type PickedFile, type Tools } from '../platform';
import type { Settings } from '../settings/defaults';

type Engine = 'integrado' | 'markitdown';
type Status = 'cola' | 'trabajando' | 'listo' | 'existe' | 'error';
interface Row { key: string; file: PickedFile; status: Status; words?: number; md?: string; out: string; error?: string; detail?: string }

// Lo que markitdown sabe leer además de lo nuestro (presentaciones, hojas de cálculo, correo de Outlook…).
const MARKITDOWN = ['pdf', 'docx', 'pptx', 'xlsx', 'xls', 'epub', 'html', 'htm', 'csv', 'json', 'xml', 'txt', 'md', 'msg', 'ipynb', 'rss', 'atom'];
const VIA_CALIBRE = ['mobi', 'azw3', 'prc'];
const STATUS: Record<Status, string> = { cola: 'En cola', trabajando: 'Convirtiendo…', listo: 'Listo', existe: 'Ya existía', error: 'No se pudo' };
const fmtSize = (b: number) => (b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`);
const count = (md: string) => md.match(/\S+/g)?.length ?? 0;

interface Props {
  settings: Settings;
  onRegisterDrop(fn: ((files: PickedFile[]) => void) | null): void;
  onAddToLibrary(f: PickedFile): Promise<void>;
  onOpen(f: PickedFile): Promise<void>;
}

export function Converter(p: Props) {
  const [rows, setRows] = useState<Row[]>([]);
  const [tools, setTools] = useState<Tools>({});
  const [engine, setEngine] = useState<Engine>('integrado');
  const [chapters, setChapters] = useState(true);
  const [dest, setDest] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [toolError, setToolError] = useState('');
  const cancel = useRef(false);
  const desktop = platform.kind === 'desktop';

  useEffect(() => {
    platform.tools?.().then((t) => { setTools(t); if (t.markitdown) setEngine('markitdown'); }).catch(() => {});
  }, []);

  const add = useCallback((files: PickedFile[]) => {
    setRows((list) => {
      const seen = new Set(list.map((r) => r.key));
      const fresh = files
        .filter((f) => !seen.has(`${f.path}|${f.sizeBytes}`))
        .map((f): Row => ({ key: `${f.path}|${f.sizeBytes}`, file: f, status: 'cola', out: markdownName(f.name) }));
      return [...list, ...fresh];
    });
  }, []);
  useEffect(() => { p.onRegisterDrop(add); return () => p.onRegisterDrop(null); }, [add, p]);

  const set = (key: string, patch: Partial<Row>) => setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  /** Por qué este archivo no se puede convertir con el motor elegido; null si sí. */
  const blocked = (f: PickedFile): string | null => {
    const ext = extensionOf(f.name);
    if (engine === 'markitdown') {
      if (!f.absPath) return 'markitdown necesita el archivo en el equipo.';
      if (MARKITDOWN.includes(ext)) return null;
      if (VIA_CALIBRE.includes(ext)) return tools.calibre ? null : 'Para .mobi/.azw3 hace falta Calibre instalado.';
      if (ext === 'doc') return tools.libreoffice ? null : 'Para .doc hace falta LibreOffice instalado.';
      return whyUnreadable(f.name);
    }
    if (DESKTOP_ONLY.includes(ext) && f.absPath && platform.toReadable && (ext === 'doc' ? tools.libreoffice : tools.calibre)) return null;
    return whyUnreadable(f.name);
  };

  const convertOne = async (r: Row): Promise<string> => {
    const ext = extensionOf(r.file.name);
    let path = r.file.absPath;
    let file = r.file;
    // Formatos que primero pasan por Calibre o LibreOffice.
    if (path && platform.toReadable && (VIA_CALIBRE.includes(ext) || ext === 'doc')) {
      set(r.key, { detail: ext === 'doc' ? 'LibreOffice' : 'Calibre' });
      const conv = await platform.toReadable(path, ext === 'doc' ? 'libreoffice' : 'calibre');
      file = { ...r.file, name: conv.name, read: async () => conv.data };
      if (engine !== 'markitdown') path = undefined;
    }
    if (engine === 'markitdown' && path && platform.convertExternal) {
      set(r.key, { detail: 'markitdown' });
      let md: string;
      try {
        md = await platform.convertExternal(path, 'markitdown');
      } catch (e) {
        // PDFs enormes agotan la memoria de markitdown; pdftotext los procesa por partes.
        if (ext !== 'pdf' || !tools.pdftotext) throw e;
        set(r.key, { detail: 'pdftotext (respaldo)' });
        md = await platform.convertExternal(path, 'pdftotext');
      }
      // «Marcar capítulos»: la salida de markitdown pasa por la misma detección que el lector.
      return chapters ? toMarkdown(parseMarkdown(md, r.out)) : md;
    }
    set(r.key, { detail: 'en este equipo' });
    const doc = await parseFile(await file.read(), file.name, {
      equations: p.settings.latexEquations,
      onProgress: (done, total) => set(r.key, { detail: `página ${done} de ${total}` }),
    });
    return toMarkdown(doc);
  };

  const run = async () => {
    cancel.current = false;
    setRunning(true);
    const queue = rows.filter((r) => r.status === 'cola' || r.status === 'error');
    let next = 0;
    // markitdown corre afuera: dos a la vez. Lo integrado comparte la ventana: uno a la vez.
    const worker = async () => {
      while (!cancel.current && next < queue.length) {
        const r = queue[next++];
        const why = blocked(r.file);
        if (why) { set(r.key, { status: 'error', error: why }); continue; }
        set(r.key, { status: 'trabajando', error: undefined });
        try {
          const md = await convertOne(r);
          if (dest && platform.writeText) {
            const res = await platform.writeText(dest, r.out, md);
            set(r.key, { status: res === 'exists' ? 'existe' : 'listo', md, words: count(md), detail: undefined });
          } else set(r.key, { status: 'listo', md, words: count(md), detail: undefined });
        } catch (e) {
          if (cancel.current) set(r.key, { status: 'cola', detail: undefined });
          else set(r.key, { status: 'error', error: (e as Error)?.message || 'No se pudo convertir.', detail: undefined });
        }
      }
    };
    await Promise.all(Array.from({ length: engine === 'markitdown' ? 2 : 1 }, worker));
    setRunning(false);
  };

  const stop = () => { cancel.current = true; void platform.cancelExternal?.(); };
  const pickFiles = async () => { const f = await platform.pickFiles([...new Set([...SUPPORTED, ...MARKITDOWN, ...DESKTOP_ONLY])]); if (f) add(f); };
  const pickFolder = async () => {
    const f = await platform.pickFolder().catch(() => null);
    if (!f) return;
    const all: PickedFile[] = [];
    const walk = (n: typeof f.root) => (n.file ? all.push(n.file) : n.children?.forEach(walk));
    walk(f.root);
    add(all.filter((x) => !blocked(x) || [...MARKITDOWN, ...DESKTOP_ONLY].includes(extensionOf(x.name))));
  };
  const done = rows.filter((r) => r.status === 'listo' && r.md);
  const pending = rows.filter((r) => r.status === 'cola' || r.status === 'error').length;
  const downloadOne = (r: Row) => platform.saveFile(r.out, new TextEncoder().encode(r.md!), 'text/markdown');
  const downloadAll = async () => {
    const names = new Map<string, number>();
    const files = done.map((r) => {
      const n = names.get(r.out) ?? 0;
      names.set(r.out, n + 1);
      return { name: n ? r.out.replace(/\.md$/, `_${n + 1}.md`) : r.out, data: r.md! };
    });
    await platform.saveFile('markdown.zip', await makeZip(files, true), 'application/zip');
  };

  return (
    <section className="converter">
      <header>
        <h1>Convertir a Markdown</h1>
        <p className="muted lead">
          Libros y documentos a Markdown, con los capítulos marcados como títulos. Se convierte en este equipo: tus archivos no se suben a ningún lado.
        </p>
      </header>

      <div className="dropbox" role="group" aria-label="Archivos para convertir">
        <p>Suelta aquí libros, documentos o una carpeta</p>
        <div className="row center">
          <button onClick={pickFiles}><Icon name="plus" /> Elegir archivos</button>
          {platform.canPickFolder && <button onClick={pickFolder}><Icon name="folder" /> Elegir carpeta</button>}
        </div>
        <p className="muted small">{engine === 'markitdown' ? 'markitdown también lee PowerPoint, Excel y correos de Outlook.' : `Formatos: ${FORMATS_LABEL}.`}</p>
      </div>

      <div className="convert-options">
        {/* En la web solo hay un motor: no se muestran opciones que no se pueden usar. */}
        {desktop && <label>
          Motor
          <select value={engine} onChange={(e) => setEngine(e.target.value as Engine)} disabled={running}>
            <option value="integrado">Integrado (en este equipo)</option>
            <option value="markitdown" disabled={!tools.markitdown}>markitdown{tools.markitdown ? '' : desktop ? ' (no encontrado)' : ' (solo en la app de escritorio)'}</option>
          </select>
        </label>}
        {desktop && <label className="check" title={engine === 'integrado' ? 'El motor integrado siempre marca los capítulos' : undefined}>
          <input type="checkbox" checked={engine === 'integrado' || chapters} disabled={engine === 'integrado' || running} onChange={(e) => setChapters(e.target.checked)} />
          Marcar capítulos
        </label>}
        {desktop ? (
          <label>
            Guardar en
            <span className="row tight">
              <button onClick={async () => setDest((await platform.pickOutputFolder?.()) ?? dest)} disabled={running}>
                <Icon name="folder" /> {dest ? dest.split(/[\\/]/).pop() : 'Elegir carpeta…'}
              </button>
              {dest && <span className="muted small" title={dest}>no sobrescribe lo que ya existe</span>}
            </span>
          </label>
        ) : (
          <p className="muted small">Al terminar, descargas cada archivo o todos juntos en un .zip.</p>
        )}
      </div>
      {desktop && !tools.markitdown && (
        <div className="row tool-missing">
          <p className="muted small">
            No encontré markitdown en este equipo. Si ya lo tienes (por ejemplo en un entorno de Python), búscalo una vez y lo recuerdo; si no, instálalo con <code>pip install "markitdown[all]"</code>. Mientras tanto, el motor integrado convierte EPUB, PDF, Word y más.
          </p>
          {platform.locateTool && (
            <button onClick={async () => {
              setToolError('');
              try {
                const t = await platform.locateTool!('markitdown');
                if (t) { setTools(t); if (t.markitdown) setEngine('markitdown'); }
              } catch (e) { setToolError(e instanceof Error ? e.message : String(e)); }
            }}>Buscar markitdown…</button>
          )}
          {toolError && <p className="notice small" role="alert">{toolError}</p>}
        </div>
      )}

      {rows.length > 0 && (
        <>
          <table className="jobs">
            <colgroup><col /><col className="c-fmt" /><col className="c-state" /><col className="c-num" /><col className="c-act" /></colgroup>
            <thead>
              <tr><th scope="col">Archivo</th><th scope="col">Formato</th><th scope="col">Estado</th><th scope="col" className="num">Palabras</th><th scope="col"><span className="sr-only">Acciones</span></th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className={`st-${r.status}`}>
                  <td className="name" title={r.file.path}>
                    {r.file.name}
                    <span className="muted small">{fmtSize(r.file.sizeBytes)} → {r.out}</span>
                  </td>
                  <td>{extensionOf(r.file.name).toUpperCase() || 'TXT'}</td>
                  <td>
                    <span className={`chip st-${r.status}`}>{STATUS[r.status]}</span>
                    {r.detail && <span className="muted small"> {r.detail}</span>}
                    {r.error && <span className="error small">{r.error}</span>}
                  </td>
                  <td className="num">{r.words?.toLocaleString('es-MX') ?? '—'}</td>
                  <td className="actions">
                    {r.md && <button className="ghost" onClick={() => downloadOne(r)} aria-label={`Guardar ${r.out}`} title="Guardar este .md"><Icon name="download" /></button>}
                    {r.status !== 'trabajando' && !whyUnreadable(r.file.name) && (
                      <button className="ghost" onClick={() => p.onOpen(r.file)} title="Abrir en el lector" aria-label={`Abrir ${r.file.name} en el lector`}><Icon name="book" /></button>
                    )}
                    {r.status !== 'trabajando' && !running && (
                      <button className="ghost" onClick={() => setRows((l) => l.filter((x) => x.key !== r.key))} aria-label={`Quitar ${r.file.name} de la lista`}><Icon name="close" /></button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="row convert-actions">
            {running && <button onClick={stop}>Detener</button>}
            {!running && pending > 0 && (
              <button className="primary" onClick={run}>
                <Icon name="convert" /> Convertir {pending} archivo{pending === 1 ? '' : 's'}
              </button>
            )}
            {/* Con todo convertido, descargar pasa a ser la acción principal. */}
            {!running && !dest && done.length > 1 && <button className={pending ? undefined : 'primary'} onClick={downloadAll}><Icon name="download" /> Descargar todo (.zip)</button>}
            {!running && !dest && done.length === 1 && <button className={pending ? undefined : 'primary'} onClick={() => downloadOne(done[0])}><Icon name="download" /> Guardar {done[0].out}</button>}
            {done.length > 0 && !whyUnreadable(done[0].file.name) && (
              <button className="ghost" onClick={async () => { for (const r of done) await p.onAddToLibrary(r.file); }}>
                <Icon name="plus" /> Añadir {done.length === 1 ? 'a' : 'los convertidos a'} la biblioteca
              </button>
            )}
            {!running && rows.length > 0 && <button className="ghost" onClick={() => setRows([])}>Vaciar lista</button>}
          </div>
        </>
      )}
    </section>
  );
}
