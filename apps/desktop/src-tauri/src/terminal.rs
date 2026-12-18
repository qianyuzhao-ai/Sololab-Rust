use crate::commands::DesktopHostState;
use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use std::{
    collections::HashMap,
    io::{Read, Write},
    path::PathBuf,
    sync::{Arc, Mutex},
    thread,
};
use tauri::{ipc::Response, State};
use tokio::sync::{mpsc, Mutex as AsyncMutex};

#[derive(Default)]
pub struct Terminals(Mutex<HashMap<String, Session>>);

struct Session {
    master: Box<dyn MasterPty + Send>,
    child: Box<dyn Child + Send + Sync>,
    input: mpsc::Sender<String>,
    output: Arc<AsyncMutex<mpsc::Receiver<Vec<u8>>>>,
}

fn size(cols: u16, rows: u16) -> PtySize {
    PtySize {
        cols: cols.max(2),
        rows: rows.max(1),
        ..Default::default()
    }
}

impl Session {
    fn spawn(command: CommandBuilder, size: PtySize) -> Result<Self, String> {
        let pair = native_pty_system()
            .openpty(size)
            .map_err(|e| e.to_string())?;
        let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
        let mut writer = pair.master.take_writer().map_err(|e| e.to_string())?;
        let child = pair
            .slave
            .spawn_command(command)
            .map_err(|e| e.to_string())?;
        drop(pair.slave);

        // Bound both queues so a fast producer or a large paste cannot stall other tabs.
        let (tx, output) = mpsc::channel(16);
        let (input, mut rx) = mpsc::channel::<String>(32);
        let session = Self {
            master: pair.master,
            child,
            input,
            output: Arc::new(AsyncMutex::new(output)),
        };
        thread::Builder::new()
            .name("pty-output".into())
            .spawn(move || {
                let mut buf = [0; 16384];
                loop {
                    match reader.read(&mut buf) {
                        Ok(0) => break,
                        Ok(n) => {
                            if tx.blocking_send(buf[..n].to_vec()).is_err() {
                                break;
                            }
                        }
                        Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
                        Err(_) => break,
                    }
                }
            })
            .map_err(|e| e.to_string())?;
        thread::Builder::new()
            .name("pty-input".into())
            .spawn(move || {
                while let Some(data) = rx.blocking_recv() {
                    if writer.write_all(data.as_bytes()).is_err() {
                        break;
                    }
                }
            })
            .map_err(|e| e.to_string())?;
        Ok(session)
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        if matches!(self.child.try_wait(), Ok(Some(_))) {
            return;
        }
        #[cfg(unix)]
        if let Some(group) = self.master.process_group_leader() {
            use nix::{
                sys::signal::{killpg, Signal},
                unistd::Pid,
            };
            let _ = killpg(Pid::from_raw(group), Signal::SIGHUP);
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl Terminals {
    fn with<T>(&self, id: &str, f: impl FnOnce(&Session) -> T) -> Result<T, String> {
        self.0
            .lock()
            .unwrap()
            .get(id)
            .map(f)
            .ok_or_else(|| "终端会话已结束".into())
    }

    pub fn close_all(&self) {
        let sessions = std::mem::take(&mut *self.0.lock().unwrap());
        drop(sessions);
    }
}

#[tauri::command]
pub fn open_terminal(
    state: State<'_, DesktopHostState>,
    terminals: State<'_, Terminals>,
    workspace_id: Option<String>,
    cols: u16,
    rows: u16,
) -> Result<String, String> {
    let (cwd, workspace_root, security_env) = {
        let store = state.store.lock().map_err(|_| "无法读取项目")?;
        let sec = store.browser_security_env();
        let (cwd, ws_root) = match workspace_id {
            Some(id) => {
                let root = store
                    .list_workspaces()
                    .into_iter()
                    .find(|w| w.id == id)
                    .ok_or("项目已被移除")?
                    .root_path;
                (PathBuf::from(&root), Some(root))
            }
            None => (dirs::home_dir().ok_or("无法找到主目录")?, None),
        };
        (cwd, ws_root, sec)
    };
    if !cwd.is_dir() {
        return Err("终端工作目录不存在".into());
    }
    let mut command = CommandBuilder::new_default_prog();
    command.cwd(&cwd);
    command.env("PWD", &cwd);
    command.env("TERM", "xterm-256color");
    command.env("COLORTERM", "truecolor");
    for (k, v) in security_env {
        command.env(k, v);
    }
    command.env(
        sololab_env::browser::AGENT_BROWSER_SESSION_ENV,
        sololab_env::browser::workspace_browser_session(workspace_root.as_deref()),
    );
    command.env(sololab_env::browser::AGENT_BROWSER_HEADED_ENV, "0");
    command.env(
        sololab_env::browser::AGENT_BROWSER_ARGS_ENV,
        sololab_env::browser::STREAM_RETINA_ARGS,
    );
    command.env(
        "AGENT_BROWSER_STREAM_QUALITY",
        sololab_env::browser::STREAM_QUALITY,
    );
    command.env(
        "AGENT_BROWSER_STREAM_MAX_WIDTH",
        sololab_env::browser::STREAM_MAX_WIDTH,
    );
    command.env(
        "AGENT_BROWSER_STREAM_MAX_HEIGHT",
        sololab_env::browser::STREAM_MAX_HEIGHT,
    );
    let session = Session::spawn(command, size(cols, rows))?;
    let id = uuid::Uuid::new_v4().to_string();
    terminals.0.lock().unwrap().insert(id.clone(), session);
    Ok(id)
}

#[tauri::command]
pub async fn read_terminal(
    terminals: State<'_, Terminals>,
    id: String,
) -> Result<Response, String> {
    let output = terminals.with(&id, |s| s.output.clone())?;
    let mut rx = output.lock().await;
    let mut data = rx.recv().await.unwrap_or_default();
    while data.len() < 65536 {
        let Ok(chunk) = rx.try_recv() else { break };
        data.extend(chunk);
    }
    Ok(Response::new(data))
}

#[tauri::command]
pub async fn write_terminal(
    terminals: State<'_, Terminals>,
    id: String,
    data: String,
) -> Result<(), String> {
    terminals
        .with(&id, |s| s.input.clone())?
        .send(data)
        .await
        .map_err(|_| "无法写入终端".into())
}

#[tauri::command]
pub fn resize_terminal(
    terminals: State<'_, Terminals>,
    id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    terminals
        .with(&id, |s| s.master.resize(size(cols, rows)))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn close_terminal(terminals: State<'_, Terminals>, id: String) -> Result<(), String> {
    let session = terminals.0.lock().unwrap().remove(&id);
    drop(session);
    Ok(())
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use tokio::time::{timeout, Duration};

    fn shell() -> Session {
        let mut cmd = CommandBuilder::new("/bin/sh");
        cmd.arg("-i");
        cmd.env("ENV", "/dev/null");
        cmd.env("PS1", "test# ");
        cmd.env("PWD", "/");
        cmd.cwd("/");
        Session::spawn(cmd, size(80, 24)).unwrap()
    }

    async fn expect(session: &Session, command: &str, marker: &str) {
        session.input.send(command.into()).await.unwrap();
        let mut output = String::new();
        let mut rx = session.output.lock().await;
        let found = timeout(Duration::from_secs(5), async {
            while let Some(chunk) = rx.recv().await {
                output.push_str(&String::from_utf8_lossy(&chunk));
                if output.contains(marker) {
                    return true;
                }
            }
            false
        })
        .await;
        assert!(
            matches!(found, Ok(true)),
            "missing {marker:?} in {output:?}"
        );
    }

    #[tokio::test]
    async fn independent_shells_keep_input_directory_and_size() {
        let a = shell();
        let b = shell();
        a.master.resize(size(96, 31)).unwrap();
        expect(&a, "cd /tmp; value=first; stty size\r", "31 96").await;
        expect(&b, "value=second; stty size\r", "24 80").await;
        expect(&a, "echo result:$value:$PWD\r", "result:first:/tmp").await;
        drop(a);
        expect(&b, "echo result:$value:$PWD\r", "result:second:/").await;
    }

    #[tokio::test]
    async fn interrupt_returns_to_interactive_shell_and_exit_ends_output() {
        let session = shell();
        expect(&session, "echo run''ning; sleep 30\r", "running").await;
        expect(&session, "\x03", "# ").await;
        session.input.send("exit\r".into()).await.unwrap();
        let mut rx = session.output.lock().await;
        timeout(Duration::from_secs(5), async {
            while rx.recv().await.is_some() {}
        })
        .await
        .unwrap();
    }
}
