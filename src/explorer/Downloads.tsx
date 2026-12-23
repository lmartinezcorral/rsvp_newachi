import { useEffect, useState } from 'react';

// Repositorio de releases. Cambiar aquí si el CEO crea el repo con otro nombre.
export const GITHUB_REPO = 'lmartinezcorral/rsvp_newachi';

interface Asset { name: string; browser_download_url: string; size: number }
interface Release { tag_name: string; html_url: string; assets: Asset[] }
type State = { kind: 'loading' } | { kind: 'none' } | { kind: 'error' } | { kind: 'ok'; release: Release };

const TARGETS = [
  { label: 'Windows (x64)', match: /x64-setup\.exe$|x64.*\.exe$/i, note: 'Windows 10/11. Instalación por usuario, sin permisos de administrador.' },
  { label: 'Debian / Ubuntu (amd64)', match: /amd64\.deb$/i, note: 'Debian 12+ o derivadas. sudo apt install ./archivo.deb' },
  { label: 'Debian / Ubuntu (arm64)', match: /(arm64|aarch64)\.deb$/i, note: 'Raspberry Pi 4/5 y equipos ARM con Debian 12+.' },
  { label: 'Linux (AppImage)', match: /\.AppImage$/i, note: 'Sin instalar. Requiere libfuse2 (sudo apt install libfuse2).' },
];

/** Sección «Descargar app» (RF-26): solo enlaza artefactos que existen en la última release publicada. */
export function Downloads() {
  const [state, setState] = useState<State>({ kind: 'loading' });
  useEffect(() => {
    fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } })
      .then((r) => (r.status === 404 ? null : r.ok ? r.json() : Promise.reject(r.status)))
      .then((release: Release | null) => setState(release ? { kind: 'ok', release } : { kind: 'none' }))
      .catch(() => setState({ kind: 'error' }));
  }, []);

  return (
    <section className="card downloads" id="descargar">
      <h2>Descargar app</h2>
      <p className="muted">
        La app de escritorio lee igual que esta página, sin navegador y sin conexión. Es ligera y tus archivos tampoco salen del equipo.
      </p>
      {state.kind === 'loading' && <p className="muted">Buscando la última versión…</p>}
      {state.kind === 'none' && <p><strong>Próximamente.</strong> Mientras tanto, esta versión web lee igual.</p>}
      {state.kind === 'error' && <p>La descarga no está disponible ahora mismo. Prueba la versión web mientras lo corregimos.</p>}
      {state.kind === 'ok' && (
        <>
          <ul className="targets">
            {TARGETS.map((t) => {
              const asset = state.release.assets.find((a) => t.match.test(a.name));
              return (
                <li key={t.label}>
                  {asset ? (
                    <a className="button" href={asset.browser_download_url}>
                      {t.label} · {(asset.size / 1048576).toFixed(1)} MB
                    </a>
                  ) : (
                    <span className="muted">{t.label}: todavía no hay instalador para esta arquitectura. Puedes usar la versión web, que lee igual.</span>
                  )}
                  <small className="muted">{t.note}</small>
                </li>
              );
            })}
          </ul>
          <p className="small muted">
            Versión {state.release.tag_name.replace(/^v/, '')} ·{' '}
            <a href={state.release.html_url} rel="noreferrer">notas de la versión</a>
          </p>
        </>
      )}
      <details className="small">
        <summary>Avisos al instalar</summary>
        <ul>
          <li>Windows puede avisar que el editor es desconocido porque aún no firmamos con certificado. Pulsa «Más información» y luego «Ejecutar de todas formas».</li>
          <li>Si falta WebView2, el instalador lo descarga; conéctate a internet y vuelve a ejecutarlo.</li>
          <li>Si tu Debian es anterior al 12 o le falta WebKitGTK 4.1, actualiza el sistema o prueba la AppImage.</li>
          <li>Si un instalador parece dañado o incompleto, vuelve a descargarlo desde esta página.</li>
        </ul>
      </details>
    </section>
  );
}
