//! Runs Mistral Vibe's `vibe-acp` and passes its lines to the webview, which speaks the protocol
//! (src/services/grading/acp.ts). Only this one program can be started. Desktop only: on a phone
//! `vibe_find` finds nothing and the rest reports an error.

use serde::Serialize;
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU32, Ordering};
use tauri::{AppHandle, Emitter, Manager, State};

struct Run {
  child: Child,
  stdin: ChildStdin,
}

#[derive(Default)]
pub struct VibeState {
  next: AtomicU32,
  runs: Mutex<HashMap<u32, Run>>,
}

#[derive(Serialize, Clone)]
struct VibeEvent {
  run: u32,
  #[serde(skip_serializing_if = "Option::is_none")]
  line: Option<String>,
  #[serde(skip_serializing_if = "Option::is_none")]
  exit: Option<String>,
}

#[derive(Serialize)]
pub struct Started {
  run: u32,
  cwd: String,
}

/// Apps opened from Finder or the Dock do not see the terminal's PATH, so the usual install
/// folders are searched as well.
fn find() -> Option<PathBuf> {
  if cfg!(mobile) {
    return None;
  }
  let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from);
  let mut dirs: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
  if let Some(home) = home {
    dirs.push(home.join(".local").join("bin"));
    dirs.push(home.join(".cargo").join("bin"));
  }
  if cfg!(not(windows)) {
    dirs.push("/opt/homebrew/bin".into());
    dirs.push("/usr/local/bin".into());
  }
  let name = if cfg!(windows) { "vibe-acp.exe" } else { "vibe-acp" };
  dirs.into_iter().filter(|d| d.is_absolute()).map(|d| d.join(name)).find(|p| p.is_file())
}

#[tauri::command]
pub fn vibe_find() -> Option<String> {
  find().map(|p| p.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn vibe_start(app: AppHandle, state: State<'_, VibeState>) -> Result<Started, String> {
  let program = find().ok_or("Vibe is not installed on this computer.")?;
  // An empty folder of our own: grading must not see any files.
  let cwd = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("vibe-empty");
  std::fs::create_dir_all(&cwd).map_err(|e| e.to_string())?;

  let mut command = Command::new(&program);
  command.current_dir(&cwd).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
  // Vibe may start helpers that sit next to it.
  if let Some(dir) = program.parent() {
    let mut paths = vec![dir.to_path_buf()];
    paths.extend(std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect::<Vec<_>>()).unwrap_or_default());
    if let Ok(joined) = std::env::join_paths(paths) {
      command.env("PATH", joined);
    }
  }
  #[cfg(windows)]
  {
    use std::os::windows::process::CommandExt;
    command.creation_flags(0x0800_0000); // no console window
  }
  let mut child = command.spawn().map_err(|e| format!("Could not start Vibe: {e}"))?;
  let stdin = child.stdin.take().ok_or("Vibe has no input")?;
  let stdout = child.stdout.take().ok_or("Vibe has no output")?;

  let run = state.next.fetch_add(1, Ordering::SeqCst);
  state.runs.lock().map_err(|e| e.to_string())?.insert(run, Run { child, stdin });
  std::thread::spawn(move || {
    // Split on "\n" only and tolerate broken UTF-8, so one odd line does not end the session.
    let mut reader = BufReader::new(stdout);
    let mut buf = Vec::new();
    while matches!(reader.read_until(b'\n', &mut buf), Ok(n) if n > 0) {
      let line = String::from_utf8_lossy(&buf).trim_end().to_string();
      buf.clear();
      if !line.is_empty() {
        let _ = app.emit("viva-vibe", VibeEvent { run, line: Some(line), exit: None });
      }
    }
    if let Some(r) = app.state::<VibeState>().runs.lock().ok().and_then(|mut m| m.remove(&run)) {
      end(r);
    }
    let _ = app.emit("viva-vibe", VibeEvent { run, line: None, exit: Some("Vibe stopped unexpectedly.".into()) });
  });
  Ok(Started { run, cwd: cwd.to_string_lossy().into_owned() })
}

#[tauri::command]
pub fn vibe_send(state: State<'_, VibeState>, run: u32, line: String) -> Result<(), String> {
  let mut runs = state.runs.lock().map_err(|e| e.to_string())?;
  let r = runs.get_mut(&run).ok_or("Vibe is not running.")?;
  r.stdin.write_all(format!("{line}\n").as_bytes()).and_then(|_| r.stdin.flush()).map_err(|e| e.to_string())
}

fn end(mut r: Run) {
  drop(r.stdin); // Vibe quits when its input closes
  let _ = r.child.kill();
  let _ = r.child.wait();
}

#[tauri::command]
pub fn vibe_stop(state: State<'_, VibeState>, run: u32) {
  if let Some(r) = state.runs.lock().ok().and_then(|mut m| m.remove(&run)) {
    end(r);
  }
}

pub fn stop_all(app: &AppHandle) {
  if let Ok(mut runs) = app.state::<VibeState>().runs.lock() {
    runs.drain().for_each(|(_, r)| end(r));
  }
}
