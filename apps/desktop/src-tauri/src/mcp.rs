//! Session-owned MCP stdio adapters share a transport, never a socket or secret.
use serde_json::{json, Value};
use sololab_acp::session::SessionMcp;
use std::{
    io::{self, BufRead, Read, Write},
    os::unix::fs::DirBuilderExt,
    path::PathBuf,
    sync::Arc,
    time::Duration,
};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    net::UnixListener,
};
use uuid::Uuid;

const LIMIT: u64 = 2 * 1024 * 1024;
#[derive(Clone, Copy)]
pub struct Service {
    pub name: &'static str,
    pub flag: &'static str,
    pub socket: &'static str,
    pub secret: &'static str,
    pub tools: fn() -> Value,
    pub timeout_secs: u64,
}
fn tool_result(name: &Value, result: Result<Value, String>) -> Value {
    // Screenshots belong in MCP image content, never in the model's text stream.
    if name == "browser_screenshot" {
        if let Ok(image) = &result {
            return json!({"content":[{"type":"image","data":image["data"],"mimeType":image["mimeType"]}],"isError":false});
        }
    }
    let (text, error) = match result {
        Ok(value) => (value.to_string(), false),
        Err(message) => (message, true),
    };
    json!({"content":[{"type":"text","text":text}],"isError":error})
}

fn rpc(
    service: Service,
    request: Value,
    call: impl FnOnce(&Value) -> Result<Value, String>,
) -> Option<Value> {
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
                "serverInfo":{"name":service.name,"version":env!("CARGO_PKG_VERSION")}})
        }
        "ping" => json!({}),
        "tools/list" => json!({"tools":(service.tools)()}),
        "tools/call" if service.known_tool(&params["name"]) => {
            tool_result(&params["name"], call(params))
        }
        "tools/call" => {
            return Some(
                json!({"jsonrpc":"2.0","id":id,"error":{"code":-32602,"message":"Unknown tool"}}),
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

impl Service {
    fn known_tool(self, name: &Value) -> bool {
        (self.tools)()
            .as_array()
            .is_some_and(|list| list.iter().any(|tool| tool["name"] == *name))
    }
}

fn forward(service: Service, params: &Value) -> Result<Value, String> {
    use std::os::unix::net::UnixStream;
    let socket = std::env::var_os(service.socket).ok_or("工具会话未连接")?;
    let secret = std::env::var(service.secret).map_err(|_| "工具会话未连接")?;
    let mut stream = UnixStream::connect(socket).map_err(|_| "工具会话已结束")?;
    let timeout = Some(std::time::Duration::from_secs(service.timeout_secs + 1));
    stream
        .set_read_timeout(timeout)
        .map_err(|e| e.to_string())?;
    stream
        .set_write_timeout(timeout)
        .map_err(|e| e.to_string())?;
    writeln!(stream, "{}", json!({"secret":secret,"params":params})).map_err(|e| e.to_string())?;
    let reply: Result<Value, String> = serde_json::from_reader(stream.take(4 * LIMIT))
        .map_err(|_| "工具响应超时或已断开，请重新读取后确认操作结果")?;
    reply
}

pub fn run_stdio(service: Service) -> io::Result<()> {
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
            Ok(request) => rpc(service, request, |params| forward(service, params)),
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

pub fn register<F, Fut>(service: Service, handler: F) -> Option<SessionMcp>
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
    let config = json!({"name":service.name,"command":std::env::current_exe().ok()?,
        "args":[service.flag],"env":[{"name":service.socket,"value":socket},{"name":service.secret,"value":secret}]});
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
                if envelope["secret"] != secret || !service.known_tool(&envelope["params"]["name"])
                {
                    return;
                }
                let result = handler(envelope["params"].clone()).await;
                if let Ok(bytes) = serde_json::to_vec(&result) {
                    let _ = stream.write_all(&bytes).await;
                }
            };
            let _ = tokio::time::timeout(Duration::from_secs(service.timeout_secs), serve).await;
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
        let server = register(crate::canvas_mcp::SERVICE, |params| async move {
            Ok(params["name"].clone())
        })
        .unwrap();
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
