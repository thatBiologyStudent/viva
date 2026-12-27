mod acp;
mod sync;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_http::init())
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_fs::init())
    .plugin(tauri_plugin_opener::init())
    .manage(sync::SyncServerState::default())
    .manage(acp::VibeState::default())
    .invoke_handler(tauri::generate_handler![
      sync::sync_server_start,
      sync::sync_server_stop,
      sync::sync_server_port,
      sync::sync_respond,
      sync::sync_local_addresses,
      acp::vibe_find,
      acp::vibe_start,
      acp::vibe_send,
      acp::vibe_stop
    ])
    .build(tauri::generate_context!())
    .expect("error while building tauri application")
    .run(|app, event| {
      if let tauri::RunEvent::Exit = event {
        acp::stop_all(app);
      }
    });
}
