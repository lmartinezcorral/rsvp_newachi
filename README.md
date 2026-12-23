# RSVP · lector de lectura rápida

Lee documentos palabra por palabra, fijas en el centro de la pantalla. Todo corre en el equipo del usuario: sin backend, sin cuentas y sin subir archivos.

- **Web:** `https://rsvp.newachi.mx` (Cloudflare Pages, PWA instalable y offline).
- **Escritorio:** Tauri 2 para Windows x64 y Debian amd64/arm64 (`.exe`, `.deb`, `.AppImage`), con el mismo código.

**Documentación (fuente de verdad, raíz única):** `auditoria_trabajo/multiverso_cursor_comunicacionAgentes/auditoria_mobility/rsvp/` del multiverso (`01`–`07`). Este repo no la duplica. Ticket: `RSVP-MVP-01`.

## Comandos

```bash
npm ci
npm run dev          # web en http://localhost:5173
npm test             # parsers, tokenizer, reloj y contraste (Vitest)
npm run build        # tsc + vite → dist/
npm run preview      # dist/ como en producción (service worker incluido)
npm run tauri dev    # app de escritorio en local
npm run tauri build  # instalador de la plataforma actual (requiere la clave del actualizador, ver abajo)
```

## Mapa del código

| Carpeta | Qué hace |
|---|---|
| `src/parsers/` | `.tex`, `.md`, `.html`/`.xml` y texto plano → `ParsedDocument` común; detección UTF-8 / windows-1252 |
| `src/reader/` | Tokenizer (ORP y pausas como constantes), reloj rAF sin deriva (`advance`), lector |
| `src/settings/` | Paletas, fuentes del sistema y contraste automático ≥ 7:1 |
| `src/explorer/` | Explorador (archivo, carpeta, árbol, recientes) y «Descargar app» |
| `src/library/` | Ajustes y avance en `localStorage` (solo metadatos, nunca el contenido) |
| `src/platform/` | **Único** sitio que distingue web y escritorio. Nada fuera de aquí importa `@tauri-apps/*` |
| `src-tauri/` | Núcleo Rust: solo registra plugins. Permisos mínimos en `capabilities/default.json` |
| `src/sw.template.js` | Service worker; el build le pone la versión (hash) y genera `precache.json` |

## Despliegue web (Cloudflare Pages)

Proyecto `rsvp`, preset Vite, build `npm run build`, salida `dist/`. `public/_headers` (CSP y cabeceras) y `public/_redirects` (fallback SPA) viajan en el build. Subdominio de Pages: `rsvp-5rv.pages.dev` (`rsvp.pages.dev` estaba ocupado). DNS: `rsvp` CNAME proxied a `rsvp-5rv.pages.dev` en la zona `newachi.mx` (Black Panther). Cada push a `main` despliega solo; cada PR genera una vista previa.

## Release de escritorio

1. Secrets del repo en GitHub: `TAURI_SIGNING_PRIVATE_KEY` y `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. La clave privada vive fuera del repo; la pública está en `src-tauri/tauri.conf.json`.
2. Sube la versión en `package.json` (la toma la app de escritorio), haz commit y luego `git tag vX.Y.Z && git push origin vX.Y.Z`.
3. `release.yml` compila Windows, Debian amd64 y arm64 y crea la release **en borrador** con `latest.json` para el actualizador.
4. Revisa que estén los artefactos y publica. «Descargar app» y el actualizador leen la última release publicada.

Si cambia el nombre del repo, actualízalo en `src/explorer/Downloads.tsx` (`GITHUB_REPO`) y en `plugins.updater.endpoints` de `tauri.conf.json`.

## Estándar

Ponytail (mínimo código que funciona; dependencias solo justificadas) y explicar cada acción en los tableros V3 del multiverso.
