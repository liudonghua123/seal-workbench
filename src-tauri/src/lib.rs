mod commands;
mod smp;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            commands::get_config,
            commands::list_seals,
            commands::sign_document,
            commands::verify_message,
            commands::verify_pdf,
            commands::open_path,
            commands::take_api_logs_command,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
