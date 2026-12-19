//! Canvas handlers run in the active webview for the owning session.
use serde_json::{json, Value};
pub(crate) const SERVICE: crate::mcp::Service = crate::mcp::Service {
    name: "sololab-canvas",
    flag: "--canvas-mcp",
    socket: "SOLOLAB_CANVAS_SOCKET",
    secret: "SOLOLAB_CANVAS_SECRET",
    tools,
    timeout_secs: 11,
};

pub fn run_stdio() -> std::io::Result<()> {
    crate::mcp::run_stdio(SERVICE)
}

fn tools() -> Value {
    let name = json!({"type":"string","minLength":1,"maxLength":120});
    let size = json!({"type":"integer","minimum":100,"maximum":4096});
    let html = json!({"type":"string","maxLength":524288,"description":"Self-contained HTML with inline CSS and optional JS. No external dependencies. Render the initial view as static HTML and CSS so it is visible when motion is paused. Use JS for interactions."});
    let id = json!({"type":"string","minLength":1,"maxLength":128});
    let page = json!({"type":"object","additionalProperties":false,"required":["name","html"],
        "properties":{"name":name,"html":html,"width":size,"height":size}});
    json!([
        {"name":"canvas_list","description":"List frames, selection and current revision of the active SoloLab canvas. Open the canvas in the right pane first.",
         "inputSchema":{"type":"object","properties":{},"additionalProperties":false}},
        {"name":"frame_read","description":"Read a frame's HTML and revision before editing.",
         "inputSchema":{"type":"object","required":["frameId"],"properties":{"frameId":id},"additionalProperties":false}},
        {"name":"frame_create","description":"Append 1–8 HTML designs side by side in one undo step. Pass expectedRevision from canvas_list to guard against canvas switches. Use a new requestId for each operation, reuse it only when retrying the identical call. Default size 390x844.",
         "inputSchema":{"type":"object","required":["requestId","pages"],"additionalProperties":false,
            "properties":{"requestId":id,"expectedRevision":id,"pages":{"type":"array","items":page,"minItems":1,"maxItems":8}}}},
        {"name":"frame_update","description":"Update a frame with expectedRevision from frame_read and a unique requestId. Re-read on conflict. Set route to a starting hash. Set links to the full list of transitions, with selector a CSS selector or a hash route. Use html to replace the HTML document. Use duplicate=true for an independent copy, state=share for a new linked state using the same HTML source, or state=fork to detach the current frame. Edits to shared source affect all frames with the same shareId.",
         "inputSchema":{"type":"object","additionalProperties":false,"required":["requestId","frameId","expectedRevision"],
            "properties":{"requestId":id,"frameId":id,"expectedRevision":id,"name":name,"html":html,"width":size,"height":size,
             "state":{"type":"string","enum":["share","fork"]},"route":{"type":"string","maxLength":201},"links":{"type":"array","maxItems":48,"items":{
               "type":"object","additionalProperties":false,"required":["selector","target","trigger","transition"],
               "properties":{"selector":{"type":"string","maxLength":256},"target":id,
               "trigger":{"type":"string","enum":["click","submit","hash"]},"transition":{"type":"string","enum":["instant","fade","slide"]}}}},
             "duplicate":{"type":"boolean"}}}}
    ])
}

use sololab_acp::session::SessionMcp;
use std::{collections::HashMap, sync::Mutex, time::Duration};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::oneshot;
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

pub fn registration(
    app: AppHandle,
    session_id: String,
    workspace_id: Option<String>,
) -> Option<SessionMcp> {
    crate::mcp::register(SERVICE, move |params| {
        let app = app.clone();
        let session_id = session_id.clone();
        let workspace_id = workspace_id.clone();
        async move { dispatch(&app, &session_id, &workspace_id, &params).await }
    })
}
