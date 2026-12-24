// Herramientas locales para convertir libros (markitdown, Calibre, LibreOffice, pdftotext).
// Seguridad (07 §6): sin shell, argumentos en arreglo, solo ejecutables detectados aquí y solo rutas
// que el usuario eligió en un diálogo o soltó en la ventana (alcance del plugin fs).
use serde::Serialize;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager, Runtime, State};
use tauri_plugin_fs::FsExt;

const TIMEOUT: Duration = Duration::from_secs(30 * 60);

#[derive(Default, Clone, Serialize)]
pub struct Tools {
    #[serde(skip_serializing_if = "Option::is_none")]
    markitdown: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    calibre: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    libreoffice: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pdftotext: Option<String>,
}

#[derive(Default)]
pub struct ConvertState {
    tools: Mutex<Option<Tools>>,
    /// Sube con cada «Detener»: los procesos que arrancaron antes se terminan.
    cancel: AtomicU64,
}

fn exe(name: &str) -> String {
    if cfg!(windows) { format!("{name}.exe") } else { name.to_string() }
}

fn on_path(name: &str) -> Option<PathBuf> {
    let file = exe(name);
    std::env::split_paths(&std::env::var_os("PATH")?).map(|d| d.join(&file)).find(|p| p.is_file())
}

/// Carpetas de instalación habituales de Windows, por si el programa no está en el PATH.
fn known(name: &str) -> Option<PathBuf> {
    let file = exe(name);
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Some(pf) = std::env::var_os("ProgramFiles") {
        let pf = PathBuf::from(pf);
        dirs.push(pf.join("Calibre2"));
        dirs.push(pf.join("LibreOffice").join("program"));
        // Git para Windows trae pdftotext (poppler) en su mingw64.
        dirs.push(pf.join("Git").join("mingw64").join("bin"));
    }
    if let Some(pf) = std::env::var_os("ProgramFiles(x86)") {
        dirs.push(PathBuf::from(pf).join("Calibre2"));
    }
    for var in ["LOCALAPPDATA", "APPDATA"] {
        let Some(base) = std::env::var_os(var) else { continue };
        let python = PathBuf::from(base).join(if var == "APPDATA" { "Python" } else { "Programs\\Python" });
        if let Ok(rd) = std::fs::read_dir(&python) {
            dirs.extend(rd.flatten().map(|e| e.path().join("Scripts")));
        }
    }
    dirs.into_iter().map(|d| d.join(&file)).find(|p| p.is_file())
}

fn saved_path<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    Some(app.path().app_config_dir().ok()?.join("tools.json"))
}

fn saved<R: Runtime>(app: &AppHandle<R>) -> serde_json::Map<String, serde_json::Value> {
    saved_path(app)
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .and_then(|v| v.as_object().cloned())
        .unwrap_or_default()
}

fn detect<R: Runtime>(app: &AppHandle<R>) -> Tools {
    let s = saved(app);
    let find = |key: &str, name: &str| -> Option<String> {
        s.get(key).and_then(|v| v.as_str()).map(PathBuf::from).filter(|p| p.is_file())
            .or_else(|| on_path(name))
            .or_else(|| known(name))
            .map(|p| p.to_string_lossy().into_owned())
    };
    Tools {
        markitdown: find("markitdown", "markitdown"),
        calibre: find("calibre", "ebook-convert"),
        libreoffice: find("libreoffice", "soffice"),
        pdftotext: find("pdftotext", "pdftotext"),
    }
}

fn tools<R: Runtime>(app: &AppHandle<R>, st: &ConvertState) -> Tools {
    let mut t = st.tools.lock().unwrap();
    t.get_or_insert_with(|| detect(app)).clone()
}

#[tauri::command]
pub fn tools_info<R: Runtime>(app: AppHandle<R>, st: State<'_, ConvertState>) -> Tools {
    *st.tools.lock().unwrap() = None; // vuelve a buscar: el usuario pudo instalar algo
    tools(&app, &st)
}

/// «Buscar markitdown…»: guarda la ruta elegida en el diálogo, si el nombre corresponde.
#[tauri::command]
pub fn set_tool<R: Runtime>(app: AppHandle<R>, st: State<'_, ConvertState>, kind: String, path: String) -> Result<Tools, String> {
    let expected = match kind.as_str() {
        "markitdown" => "markitdown",
        "calibre" => "ebook-convert",
        "libreoffice" => "soffice",
        "pdftotext" => "pdftotext",
        _ => return Err("Herramienta desconocida.".into()),
    };
    let p = PathBuf::from(&path);
    let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or_default().to_lowercase();
    if stem != expected || !p.is_file() {
        return Err(format!("Ese archivo no es {}.", exe(expected)));
    }
    let mut s = saved(&app);
    s.insert(kind, serde_json::Value::String(path));
    let file = saved_path(&app).ok_or("No pude guardar la ruta.")?;
    if let Some(dir) = file.parent() { let _ = std::fs::create_dir_all(dir); }
    std::fs::write(&file, serde_json::to_string_pretty(&s).unwrap()).map_err(|e| e.to_string())?;
    *st.tools.lock().unwrap() = None;
    Ok(tools(&app, &st))
}

/// Solo rutas que el usuario eligió o soltó (el plugin fs las agrega al alcance).
fn allowed<R: Runtime>(app: &AppHandle<R>, path: &Path) -> Result<(), String> {
    if app.fs_scope().is_allowed(path) { Ok(()) } else { Err("No tengo permiso para ese archivo; vuelve a elegirlo.".into()) }
}

/// Ejecuta sin shell, sin ventana de consola, con tiempo límite y cancelable. Devuelve stdout.
fn run(st: &ConvertState, program: &str, args: &[&std::ffi::OsStr]) -> Result<Vec<u8>, String> {
    let ticket = st.cancel.load(Ordering::SeqCst);
    let mut cmd = Command::new(program);
    cmd.args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    // markitdown escribe en la codificación de la consola si no se le pide UTF-8.
    cmd.env("PYTHONIOENCODING", "utf-8").env("PYTHONUTF8", "1");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let mut child = cmd.spawn().map_err(|e| format!("No pude iniciar {program}: {e}"))?;
    let mut out = child.stdout.take().unwrap();
    let mut err = child.stderr.take().unwrap();
    let reader = std::thread::spawn(move || { let mut b = Vec::new(); let _ = out.read_to_end(&mut b); b });
    let err_reader = std::thread::spawn(move || { let mut b = Vec::new(); let _ = err.read_to_end(&mut b); b });
    let start = Instant::now();
    let status = loop {
        if let Some(s) = child.try_wait().map_err(|e| e.to_string())? { break s; }
        if st.cancel.load(Ordering::SeqCst) != ticket {
            let _ = child.kill();
            let _ = child.wait();
            return Err("Cancelado.".into());
        }
        if start.elapsed() > TIMEOUT {
            let _ = child.kill();
            let _ = child.wait();
            return Err("Tardó más de 30 minutos y lo detuve.".into());
        }
        std::thread::sleep(Duration::from_millis(150));
    };
    let stdout = reader.join().unwrap_or_default();
    let stderr = err_reader.join().unwrap_or_default();
    if !status.success() {
        let msg = String::from_utf8_lossy(&stderr);
        let last = msg.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("").trim();
        return Err(if last.is_empty() { "La herramienta terminó con error.".into() } else { last.chars().take(300).collect() });
    }
    Ok(stdout)
}

/// markitdown o pdftotext → Markdown/texto (UTF-8).
#[tauri::command]
pub async fn convert_external<R: Runtime>(app: AppHandle<R>, path: String, engine: String) -> Result<String, String> {
    let src = PathBuf::from(&path);
    allowed(&app, &src)?;
    tauri::async_runtime::spawn_blocking(move || {
        let st = app.state::<ConvertState>();
        let t = tools(&app, &st);
        let out = match engine.as_str() {
            "markitdown" => run(&st, t.markitdown.as_deref().ok_or("No encontré markitdown.")?, &[src.as_os_str()])?,
            "pdftotext" => {
                let prog = t.pdftotext.ok_or("No encontré pdftotext.")?;
                run(&st, &prog, &["-enc".as_ref(), "UTF-8".as_ref(), src.as_os_str(), "-".as_ref()])?
            }
            _ => return Err("Motor desconocido.".into()),
        };
        Ok(String::from_utf8_lossy(&out).into_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Calibre (.mobi/.azw3 → .epub) o LibreOffice (.doc → .docx), en una carpeta temporal propia.
/// Devuelve los bytes crudos del archivo resultante.
#[tauri::command]
pub async fn to_readable<R: Runtime>(app: AppHandle<R>, path: String, engine: String) -> Result<Response, String> {
    let src = PathBuf::from(&path);
    allowed(&app, &src)?;
    tauri::async_runtime::spawn_blocking(move || {
        let st = app.state::<ConvertState>();
        let t = tools(&app, &st);
        let tmp = std::env::temp_dir().join(format!("rsvp-{}-{}", std::process::id(), rand_seed()));
        std::fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;
        let stem = src.file_stem().unwrap_or_default().to_os_string();
        let result = (|| {
            let out = match engine.as_str() {
                "calibre" => {
                    let dst = tmp.join(&stem).with_extension("epub");
                    run(&st, t.calibre.as_deref().ok_or("Para este formato hace falta Calibre.")?, &[src.as_os_str(), dst.as_os_str()])?;
                    dst
                }
                "libreoffice" => {
                    let prog = t.libreoffice.ok_or("Para .doc hace falta LibreOffice.")?;
                    run(&st, &prog, &["--headless".as_ref(), "--convert-to".as_ref(), "docx".as_ref(), "--outdir".as_ref(), tmp.as_os_str(), src.as_os_str()])?;
                    tmp.join(&stem).with_extension("docx")
                }
                _ => return Err("Motor desconocido.".into()),
            };
            std::fs::read(&out).map_err(|_| "La conversión no produjo archivo.".to_string())
        })();
        let _ = std::fs::remove_dir_all(&tmp); // solo la carpeta temporal que creamos
        result.map(Response::new)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn rand_seed() -> u128 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0)
}

#[tauri::command]
pub fn cancel_external(st: State<'_, ConvertState>) {
    st.cancel.fetch_add(1, Ordering::SeqCst);
}

fn clean_name(name: &str) -> Result<&str, String> {
    if name.is_empty() || name.contains(['/', '\\', ':']) || name.starts_with('.') {
        return Err("Nombre de archivo no válido.".into());
    }
    Ok(name)
}

/// Escribe un .md en la carpeta de destino elegida. No sobrescribe.
#[tauri::command]
pub fn write_text<R: Runtime>(app: AppHandle<R>, dir: String, name: String, text: String) -> Result<&'static str, String> {
    let dir = PathBuf::from(dir);
    let file = dir.join(clean_name(&name)?);
    allowed(&app, &file)?;
    if file.exists() { return Ok("exists"); }
    std::fs::write(&file, text).map_err(|e| format!("No pude escribir {name}: {e}"))?;
    Ok("written")
}

/// Guarda bytes crudos en la ruta que el usuario eligió en el diálogo «Guardar como».
#[tauri::command]
pub fn save_file<R: Runtime>(app: AppHandle<R>, request: Request<'_>) -> Result<(), String> {
    let path = request.headers().get("path").and_then(|v| v.to_str().ok()).ok_or("Falta la ruta.")?;
    let path = PathBuf::from(percent_decode(path));
    allowed(&app, &path)?;
    let InvokeBody::Raw(data) = request.body() else { return Err("Se esperaban bytes.".into()) };
    std::fs::write(&path, data).map_err(|e| format!("No pude guardar: {e}"))
}

fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) { out.push(v); i += 3; continue; }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}
