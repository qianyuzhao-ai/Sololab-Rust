//! The desktop executable doubles as an MCP stdio adapter. No agent-supplied
//! path or session ID is used to choose a canvas.
use serde_json::{json, Value};
use std::io::{self, BufRead, Read, Write};

const LIMIT: u64 = 2 * 1024 * 1024;
const SOCKET: &str = "SOLOLAB_CANVAS_SOCKET";
const SECRET: &str = "SOLOLAB_CANVAS_SECRET";

fn tools() -> Value {
    let name = json!({"type":"string","minLength":1,"maxLength":120});
    let size = json!({"type":"integer","minimum":100,"maximum":4096});
    let html = json!({"type":"string","maxLength":524288,"description":"Self-contained HTML with inline CSS and optional JS. No external dependencies. Render the initial view as static HTML and CSS when possible so it remains editable in Design mode. Use JS for interactions."});
    let id = json!({"type":"string","minLength":1,"maxLength":128});
    let page = json!({"type":"object","additionalProperties":false,"required":["name","html"],
        "properties":{"name":name,"html":html,"width":size,"height":size}});
    json!([
        {"name":"canvas_list","description":"List frames, selection and current revision of the active SoloLab canvas. Open the canvas in the right pane first.",
         "inputSchema":{"type":"object","properties":{},"additionalProperties":false}},
        {"name":"frame_read","description":"Read a frame's HTML or React source reference, props and theme, plus revision before editing.",
         "inputSchema":{"type":"object","required":["frameId"],"properties":{"frameId":id},"additionalProperties":false}},
        {"name":"frame_create","description":"Append 1–8 HTML designs side by side in one undo step. Pass expectedRevision from canvas_list to guard against canvas switches. Use a new requestId for each operation, reuse it only when retrying the identical call. Default size 390x844.",
         "inputSchema":{"type":"object","required":["requestId","pages"],"additionalProperties":false,
            "properties":{"requestId":id,"expectedRevision":id,"pages":{"type":"array","items":page,"minItems":1,"maxItems":8}}}},
        {"name":"element_update","description":"Style a selected HTML element or draft a React JSX style. For React include selectedElement.documentId and shared=true if multiple instances use this JSX. Review and apply to disk in the desktop UI. Use selectedFrameId, selectedElement.id and revision from canvas_list. Keys are CSS property names from selectedElement.computed. Use CSS units, e.g. 12px. An empty string clears a declaration.",
         "inputSchema":{"type":"object","additionalProperties":false,"required":["requestId","frameId","expectedRevision","elementId","styles"],
            "properties":{"requestId":id,"frameId":id,"expectedRevision":id,"elementId":{"type":"integer","minimum":0},"documentId":id,"shared":{"type":"boolean"},
            "styles":{"type":"object","minProperties":1,"additionalProperties":{"type":"string","maxLength":512}}}}},
        {"name":"frame_update","description":"Update a frame with expectedRevision from frame_read and a unique requestId. Re-read on conflict. Set route to a starting hash. Set links to the full list of transitions, with selector a CSS selector or a hash route. HTML frames accept html. React frames accept replacement props (preserve unchanged keys) and theme. Use duplicate=true for an independent copy, state=share for a new linked state using the same source and drafts, or state=fork to detach the current frame. Edits to shared source affect all frames with the same shareId.",
         "inputSchema":{"type":"object","additionalProperties":false,"required":["requestId","frameId","expectedRevision"],
            "properties":{"requestId":id,"frameId":id,"expectedRevision":id,"name":name,"html":html,"width":size,"height":size,
             "state":{"type":"string","enum":["share","fork"]},"route":{"type":"string","maxLength":201},"links":{"type":"array","maxItems":48,"items":{
               "type":"object","additionalProperties":false,"required":["selector","target","trigger","transition"],
               "properties":{"selector":{"type":"string","maxLength":256},"target":id,
               "trigger":{"type":"string","enum":["click","submit","hash"]},"transition":{"type":"string","enum":["instant","fade","slide"]}}}},
             "props":{"type":"object"},"theme":{"type":"string","enum":["light","dark"]},"duplicate":{"type":"boolean"}}}}
    ])
}

fn tool_result(result: Result<Value, String>) -> Value {
    let (text, error) = match result {
        Ok(value) => (value.to_string(), false),
        Err(message) => (message, true),
    };
    json!({"content":[{"type":"text","text":text}],"isError":error})
}

fn rpc(request: Value, call: impl FnOnce(&Value) -> Result<Value, String>) -> Option<Value> {
    let id = request.get("id")?;
    let method = request["method"].as_str().unwrap_or_default();
    let params = &request["params"];
    let result = match method {
        "initialize" => {
            let version = match params["protocolVersion"].as_str() {
                Some(v @ ("2024-11-05" | "2025-03-26" | "2025-06-18" | "2025-11-25")) => v,
                _ => "2025-11-25",
            };
            json!({"protocolVersion":version,"capabilities":{"tools":{}},
                "serverInfo":{"name":"sololab-canvas","version":env!("CARGO_PKG_VERSION")}})
        }
        "ping" => json!({}),
        "tools/list" => json!({"tools":tools()}),
        "tools/call" if known_tool(&params["name"]) => tool_result(call(params)),
        "tools/call" => {
            return Some(
                json!({"jsonrpc":"2.0","id":id,"error":{"code":-32602,"message":"Unknown canvas tool"}}),
            )
        }
        _ => {
            return Some(
                json!({"jsonrpc":"2.0","id":id,"error":{"code":-32601,"message":"Method not found"}}),
            )
        }
    };
    Some(json!({"jsonrpc":"2.0","id":id,"result":result}))
}

fn known_tool(name: &Value) -> bool {
    matches!(
        name.as_str(),
        Some("canvas_list" | "frame_read" | "frame_create" | "frame_update" | "element_update")
    )
}

fn forward(params: &Value) -> Result<Value, String> {
    use std::os::unix::net::UnixStream;
    let socket = std::env::var_os(SOCKET).ok_or("画布会话未连接")?;
    let secret = std::env::var(SECRET).map_err(|_| "画布会话未连接")?;
    let mut stream = UnixStream::connect(socket).map_err(|_| "画布会话已结束")?;
    let timeout = Some(std::time::Duration::from_secs(12));
    stream
        .set_read_timeout(timeout)
        .map_err(|e| e.to_string())?;
    stream
        .set_write_timeout(timeout)
        .map_err(|e| e.to_string())?;
    writeln!(stream, "{}", json!({"secret":secret,"params":params})).map_err(|e| e.to_string())?;
    let reply: Result<Value, String> = serde_json::from_reader(stream.take(4 * LIMIT))
        .map_err(|_| "画布响应超时或已断开，请先读取画布确认操作结果")?;
    reply
}

pub fn run_stdio() -> io::Result<()> {
    let mut input = io::stdin().lock();
    let mut out = io::stdout().lock();
    loop {
        let mut line = Vec::new();
        if input
            .by_ref()
            .take(LIMIT + 1)
            .read_until(b'\n', &mut line)?
            == 0
        {
            return Ok(());
        }
        if line.len() as u64 > LIMIT {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "MCP message too large",
            ));
        }
        let reply = match serde_json::from_slice(&line) {
            Ok(request) => rpc(request, forward),
            Err(_) => Some(
                json!({"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}),
            ),
        };
        if let Some(reply) = reply {
            writeln!(out, "{reply}")?;
            out.flush()?;
        }
    }
}

use sololab_acp::session::SessionMcp;
use std::{
    collections::HashMap,
    os::unix::fs::DirBuilderExt,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    net::UnixListener,
    sync::oneshot,
};
use uuid::Uuid;

#[derive(Default)]
pub struct Pending(Mutex<HashMap<String, oneshot::Sender<Result<Value, String>>>>);

#[tauri::command]
pub fn canvas_mcp_reply(
    window: tauri::Window,
    state: State<'_, Pending>,
    id: String,
    result: Value,
    error: Option<String>,
) {
    if window.label() != "main" {
        return;
    }
    if let Some(sender) = state.0.lock().unwrap().remove(&id) {
        let _ = sender.send(match error {
            Some(reason) => Err(reason),
            None => Ok(result),
        });
    }
}

struct Request<'a> {
    id: String,
    state: State<'a, Pending>,
}
impl Drop for Request<'_> {
    fn drop(&mut self) {
        self.state.0.lock().unwrap().remove(&self.id);
    }
}

async fn dispatch(
    app: &AppHandle,
    session_id: &str,
    workspace_id: &Option<String>,
    params: &Value,
) -> Result<Value, String> {
    let request = Request {
        id: Uuid::new_v4().to_string(),
        state: app.state(),
    };
    let (tx, rx) = oneshot::channel();
    request
        .state
        .0
        .lock()
        .unwrap()
        .insert(request.id.clone(), tx);
    let deadline = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
        + 8000;
    app.emit_to("main", "sololab://canvas-request", json!({
        "id":request.id,"sessionId":session_id,"workspaceId":workspace_id,"deadline":deadline,
        "name":params["name"],"args":params.get("arguments").cloned().unwrap_or_else(|| json!({}))
    })).map_err(|e| e.to_string())?;
    tokio::time::timeout(Duration::from_secs(9), rx)
        .await
        .map_err(|_| "画布未响应，请在右侧打开画布后重试")?
        .map_err(|_| "画布请求已取消")?
}

struct Lease {
    dir: PathBuf,
    task: Option<tokio::task::JoinHandle<()>>,
}

impl Drop for Lease {
    fn drop(&mut self) {
        if let Some(task) = self.task.take() {
            task.abort();
        }
        let _ = std::fs::remove_file(self.dir.join("rpc"));
        let _ = std::fs::remove_dir(&self.dir);
    }
}

pub fn registration(
    app: AppHandle,
    session_id: String,
    workspace_id: Option<String>,
) -> Option<SessionMcp> {
    register(move |params| {
        let app = app.clone();
        let session_id = session_id.clone();
        let workspace_id = workspace_id.clone();
        async move { dispatch(&app, &session_id, &workspace_id, &params).await }
    })
}

fn register<F, Fut>(handler: F) -> Option<SessionMcp>
where
    F: Fn(Value) -> Fut + Send + Sync + 'static,
    Fut: std::future::Future<Output = Result<Value, String>> + Send,
{
    // Use a short private path: macOS sockaddr_un has a small sun_path.
    let dir = PathBuf::from("/tmp").join(format!("sololab-{}", Uuid::new_v4()));
    std::fs::DirBuilder::new().mode(0o700).create(&dir).ok()?;
    let mut lease = Lease { dir, task: None };
    let socket = lease.dir.join("rpc");
    let listener = UnixListener::bind(&socket).ok()?;
    let secret = Uuid::new_v4().to_string();
    let config = json!({"name":"sololab-canvas","command":std::env::current_exe().ok()?,
        "args":["--canvas-mcp"],"env":[{"name":SOCKET,"value":socket},{"name":SECRET,"value":secret}]});
    lease.task = Some(tokio::spawn(async move {
        while let Ok((mut stream, _)) = listener.accept().await {
            // Serial dispatch keeps commands and undo order consistent per session.
            let serve = async {
                let mut line = Vec::new();
                let mut reader = BufReader::new((&mut stream).take(LIMIT + 1));
                let read = tokio::time::timeout(
                    Duration::from_secs(1),
                    reader.read_until(b'\n', &mut line),
                )
                .await;
                if !matches!(read, Ok(Ok(_))) || line.len() as u64 > LIMIT {
                    return;
                }
                let Ok(envelope) = serde_json::from_slice::<Value>(&line) else {
                    return;
                };
                if envelope["secret"] != secret || !known_tool(&envelope["params"]["name"]) {
                    return;
                }
                let result = handler(envelope["params"].clone()).await;
                if let Ok(bytes) = serde_json::to_vec(&result) {
                    let _ = stream.write_all(&bytes).await;
                }
            };
            let _ = tokio::time::timeout(Duration::from_secs(11), serve).await;
        }
    }));
    Some(SessionMcp {
        config,
        lease: Arc::new(lease),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::net::UnixStream;

    #[tokio::test]
    async fn socket_is_private_authenticated_and_removed_with_the_session() {
        use std::os::unix::fs::PermissionsExt;
        let server = register(|params| async move { Ok(params["name"].clone()) }).unwrap();
        let env = &server.config["env"];
        let socket = PathBuf::from(env[0]["value"].as_str().unwrap());
        let dir = socket.parent().unwrap();
        assert_eq!(dir.metadata().unwrap().permissions().mode() & 0o077, 0);
        for (secret, expected) in [
            (json!("wrong"), ""),
            (env[1]["value"].clone(), r#"{"Ok":"canvas_list"}"#),
        ] {
            let mut stream = UnixStream::connect(&socket).await.unwrap();
            let envelope = json!({"secret":secret,"params":{"name":"canvas_list"}});
            stream
                .write_all(format!("{envelope}\n").as_bytes())
                .await
                .unwrap();
            let mut reply = String::new();
            stream.read_to_string(&mut reply).await.unwrap();
            assert_eq!(reply, expected);
        }
        drop(server);
        assert!(!socket.exists());
        assert!(!dir.exists());
    }
}
