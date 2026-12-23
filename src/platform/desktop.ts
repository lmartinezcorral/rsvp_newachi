// Implementación de escritorio (Tauri 2). Único archivo que importa @tauri-apps/* (RNF-10).
// Alcance de fs: solo lo elegido en el diálogo o soltado en la ventana (lo añade el propio plugin),
// persistido entre sesiones por tauri-plugin-persisted-scope (07 §6).
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { open } from '@tauri-apps/plugin-dialog';
import { readDir, readFile, stat } from '@tauri-apps/plugin-fs';
import { relaunch } from '@tauri-apps/plugin-process';
import { check, type Update } from '@tauri-apps/plugin-updater';
import { buildTree, MAX_DEPTH, MAX_FILES } from './tree';
import { PermissionError, type PickedFile, type PickedFolder, type PlatformAdapter } from './types';

const sepOf = (p: string) => (p.includes('\\') ? '\\' : '/');
const baseName = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;

async function fileAt(absPath: string, relPath = baseName(absPath)): Promise<PickedFile> {
  const info = await stat(absPath);
  return {
    name: baseName(absPath),
    path: relPath,
    absPath,
    sizeBytes: info.size,
    lastModified: info.mtime?.getTime() ?? 0,
    read: async () => (await readFile(absPath)).buffer,
  };
}

async function folderAt(absPath: string): Promise<PickedFolder> {
  const files: PickedFile[] = [];
  let truncated = false;
  const walk = async (dir: string, rel: string, depth: number): Promise<void> => {
    for (const entry of await readDir(dir)) {
      if (files.length >= MAX_FILES) { truncated = true; return; }
      const abs = dir + sepOf(dir) + entry.name;
      if (entry.isDirectory) {
        if (depth < MAX_DEPTH) await walk(abs, `${rel}/${entry.name}`, depth + 1); else truncated = true;
      } else if (entry.isFile) {
        files.push(await fileAt(abs, `${rel}/${entry.name}`));
      }
    }
  };
  try {
    await walk(absPath, baseName(absPath), 1);
  } catch (e) {
    throw new PermissionError(String(e));
  }
  const tree = buildTree(files, truncated);
  tree.root.name = baseName(absPath);
  return { ...tree, absPath };
}

let pendingUpdate: Update | null = null;

export const desktop: PlatformAdapter = {
  kind: 'desktop',
  canPickFolder: true,

  async pickFiles(accept) {
    const picked = await open({ multiple: true, filters: [{ name: 'Documentos', extensions: accept }] });
    if (!picked) return null;
    return Promise.all((Array.isArray(picked) ? picked : [picked]).map((p) => fileAt(p)));
  },

  async pickFolder() {
    const dir = await open({ directory: true });
    return typeof dir === 'string' ? folderAt(dir) : null;
  },

  async openPath(path) {
    try { return await fileAt(path); } catch { return null; }
  },

  async reopenFolder(path) {
    try { return await folderAt(path); } catch { return null; }
  },

  listenDrop(onHover, onDrop) {
    const unlisten = getCurrentWebview().onDragDropEvent(async ({ payload }) => {
      if (payload.type === 'enter' || payload.type === 'over') return onHover(true);
      onHover(false);
      if (payload.type !== 'drop') return;
      const result = { files: [] as PickedFile[], folders: [] as PickedFolder[], failed: false };
      for (const p of payload.paths) {
        try {
          if ((await stat(p)).isDirectory) result.folders.push(await folderAt(p));
          else result.files.push(await fileAt(p));
        } catch {
          result.failed = true;
        }
      }
      onDrop(result);
    });
    return () => { unlisten.then((f) => f()); };
  },

  async checkForUpdate() {
    pendingUpdate = await check();
    return pendingUpdate && { version: pendingUpdate.version, notes: pendingUpdate.body };
  },

  async installUpdateAndRestart() {
    if (!pendingUpdate) return;
    await pendingUpdate.downloadAndInstall();
    await relaunch();
  },
};
