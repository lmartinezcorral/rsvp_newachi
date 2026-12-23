// Solo registro de plugins: la lógica vive en el frontend compartido con la web (07 §4).
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        // Recuerda entre sesiones el acceso a lo que el usuario eligió o soltó (RF-27), sin abrir el disco entero.
        .plugin(tauri_plugin_persisted_scope::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .run(tauri::generate_context!())
        .expect("no se pudo iniciar RSVP");
}
