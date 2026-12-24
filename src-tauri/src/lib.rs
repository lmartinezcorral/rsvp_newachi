// Registro de plugins y de los comandos de conversión local; el resto vive en el frontend compartido (07 §4).
mod convert;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        // Recuerda entre sesiones el acceso a lo que el usuario eligió o soltó (RF-27), sin abrir el disco entero.
        .plugin(tauri_plugin_persisted_scope::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(convert::ConvertState::default())
        .invoke_handler(tauri::generate_handler![
            convert::tools_info,
            convert::set_tool,
            convert::convert_external,
            convert::to_readable,
            convert::cancel_external,
            convert::write_text,
            convert::save_file,
        ])
        .run(tauri::generate_context!())
        .expect("no se pudo iniciar RSVP");
}
