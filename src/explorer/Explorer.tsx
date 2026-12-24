import { useMemo, useState } from 'react';
import { Icon } from '../app/Icon';
import { isSupported } from '../parsers';
import type { FolderNode, PickedFile, PickedFolder } from '../platform';

interface Props {
  folder: PickedFolder;
  onOpenFile(f: PickedFile): void;
  onClose(): void;
}

const fmtSize = (b: number) => (b < 1024 ? `${b} B` : b < 1048576 ? `${Math.round(b / 1024)} KB` : `${(b / 1048576).toFixed(1)} MB`);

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

/** Árbol de la carpeta abierta: elegir un archivo lo añade a la biblioteca y lo abre. */
export function Explorer(p: Props) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const shown = useMemo(() => (q ? filterTree(p.folder.root, q) : p.folder.root), [p.folder, q]);

  return (
    <section className="folder card" aria-label={`Carpeta ${p.folder.root.name}`}>
      <div className="row between">
        <h2><Icon name="folder" /> {p.folder.root.name}</h2>
        <span className="row tight">
          <span className="muted">{p.folder.fileCount.toLocaleString('es-MX')} archivos</span>
          <button className="ghost" onClick={p.onClose} aria-label="Cerrar carpeta"><Icon name="close" /></button>
        </span>
      </div>
      <input type="search" placeholder="Buscar por nombre" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Buscar en la carpeta" />
      {shown ? (
        <ul className="tree">{shown.children!.map((c) => <Tree key={c.path + q} node={c} open={!!q} onOpenFile={p.onOpenFile} />)}</ul>
      ) : (
        <p className="muted">Nada coincide con «{query}».</p>
      )}
    </section>
  );
}
