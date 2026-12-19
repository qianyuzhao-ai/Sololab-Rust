//! Full-duplex stdio NDJSON JSON-RPC 2.0 transport with out-of-order notification
//! and bidirectional callback request multiplexing.

use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::Value;
use sololab_protocol::{InboundRpcMessage, RawRpcEnvelope, RpcError, RpcId};
use std::collections::HashMap;
use std::future::Future;
use std::pin::Pin;
use std::process::Stdio;
use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::{Arc, Mutex};
use thiserror::Error;
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::process::{Child, Command};
use tokio::sync::{mpsc, oneshot};

#[derive(Debug, Error)]
pub enum TransportError {
    #[error("failed to spawn ACP process `{program}`: {source}")]
    SpawnFailed {
        program: String,
        #[source]
        source: std::io::Error,
    },
    #[error("ACP transport write channel closed")]
    ChannelClosed,
    #[error("ACP stream closed before response arrived")]
    StreamClosed,
    #[error("serialization error: {0}")]
    Serialization(#[from] serde_json::Error),
    #[error("JSON-RPC error ({code}): {message}")]
    Rpc {
        code: i64,
        message: String,
        reason: Option<String>,
    },
    #[error("ACP request `{method}` timed out")]
    Timeout { method: String },
}

impl From<RpcError> for TransportError {
    fn from(err: RpcError) -> Self {
        Self::Rpc {
            reason: err
                .data
                .as_ref()
                .and_then(|data| data["reason"].as_str())
                .map(str::to_owned),
            code: err.code,
            message: err.message,
        }
    }
}

pub type BoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

/// Handles inbound Agent -> Client JSON-RPC requests (`session/request_permission`, `fs/*`, `terminal/*`).
pub trait InboundRequestHandler: Send + Sync + 'static {
    fn handle_request(&self, method: String, params: Option<Value>) -> BoxFuture<'static, Result<Value, RpcError>>;
}

impl<F, Fut> InboundRequestHandler for F
where
    F: Fn(String, Option<Value>) -> Fut + Send + Sync + 'static,
    Fut: Future<Output = Result<Value, RpcError>> + Send + 'static,
{
    fn handle_request(&self, method: String, params: Option<Value>) -> BoxFuture<'static, Result<Value, RpcError>> {
        Box::pin((self)(method, params))
    }
}

/// Handles inbound Agent -> Client JSON-RPC notifications (`session/update`, vendor notifications).
pub trait InboundNotificationHandler: Send + Sync + 'static {
    fn handle_notification(&self, method: String, params: Option<Value>);
}

impl<F> InboundNotificationHandler for F
where
    F: Fn(String, Option<Value>) + Send + Sync + 'static,
{
    fn handle_notification(&self, method: String, params: Option<Value>) {
        (self)(method, params)
    }
}

#[derive(Debug, Clone, Default)]
pub struct AcpTransportConfig {
    pub program: String,
    pub args: Vec<String>,
    pub cwd: Option<String>,
    pub env: HashMap<String, String>,
}

type PendingMap = Arc<Mutex<HashMap<RpcId, oneshot::Sender<Result<Value, RpcError>>>>>;

/// Stream-agnostic JSON-RPC 2.0 NDJSON duplex channel.
#[derive(Clone)]
pub struct AcpRpcChannel {
    next_id: Arc<AtomicI64>,
    writer_tx: mpsc::UnboundedSender<String>,
    pending: PendingMap,
}

impl AcpRpcChannel {
    pub fn from_streams<R, W, ReqH, NotifH>(
        reader: R,
        mut writer: W,
        request_handler: Arc<ReqH>,
        notification_handler: Arc<NotifH>,
    ) -> Self
    where
        R: AsyncRead + Unpin + Send + 'static,
        W: AsyncWrite + Unpin + Send + 'static,
        ReqH: InboundRequestHandler,
        NotifH: InboundNotificationHandler,
    {
        let (writer_tx, mut writer_rx) = mpsc::unbounded_channel::<String>();
        let pending: PendingMap = Arc::new(Mutex::new(HashMap::new()));

        // Dedicated writer task serializing outbound NDJSON frames atomically per line.
        tokio::spawn(async move {
            while let Some(mut line) = writer_rx.recv().await {
                if !line.ends_with('\n') {
                    line.push('\n');
                }
                if let Err(err) = writer.write_all(line.as_bytes()).await {
                    tracing::warn!("ACP stdin write failed: {err}");
                    break;
                }
                if let Err(err) = writer.flush().await {
                    tracing::warn!("ACP stdin flush failed: {err}");
                    break;
                }
            }
        });

        let pending_reader = Arc::clone(&pending);
        let callback_writer_tx = writer_tx.clone();

        // Dedicated reader task multiplexing Responses, Callback Requests, and Notifications.
        tokio::spawn(async move {
            let mut lines = BufReader::new(reader).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let trimmed = line.trim();
                if trimmed.is_empty() {
                    continue;
                }

                let envelope: RawRpcEnvelope = match serde_json::from_str(trimmed) {
                    Ok(env) => env,
                    Err(err) => {
                        tracing::debug!("Ignoring non-JSON-RPC line from ACP stdout: {err} ({trimmed})");
                        continue;
                    }
                };

                match envelope.classify() {
                    Some(InboundRpcMessage::Response { id, outcome }) => {
                        let waiter = pending_reader.lock().ok().and_then(|mut map| map.remove(&id));
                        if let Some(tx) = waiter {
                            let _ = tx.send(outcome);
                        } else {
                            tracing::debug!("Received response for unknown RpcId: {id:?}");
                        }
                    }
                    Some(InboundRpcMessage::Request { id, method, params }) => {
                        let handler = Arc::clone(&request_handler);
                        let reply_tx = callback_writer_tx.clone();
                        // Spawn callback handler independently so waiting for user permission
                        // never stalls subsequent stdout notifications or responses.
                        tokio::spawn(async move {
                            let reply_env = match handler.handle_request(method, params).await {
                                Ok(result) => RawRpcEnvelope::success_response(id, result),
                                Err(error) => RawRpcEnvelope::error_response(id, error),
                            };
                            if let Ok(serialized) = serde_json::to_string(&reply_env) {
                                let _ = reply_tx.send(serialized);
                            }
                        });
                    }
                    Some(InboundRpcMessage::Notification { method, params }) => {
                        notification_handler.handle_notification(method, params);
                    }
                    None => {
                        tracing::debug!("Unclassifiable JSON-RPC envelope ignored");
                    }
                }
            }

            // Drain any remaining pending requests on EOF so callers never hang.
            if let Ok(mut map) = pending_reader.lock() {
                for (_, tx) in map.drain() {
                    let _ = tx.send(Err(RpcError::internal("ACP agent process closed stdout")));
                }
            }
        });

        Self {
            next_id: Arc::new(AtomicI64::new(1)),
            writer_tx,
            pending,
        }
    }

    pub async fn request<P, R>(&self, method: &str, params: &P) -> Result<R, TransportError>
    where
        P: Serialize,
        R: DeserializeOwned,
    {
        let raw_params = serde_json::to_value(params)?;
        let raw_result = self.request_raw(method, Some(raw_params)).await?;
        Ok(serde_json::from_value(raw_result)?)
    }

    pub async fn request_raw(
        &self,
        method: &str,
        params: Option<Value>,
    ) -> Result<Value, TransportError> {
        let id = RpcId::Number(self.next_id.fetch_add(1, Ordering::Relaxed));
        let (tx, rx) = oneshot::channel();
        {
            let mut guard = self.pending.lock().expect("pending mutex poisoned");
            guard.insert(id.clone(), tx);
        }

        let envelope = RawRpcEnvelope::request(id.clone(), method, params);
        let encoded = serde_json::to_string(&envelope)?;
        if self.writer_tx.send(encoded).is_err() {
            let _ = self.pending.lock().map(|mut g| g.remove(&id));
            return Err(TransportError::ChannelClosed);
        }

        match rx.await {
            Ok(Ok(val)) => Ok(val),
            Ok(Err(rpc_err)) => Err(TransportError::from(rpc_err)),
            Err(_) => Err(TransportError::StreamClosed),
        }
    }

    pub fn notify<P: Serialize>(&self, method: &str, params: &P) -> Result<(), TransportError> {
        let raw_params = serde_json::to_value(params)?;
        let envelope = RawRpcEnvelope::notification(method, Some(raw_params));
        let encoded = serde_json::to_string(&envelope)?;
        self.writer_tx
            .send(encoded)
            .map_err(|_| TransportError::ChannelClosed)
    }
}

/// Subprocess-backed ACP transport managing a live Coding CLI child process.
pub struct AcpProcessTransport {
    pub channel: AcpRpcChannel,
    child: Mutex<Option<Child>>,
}

impl AcpProcessTransport {
    pub(crate) fn pid(&self) -> Option<u32> {
        let mut guard = self.child.lock().ok()?;
        let child = guard.as_mut()?;
        if child.try_wait().ok()?.is_some() {
            return None;
        }
        child.id()
    }

    pub fn spawn<ReqH, NotifH>(
        config: &AcpTransportConfig,
        request_handler: Arc<ReqH>,
        notification_handler: Arc<NotifH>,
    ) -> Result<Self, TransportError>
    where
        ReqH: InboundRequestHandler,
        NotifH: InboundNotificationHandler,
    {
        let mut cmd = Command::new(&config.program);
        cmd.args(&config.args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);

        if let Some(cwd) = &config.cwd {
            cmd.current_dir(cwd);
        }
        if !config.env.is_empty() {
            cmd.envs(&config.env);
        }

        let mut child = cmd.spawn().map_err(|source| TransportError::SpawnFailed {
            program: config.program.clone(),
            source,
        })?;

        let stdin = child.stdin.take().expect("piped stdin present");
        let stdout = child.stdout.take().expect("piped stdout present");
        if let Some(stderr) = child.stderr.take() {
            let prog = config.program.clone();
            tokio::spawn(async move {
                let mut lines = BufReader::new(stderr).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    tracing::debug!(target: "acp_stderr", program = %prog, "{line}");
                }
            });
        }

        let channel = AcpRpcChannel::from_streams(stdout, stdin, request_handler, notification_handler);

        Ok(Self {
            channel,
            child: Mutex::new(Some(child)),
        })
    }

    pub async fn terminate(&self) {
        let child_opt = self.child.lock().ok().and_then(|mut g| g.take());
        if let Some(mut child) = child_opt {
            let _ = child.kill().await;
            let _ = child.wait().await;
        }
    }
}
