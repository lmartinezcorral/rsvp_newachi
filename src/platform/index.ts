// Único sitio que decide la plataforma. El código de Tauri solo se descarga dentro de la app de escritorio.
import type { PlatformAdapter } from './types';

export type { DropResult, FolderNode, PickedFile, PickedFolder, PlatformAdapter, Tools } from './types';
export { PermissionError } from './types';

export const platform: PlatformAdapter =
  '__TAURI_INTERNALS__' in window ? (await import('./desktop')).desktop : (await import('./web')).web;
