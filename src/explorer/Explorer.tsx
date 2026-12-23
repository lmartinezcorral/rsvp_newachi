import { useMemo, useState } from 'react';
import type { LibraryEntry } from '../library/storage';
import { isSupported } from '../parsers';
import type { FolderNode, PickedFile, PickedFolder } from '../platform';

interface Props {
  canPickFolder: boolean;
  folder: PickedFolder | null;
  library: LibraryEntry[];
  wpm: number;
  onAddFiles(): void;
  onAddFolder(): void;
  onOpenFile(f: PickedFile): void;
  onOpenRecent(e: LibraryEntry): void;
  onRemoveRecent(id: string): void;
}

const fmtSize = (b: number) => (b < 1024 ? `${b} B` : b < 1048576 ? `${Math.round(b / 1024)} KB` : `${(b / 1048576).toFixed(1)} MB`);
const fmtTime = (words: number, wpm: number) => `~${Math.max(1, Math.round(words / wpm))} min`;

/** Filtra por nombre conservando los ancestros de lo que coincide. */
function filterTree(node: FolderNode, q: string): FolderNode | null {
  if (!node.children) return node.name.toLowerCase().includes(q) ? node : null;
  const children = node.children.map((c) => filterTree(c, q)).filter((c): c is FolderNode => !!c);
  return children.length ? { ...node, children } : null;
}

function Tree({ node, open, onOpenFile }: { node: FolderNode; open: boolean; onOpenFile(f: PickedFile): void }) {
  if (node.file) {
    const ok = isSupported(node.name);
    return (
      <li>
        <button className="file" disabled={!ok} title={ok ? node.path : 'Formato no soportado'} onClick={() => onOpenFile(node.file!)}>
          <span className="name">{node.name}</span>
          <span className="muted">{fmtSize(node.file.sizeBytes)}</span>
        </button>
      </li>
    );
  }
  return (
    <li>
      <details open={open}>
        <summary>{node.name}</summary>
        <ul>{node.children!.map((c) => <Tree key={c.path} node={c} open={open} onOpenFile={onOpenFile} />)}</ul>
      </details>
    </li>
  );
}

export function Explorer(p: Props) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const shown = useMemo(() => (p.folder ? (q ? filterTree(p.folder.root, q) : p.folder.root) : null), [p.folder, q]);

  return (
    <section className="explorer">
      <div className="hero">
        <h1>Lee más rápido, sin mover los ojos</h1>
        <p className="muted">
          Abre un documento y las palabras pasan una a una por el centro. Tus archivos no salen de este equipo.
        </p>
        <div className="row">
          <button className="primary" onClick={p.onAddFiles}>Añadir archivo</button>
          {p.canPickFolder && <button onClick={p.onAddFolder}>Añadir carpeta</button>}
        </div>
        <p className="muted small">También puedes soltar archivos o carpetas en cualquier parte. Formatos: .tex, .md, .txt, .html, .xml y texto plano.</p>
      </div>

      {p.folder && (
        <div className="card">
          <div className="row between">
            <h2>{p.folder.root.name}</h2>
            <span className="muted">{p.folder.fileCount.toLocaleString('es-MX')} archivos</span>
          </div>
          <input type="search" placeholder="Buscar por nombre" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Buscar en la carpeta" />
          {shown ? (
            <ul className="tree">{shown.children!.map((c) => <Tree key={c.path + q} node={c} open={!!q} onOpenFile={p.onOpenFile} />)}</ul>
          ) : (
            <p className="muted">Nada coincide con «{query}».</p>
          )}
        </div>
      )}

      {p.library.length > 0 && (
        <div className="card">
          <h2>Recientes</h2>
          <ul className="recents">
            {p.library.map((e) => {
              const pct = e.totalTokens ? Math.round((e.tokenIndex / Math.max(1, e.totalTokens - 1)) * 100) : 0;
              return (
                <li key={e.id} className="row between">
                  <button className="file" onClick={() => p.onOpenRecent(e)}>
                    <span className="name">{e.name}</span>
                    <span className="muted">
                      {pct >= 100 ? 'Terminado' : `${e.section ? `«${e.section}» · ` : ''}${pct}% · ${fmtTime(e.wordCount * (1 - pct / 100), p.wpm)} restantes`} ·{' '}
                      {new Date(e.updatedAt).toLocaleDateString('es-MX')}
                    </span>
                    <progress value={pct} max={100} aria-label={`Avance ${pct}%`} />
                  </button>
                  <button className="ghost" onClick={() => p.onRemoveRecent(e.id)} aria-label={`Quitar ${e.name} de recientes`}>✕</button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
