//! Managed ACP `terminal/*` subprocess pool (`create`, `output`, `wait_for_exit`, `kill`, `release`).

use sololab_protocol::{
    CreateTerminalParams, CreateTerminalResult, RpcError, TerminalExitStatus, TerminalOutputResult,
    WorkbenchEvent,
};
use std::collections::HashMap;
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::io::{AsyncRead, AsyncReadExt};
use tokio::process::Command;
use tokio::sync::{broadcast, mpsc, watch};
use uuid::Uuid;

const DEFAULT_OUTPUT_BYTE_LIMIT: usize = 256 * 1024; // 256 KiB

#[cfg(unix)]
async fn kill_group(group: Option<u32>) {
    if let Some(pid) = group {
        use nix::sys::signal::{killpg, Signal};
        #[cfg(target_os = "macos")]
        let _ = tokio::task::spawn_blocking(move || crate::services::stop_nested_groups(pid)).await;
        let _ = killpg(nix::unistd::Pid::from_raw(pid as i32), Signal::SIGKILL);
    }
}

struct TerminalBuffer {
    output: String,
    truncated: bool,
    byte_limit: usize,
}

impl TerminalBuffer {
    fn new(byte_limit: usize) -> Self {
        Self {
            output: String::new(),
            truncated: false,
            byte_limit: byte_limit.max(64),
        }
    }

    /// Appends UTF-8 text and truncates from the beginning on a valid UTF-8 character boundary
    /// when exceeding `byte_limit` (per ACP v1 specification).
    fn push_str(&mut self, chunk: &str) {
        if chunk.is_empty() {
            return;
        }
        self.output.push_str(chunk);
        if self.output.len() > self.byte_limit {
            self.truncated = true;
            let excess = self.output.len() - self.byte_limit;
            let mut cut = excess;
            while cut < self.output.len() && !self.output.is_char_boundary(cut) {
                cut += 1;
            }
            self.output.drain(..cut);
        }
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunningProcess {
    pub id: String,
    pub command: String,
    pub elapsed_seconds: u64,
    pub output: Option<String>,
    pub url: Option<String>,
}

struct ManagedTerminalEntry {
    started: std::time::Instant,
    workbench_session_id: String,
    command_display: String,
    buffer: Arc<Mutex<TerminalBuffer>>,
    exit_rx: watch::Receiver<Option<TerminalExitStatus>>,
    kill_tx: Mutex<Option<mpsc::UnboundedSender<()>>>,
}

#[derive(Default)]
pub struct ManagedTerminalPool {
    terminals: Mutex<HashMap<String, Arc<ManagedTerminalEntry>>>,
    session_envs: Mutex<HashMap<String, HashMap<String, String>>>,
    inherited_env: HashMap<String, String>,
}

impl ManagedTerminalPool {
    pub fn new(inherited_env: HashMap<String, String>) -> Self {
        Self {
            terminals: Mutex::new(HashMap::new()),
            session_envs: Mutex::new(HashMap::new()),
            inherited_env,
        }
    }

    pub fn set_session_env(&self, workbench_session_id: &str, env: HashMap<String, String>) {
        if let Ok(mut map) = self.session_envs.lock() {
            map.insert(workbench_session_id.to_string(), env);
        }
    }

    pub async fn create_terminal(
        &self,
        workbench_session_id: &str,
        default_cwd: &PathBuf,
        params: CreateTerminalParams,
        event_tx: &broadcast::Sender<WorkbenchEvent>,
    ) -> Result<CreateTerminalResult, RpcError> {
        let terminal_id = format!("term-{}", Uuid::new_v4());
        let byte_limit = params
            .output_byte_limit
            .unwrap_or(DEFAULT_OUTPUT_BYTE_LIMIT);
        let cwd = params.cwd.unwrap_or_else(|| default_cwd.clone());

        let mut cmd = Command::new(&params.command);
        cmd.args(&params.args)
            .current_dir(&cwd)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);

        if !self.inherited_env.is_empty() {
            cmd.envs(&self.inherited_env);
        }
        let session_env = self
            .session_envs
            .lock()
            .ok()
            .and_then(|map| map.get(workbench_session_id).cloned());
        if let Some(env) = session_env {
            cmd.envs(&env);
        }
        for pair in &params.env {
            cmd.env(&pair.name, &pair.value);
        }

        // Keep the shell, package manager and its server in a private group.
        #[cfg(unix)]
        cmd.process_group(0);
        let mut child = cmd.spawn().map_err(|e| {
            RpcError::internal(format!(
                "Failed to spawn terminal command `{}`: {e}",
                params.command
            ))
        })?;

        let stdout = child.stdout.take();
        let stderr = child.stderr.take();

        let command_display = if params.args.is_empty() {
            params.command.clone()
        } else {
            format!("{} {}", params.command, params.args.join(" "))
        };

        let buffer = Arc::new(Mutex::new(TerminalBuffer::new(byte_limit)));
        let (exit_tx, exit_rx) = watch::channel::<Option<TerminalExitStatus>>(None);
        let (kill_tx, mut kill_rx) = mpsc::unbounded_channel::<()>();

        let out_reader = stdout.map(|s| {
            spawn_stream_collector(
                s,
                Arc::clone(&buffer),
                workbench_session_id.to_string(),
                terminal_id.clone(),
                command_display.clone(),
                event_tx.clone(),
            )
        });
        let err_reader = stderr.map(|s| {
            spawn_stream_collector(
                s,
                Arc::clone(&buffer),
                workbench_session_id.to_string(),
                terminal_id.clone(),
                command_display.clone(),
                event_tx.clone(),
            )
        });

        let waiter_buffer = Arc::clone(&buffer);
        let waiter_session_id = workbench_session_id.to_string();
        let waiter_term_id = terminal_id.clone();
        let waiter_cmd = command_display.clone();
        let waiter_events = event_tx.clone();

        tokio::spawn(async move {
            // A shell can exit before its background job closes the pipes. Keep
            // the stop receiver active until both the child and readers finish.
            #[cfg(unix)]
            let group = child.id();
            let readers = async move {
                if let Some(h) = out_reader {
                    let _ = h.await;
                }
                if let Some(h) = err_reader {
                    let _ = h.await;
                }
            };
            tokio::pin!(readers);
            let mut stopped = false;
            let status_res = tokio::select! {
                res = child.wait() => res,
                _ = kill_rx.recv() => {
                    stopped = true;
                    #[cfg(unix)]
                    kill_group(group).await;
                    let _ = child.start_kill();
                    child.wait().await
                }
            };
            tokio::select! {
                biased;
                _ = &mut readers => {},
                _ = kill_rx.recv(), if !stopped => {
                    #[cfg(unix)]
                    kill_group(group).await;
                    readers.await;
                }
            }

            let exit_status = match status_res {
                Ok(status) => {
                    #[cfg(unix)]
                    let signal = {
                        use std::os::unix::process::ExitStatusExt;
                        status.signal().map(|sig| format!("SIG({sig})"))
                    };
                    #[cfg(not(unix))]
                    let signal = None;

                    TerminalExitStatus {
                        exit_code: status.code().and_then(|c| u32::try_from(c).ok()),
                        signal,
                    }
                }
                Err(_) => TerminalExitStatus {
                    exit_code: None,
                    signal: Some("WAIT_ERROR".to_string()),
                },
            };

            let snapshot = waiter_buffer
                .lock()
                .map(|b| b.output.clone())
                .unwrap_or_default();

            let _ = exit_tx.send(Some(exit_status.clone()));
            let _ = waiter_events.send(WorkbenchEvent::TerminalOutputUpdated {
                session_id: waiter_session_id,
                terminal_id: waiter_term_id,
                command: waiter_cmd,
                output: snapshot,
                exit_status: Some(exit_status),
            });
        });

        let entry = Arc::new(ManagedTerminalEntry {
            started: std::time::Instant::now(),
            workbench_session_id: workbench_session_id.to_string(),
            command_display,
            buffer,
            exit_rx,
            kill_tx: Mutex::new(Some(kill_tx)),
        });

        if let Ok(mut map) = self.terminals.lock() {
            map.insert(terminal_id.clone(), entry);
        }

        Ok(CreateTerminalResult { terminal_id })
    }

    pub(crate) fn running(&self, sessions: &[String]) -> Vec<RunningProcess> {
        let entries = self.terminals.lock().unwrap();
        entries
            .iter()
            .filter_map(|(id, entry)| {
                if !sessions.contains(&entry.workbench_session_id)
                    || entry.exit_rx.borrow().is_some()
                {
                    return None;
                }
                let output = entry.buffer.lock().ok().map(|buffer| {
                    let text = &buffer.output;
                    let mut offset = text.len().saturating_sub(8192);
                    while !text.is_char_boundary(offset) {
                        offset += 1;
                    }
                    text[offset..].to_owned()
                });
                Some(RunningProcess {
                    id: id.clone(),
                    command: entry.command_display.clone(),
                    elapsed_seconds: entry.started.elapsed().as_secs(),
                    output,
                    url: None,
                })
            })
            .collect()
    }

    pub(crate) async fn stop_running(&self, sessions: &[String], id: &str) -> Result<(), String> {
        let entry = self.get_entry(id).map_err(|_| "进程已结束")?;
        if !sessions.contains(&entry.workbench_session_id) {
            return Err("进程不属于当前项目".into());
        }
        let mut exit = entry.exit_rx.clone();
        self.kill_terminal(id).map_err(|_| "无法停止进程")?;
        tokio::time::timeout(
            std::time::Duration::from_secs(5),
            exit.wait_for(Option::is_some),
        )
        .await
        .map_err(|_| "等待进程退出超时")?
        .map_err(|_| "无法确认进程状态")?;
        Ok(())
    }

    pub fn terminal_output(&self, terminal_id: &str) -> Result<TerminalOutputResult, RpcError> {
        let entry = self.get_entry(terminal_id)?;
        let (output, truncated) = entry
            .buffer
            .lock()
            .map(|b| (b.output.clone(), b.truncated))
            .map_err(|_| RpcError::internal("Terminal buffer lock poisoned"))?;
        let exit_status = entry.exit_rx.borrow().clone();

        Ok(TerminalOutputResult {
            output,
            truncated,
            exit_status,
        })
    }

    pub async fn wait_for_exit(&self, terminal_id: &str) -> Result<TerminalExitStatus, RpcError> {
        let mut rx = {
            let entry = self.get_entry(terminal_id)?;
            entry.exit_rx.clone()
        };

        loop {
            if let Some(status) = rx.borrow().clone() {
                return Ok(status);
            }
            if rx.changed().await.is_err() {
                return Ok(rx.borrow().clone().unwrap_or_default());
            }
        }
    }

    pub fn kill_terminal(&self, terminal_id: &str) -> Result<(), RpcError> {
        let entry = self.get_entry(terminal_id)?;
        if let Ok(mut guard) = entry.kill_tx.lock() {
            if let Some(tx) = guard.take() {
                let _ = tx.send(());
            }
        }
        Ok(())
    }

    pub fn release_terminal(&self, terminal_id: &str) -> Result<(), RpcError> {
        let removed = self
            .terminals
            .lock()
            .ok()
            .and_then(|mut map| map.remove(terminal_id));
        if let Some(entry) = removed {
            if let Ok(mut guard) = entry.kill_tx.lock() {
                if let Some(tx) = guard.take() {
                    let _ = tx.send(());
                }
            }

            Ok(())
        } else {
            Err(RpcError::invalid_params(format!(
                "Unknown terminalId `{terminal_id}`"
            )))
        }
    }

    pub fn shutdown_session(&self, workbench_session_id: &str) {
        if let Ok(mut envs) = self.session_envs.lock() {
            envs.remove(workbench_session_id);
        }
        if let Ok(mut map) = self.terminals.lock() {
            let ids: Vec<String> = map
                .iter()
                .filter(|(_, e)| e.workbench_session_id == workbench_session_id)
                .map(|(id, _)| id.clone())
                .collect();

            for id in ids {
                if let Some(entry) = map.remove(&id) {
                    if let Ok(mut guard) = entry.kill_tx.lock() {
                        if let Some(tx) = guard.take() {
                            let _ = tx.send(());
                        }
                    }
                }
            }
        }
    }

    fn get_entry(&self, terminal_id: &str) -> Result<Arc<ManagedTerminalEntry>, RpcError> {
        self.terminals
            .lock()
            .ok()
            .and_then(|map| map.get(terminal_id).cloned())
            .ok_or_else(|| RpcError::invalid_params(format!("Unknown terminalId `{terminal_id}`")))
    }
}

const TERMINAL_EMIT_INTERVAL: Duration = Duration::from_millis(50);

fn spawn_stream_collector<R>(
    mut reader: R,
    buffer: Arc<Mutex<TerminalBuffer>>,
    session_id: String,
    terminal_id: String,
    command_display: String,
    event_tx: broadcast::Sender<WorkbenchEvent>,
) -> tokio::task::JoinHandle<()>
where
    R: AsyncRead + Unpin + Send + 'static,
{
    tokio::spawn(async move {
        let mut raw = [0u8; 4096];
        let mut dirty = false;
        let mut last_emit: Option<tokio::time::Instant> = None;

        let emit_snapshot =
            |buffer: &Arc<Mutex<TerminalBuffer>>,
             session_id: &str,
             terminal_id: &str,
             command_display: &str,
             event_tx: &broadcast::Sender<WorkbenchEvent>| {
                let snapshot = buffer.lock().ok().map(|guard| guard.output.clone());
                if let Some(output) = snapshot {
                    let _ = event_tx.send(WorkbenchEvent::TerminalOutputUpdated {
                        session_id: session_id.to_owned(),
                        terminal_id: terminal_id.to_owned(),
                        command: command_display.to_owned(),
                        output,
                        exit_status: None,
                    });
                }
            };

        loop {
            let sleep_fut = async {
                if dirty {
                    let next = last_emit
                        .map(|ts| ts + TERMINAL_EMIT_INTERVAL)
                        .unwrap_or_else(tokio::time::Instant::now);
                    tokio::time::sleep_until(next).await;
                } else {
                    std::future::pending::<()>().await;
                }
            };

            tokio::select! {
                biased;
                read_res = reader.read(&mut raw) => {
                    match read_res {
                        Ok(0) | Err(_) => {
                            if dirty {
                                emit_snapshot(&buffer, &session_id, &terminal_id, &command_display, &event_tx);
                            }
                            break;
                        }
                        Ok(n) => {
                            let chunk = String::from_utf8_lossy(&raw[..n]);
                            if let Ok(mut guard) = buffer.lock() {
                                guard.push_str(&chunk);
                            }
                            let now = tokio::time::Instant::now();
                            let due = last_emit
                                .map(|ts| now.duration_since(ts) >= TERMINAL_EMIT_INTERVAL)
                                .unwrap_or(true);
                            if due {
                                emit_snapshot(&buffer, &session_id, &terminal_id, &command_display, &event_tx);
                                last_emit = Some(now);
                                dirty = false;
                            } else {
                                dirty = true;
                            }
                        }
                    }
                }
                _ = sleep_fut => {
                    emit_snapshot(&buffer, &session_id, &terminal_id, &command_display, &event_tx);
                    last_emit = Some(tokio::time::Instant::now());
                    dirty = false;
                }
            }
        }
    })
}

#[cfg(all(test, unix))]
mod process_tests {
    use super::*;

    #[tokio::test]
    async fn stop_is_scoped_and_reaps_shell_and_child_holding_output_open() {
        let pool = ManagedTerminalPool::default();
        let (events, _) = broadcast::channel(8);
        let params = serde_json::from_value(serde_json::json!({
            "sessionId":"agent", "command":"/bin/sh",
            "args":["-c","sleep 30 & echo ready; wait"]
        }))
        .unwrap();
        let id = pool
            .create_terminal("one", &std::env::temp_dir(), params, &events)
            .await
            .unwrap()
            .terminal_id;
        let sessions = ["one".to_owned()];
        for _ in 0..100 {
            if pool.terminal_output(&id).unwrap().output.contains("ready") {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
        assert!(pool.running(&[]).is_empty());
        assert!(pool.stop_running(&[], &id).await.is_err());
        assert!(pool.running(&sessions)[0]
            .output
            .as_ref()
            .unwrap()
            .contains("ready"));
        pool.stop_running(&sessions, &id).await.unwrap();
        assert!(pool.running(&sessions).is_empty());
    }
}
