import type { FolderNode, PickedFile, PickedFolder } from './types';

export const MAX_FILES = 5000;
export const MAX_DEPTH = 12;

/** Arma el árbol a partir de rutas relativas ("carpeta/sub/archivo.md"), respetando los límites. */
export function buildTree(files: PickedFile[], alreadyTruncated = false): PickedFolder {
  const rootName = files[0]?.path.split('/')[0] || 'Carpeta';
  const root: FolderNode = { name: rootName, path: rootName, children: [] };
  let fileCount = 0;
  let truncated = alreadyTruncated;
  for (const file of files) {
    const parts = file.path.split('/').filter(Boolean);
    if (parts.some((p) => p.startsWith('.'))) continue; // ocultos y de sistema (.git, .DS_Store): S-14
    if (fileCount >= MAX_FILES || parts.length - 1 > MAX_DEPTH) { truncated = true; continue; }
    let node = root;
    for (const dir of parts.slice(1, -1)) {
      let next = node.children!.find((c) => c.children && c.name === dir);
      if (!next) node.children!.push((next = { name: dir, path: `${node.path}/${dir}`, children: [] }));
      node = next;
    }
    node.children!.push({ name: file.name, path: file.path, file });
    fileCount++;
  }
  sortTree(root);
  return { root, fileCount, truncated };
}

function sortTree(node: FolderNode) {
  node.children?.sort((a, b) => (a.children ? 0 : 1) - (b.children ? 0 : 1) || a.name.localeCompare(b.name, 'es'));
  node.children?.forEach(sortTree);
}
