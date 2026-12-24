// Contrato de la capa adaptadora web/escritorio (07-app-escritorio §4).
// Fuera de src/platform/ nadie importa @tauri-apps/* (RNF-10).

export interface PickedFile {
  name: string;
  path: string; // relativa a la carpeta elegida ("carpeta/sub/archivo.md") o solo el nombre
  absPath?: string; // solo escritorio: ruta real para reabrir desde recientes
  sizeBytes: number;
  lastModified: number;
  read(): Promise<ArrayBuffer>;
}

export interface FolderNode {
  name: string;
  path: string;
  children?: FolderNode[]; // carpeta
  file?: PickedFile; // archivo
}

export interface PickedFolder {
  root: FolderNode;
  fileCount: number;
  absPath?: string; // solo escritorio: carpeta recordada entre sesiones (RF-27)
  truncated: boolean; // se alcanzó el límite de archivos o profundidad (S-10)
}

export interface DropResult {
  files: PickedFile[];
  folders: PickedFolder[];
  failed: boolean; // el navegador no entregó nada legible (S-15)
}

export interface PlatformAdapter {
  readonly kind: 'web' | 'desktop';
  readonly canPickFolder: boolean;
  pickFiles(accept: string[]): Promise<PickedFile[] | null>; // null = canceló
  pickFolder(): Promise<PickedFolder | null>; // null = canceló; lanza PermissionError si se negó
  /** Reabre por ruta guardada (solo escritorio; en web devuelve null). */
  openPath(path: string): Promise<PickedFile | null>;
  reopenFolder(path: string): Promise<PickedFolder | null>;
  /** Escucha arrastrar-y-soltar de toda la ventana. Devuelve la función para dejar de escuchar. */
  listenDrop(onHover: (over: boolean) => void, onDrop: (r: DropResult) => void): () => void;
  /** Guarda un archivo generado (Markdown, .zip). Web: descarga; escritorio: diálogo «Guardar como». */
  saveFile(name: string, data: Uint8Array, mime: string): Promise<boolean>;
  checkForUpdate(): Promise<{ version: string; notes?: string } | null>;
  // Solo escritorio: herramientas locales (markitdown, Calibre, LibreOffice, pdftotext).
  tools?(): Promise<Tools>;
  /** markitdown o pdftotext sobre un archivo del equipo; devuelve el texto (Markdown). */
  convertExternal?(absPath: string, engine: 'markitdown' | 'pdftotext'): Promise<string>;
  /** Calibre (.mobi/.azw3 → .epub) o LibreOffice (.doc → .docx) para poder leerlo aquí. */
  toReadable?(absPath: string, engine: 'calibre' | 'libreoffice'): Promise<{ name: string; data: ArrayBuffer }>;
  /** Elegir a mano el programa cuando no se detecta (se recuerda para la próxima). */
  locateTool?(kind: keyof Tools): Promise<Tools | null>;
  pickOutputFolder?(): Promise<string | null>;
  /** Escribe en la carpeta elegida; no sobrescribe lo que ya existe. */
  writeText?(dir: string, name: string, text: string): Promise<'written' | 'exists'>;
  cancelExternal?(): Promise<void>;
  installUpdateAndRestart(): Promise<void>;
}

export interface Tools { markitdown?: string; calibre?: string; libreoffice?: string; pdftotext?: string }

export class PermissionError extends Error {}
