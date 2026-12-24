import { buildTree, MAX_DEPTH, MAX_FILES } from './tree';
import { PermissionError, type DropResult, type PickedFile, type PickedFolder, type PlatformAdapter } from './types';

type DirHandle = { name: string; kind: 'directory'; values(): AsyncIterable<DirHandle | FileHandle> };
type FileHandle = { name: string; kind: 'file'; getFile(): Promise<File> };
declare global {
  interface Window { showDirectoryPicker?: (o?: { mode?: 'read' }) => Promise<DirHandle> }
}

const fromFile = (f: File, path = f.webkitRelativePath || f.name): PickedFile => ({
  name: f.name,
  path,
  sizeBytes: f.size,
  lastModified: f.lastModified,
  read: () => f.arrayBuffer(),
});

/** Abre un <input type=file> temporal; resuelve null si el usuario cancela. */
function chooseFiles(setup: (input: HTMLInputElement) => void): Promise<File[] | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    setup(input);
    input.addEventListener('change', () => resolve(input.files?.length ? Array.from(input.files) : null));
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

type Walk = { files: PickedFile[]; truncated: boolean };

async function walkHandle(dir: DirHandle, prefix: string, depth: number, w: Walk) {
  for await (const entry of dir.values()) {
    if (w.files.length >= MAX_FILES) { w.truncated = true; return; }
    const path = `${prefix}/${entry.name}`;
    if (entry.kind === 'file') w.files.push(fromFile(await entry.getFile(), path));
    else if (depth < MAX_DEPTH) await walkHandle(entry, path, depth + 1, w);
    else w.truncated = true;
  }
}

function readAllEntries(dir: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = dir.createReader();
  const all: FileSystemEntry[] = [];
  return new Promise((resolve, reject) => {
    const next = () => reader.readEntries((batch) => (batch.length ? (all.push(...batch), next()) : resolve(all)), reject);
    next();
  });
}

async function walkEntry(entry: FileSystemEntry, depth: number, w: Walk) {
  if (w.files.length >= MAX_FILES) { w.truncated = true; return; }
  if (entry.isFile) {
    const file = await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej));
    w.files.push(fromFile(file, entry.fullPath.replace(/^\//, '')));
  } else if (depth <= MAX_DEPTH) {
    for (const child of await readAllEntries(entry as FileSystemDirectoryEntry)) await walkEntry(child, depth + 1, w);
  } else w.truncated = true;
}

export const web: PlatformAdapter = {
  kind: 'web',
  canPickFolder: typeof window !== 'undefined' && ('showDirectoryPicker' in window || 'webkitdirectory' in HTMLInputElement.prototype),

  async pickFiles(accept) {
    const files = await chooseFiles((i) => { i.multiple = true; i.accept = accept.map((e) => '.' + e).join(','); });
    return files && files.map((f) => fromFile(f, f.name));
  },

  async pickFolder(): Promise<PickedFolder | null> {
    if (window.showDirectoryPicker) {
      let dir: DirHandle;
      try {
        dir = await window.showDirectoryPicker({ mode: 'read' });
      } catch (e) {
        if ((e as Error).name === 'AbortError') return null;
        throw new PermissionError((e as Error).message);
      }
      const w: Walk = { files: [], truncated: false };
      await walkHandle(dir, dir.name, 1, w);
      const tree = buildTree(w.files, w.truncated);
      tree.root.name = dir.name;
      return tree;
    }
    const files = await chooseFiles((i) => { i.webkitdirectory = true; });
    return files && buildTree(files.map((f) => fromFile(f)));
  },

  async openPath() { return null; },
  async reopenFolder() { return null; },

  listenDrop(onHover, onDrop) {
    let depth = 0;
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    const enter = (e: DragEvent) => { if (hasFiles(e)) { e.preventDefault(); depth++; onHover(true); } };
    const over = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault(); };
    const leave = () => { if (--depth <= 0) { depth = 0; onHover(false); } };
    const drop = async (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      onHover(false);
      const result: DropResult = { files: [], folders: [], failed: false };
      const entries = Array.from(e.dataTransfer!.items).map((i) => i.webkitGetAsEntry?.()).filter(Boolean) as FileSystemEntry[];
      try {
        if (!entries.length) throw new Error('sin entradas');
        for (const entry of entries) {
          const w: Walk = { files: [], truncated: false };
          await walkEntry(entry, 1, w);
          if (entry.isDirectory) result.folders.push(buildTree(w.files, w.truncated));
          else result.files.push(...w.files);
        }
      } catch {
        // Navegadores que no entregan carpetas: se aceptan los archivos sueltos que sí lleguen (S-15).
        const files = Array.from(e.dataTransfer!.files).filter((f) => f.size > 0 || f.type);
        result.files = files.map((f) => fromFile(f, f.name));
        result.failed = !files.length;
      }
      onDrop(result);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  },

  async saveFile(name, data, mime) {
    const url = URL.createObjectURL(new Blob([data as BlobPart], { type: mime }));
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return true;
  },

  async checkForUpdate() { return null; },
  async installUpdateAndRestart() {},
};
