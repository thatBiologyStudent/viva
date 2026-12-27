mod acp;
mod sync;

/// Start again, into the version the updater has just put in place.
#[tauri::command]
fn restart(app: tauri::AppHandle) {
  app.request_restart();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let builder = tauri::Builder::default();
  #[cfg(desktop)]
  let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
  builder
    .plugin(tauri_plugin_http::init())
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_fs::init())
    .plugin(tauri_plugin_opener::init())
    .manage(sync::SyncServerState::default())
    .manage(acp::VibeState::default())
    .invoke_handler(tauri::generate_handler![
      restart,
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
