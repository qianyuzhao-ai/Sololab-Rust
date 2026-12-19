#![cfg(unix)]
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::os::unix::{fs::DirBuilderExt, net::UnixListener};
use std::process::{Command, Stdio};

#[test]
fn browser_stdio_advertises_scoped_tools_and_returns_image_content() {
    let dir = std::path::PathBuf::from("/tmp").join(format!("sl-mcp-{}", uuid::Uuid::new_v4()));
    std::fs::DirBuilder::new().mode(0o700).create(&dir).unwrap();
    let socket = dir.join("rpc");
    let listener = UnixListener::bind(&socket).unwrap();
    let mut child = Command::new(env!("CARGO_BIN_EXE_sololab-desktop"))
        .arg("--browser-mcp")
        .env("SOLOLAB_BROWSER_SOCKET", &socket)
        .env("SOLOLAB_BROWSER_SECRET", "fixture")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut input = child.stdin.take().unwrap();
    let mut output = BufReader::new(child.stdout.take().unwrap()).lines();
    let mut read = || serde_json::from_str::<Value>(&output.next().unwrap().unwrap()).unwrap();
    for (id, method, params) in [
        (1, "initialize", json!({"protocolVersion":"2025-06-18"})),
        (2, "tools/list", json!({})),
        (3, "tools/call", json!({"name":"browser_eval"})),
        (
            4,
            "tools/call",
            json!({"name":"browser_screenshot","arguments":{}}),
        ),
        (
            5,
            "tools/call",
            json!({"name":"browser_click","arguments":{"selector":"@e1"}}),
        ),
    ] {
        writeln!(
            input,
            "{}",
            json!({"jsonrpc":"2.0","id":id,"method":method,"params":params})
        )
        .unwrap();
    }
    assert_eq!(read()["result"]["serverInfo"]["name"], "sololab-browser");
    let tools = read()["result"]["tools"].as_array().unwrap().clone();
    assert_eq!(tools.len(), 13);
    assert!(tools
        .iter()
        .all(|t| t["inputSchema"]["additionalProperties"] == false));
    assert_eq!(read()["error"]["code"], -32602);
    for (tool, reply) in [
        (
            "browser_screenshot",
            json!({"Ok":{"mimeType":"image/png","data":"YWJj"}}),
        ),
        ("browser_click", json!({"Err":"stale ref"})),
    ] {
        let (mut stream, _) = listener.accept().unwrap();
        let mut line = String::new();
        BufReader::new(&stream).read_line(&mut line).unwrap();
        let envelope: Value = serde_json::from_str(&line).unwrap();
        assert_eq!(envelope["secret"], "fixture");
        assert_eq!(envelope["params"]["name"], tool);
        serde_json::to_writer(&mut stream, &reply).unwrap();
        drop(stream);
    }
    assert_eq!(
        read()["result"]["content"][0],
        json!({"type":"image","mimeType":"image/png","data":"YWJj"})
    );
    assert_eq!(
        read()["result"],
        json!({"isError":true,"content":[{"type":"text","text":"stale ref"}]})
    );
    drop(input);
    assert!(child.wait().unwrap().success());
    std::fs::remove_file(socket).unwrap();
    std::fs::remove_dir(dir).unwrap();
}
