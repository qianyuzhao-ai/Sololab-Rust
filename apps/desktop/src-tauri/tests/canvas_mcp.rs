#![cfg(unix)]
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::os::unix::net::UnixListener;
use std::process::{Command, Stdio};

#[test]
fn desktop_stdio_serves_mcp_and_passes_calls_to_a_session_socket() {
    let path = format!("/tmp/sololab-test-{}", uuid::Uuid::new_v4());
    let socket = UnixListener::bind(&path).unwrap();
    let mut child = Command::new(env!("CARGO_BIN_EXE_sololab-desktop"))
        .arg("--canvas-mcp")
        .env("SOLOLAB_CANVAS_SOCKET", &path)
        .env("SOLOLAB_CANVAS_SECRET", "test-only")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut input = child.stdin.take().unwrap();
    let mut response = BufReader::new(child.stdout.take().unwrap()).lines();
    let mut read = || serde_json::from_str::<Value>(&response.next().unwrap().unwrap()).unwrap();
    writeln!(input, "{}", json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}})).unwrap();
    assert_eq!(read()["result"]["protocolVersion"], "2025-06-18");
    writeln!(
        input,
        "{}",
        json!({"jsonrpc":"2.0","method":"notifications/initialized"})
    )
    .unwrap();
    writeln!(
        input,
        "{}",
        json!({"jsonrpc":"2.0","id":"list","method":"tools/list"})
    )
    .unwrap();
    let tools = read();
    assert_eq!(tools["id"], "list");
    let names: Vec<_> = tools["result"]["tools"]
        .as_array()
        .unwrap()
        .iter()
        .map(|tool| tool["name"].as_str().unwrap())
        .collect();
    assert_eq!(
        names,
        ["canvas_list", "frame_read", "frame_create", "frame_update"]
    );
    for tool in tools["result"]["tools"].as_array().unwrap() {
        let properties = tool["inputSchema"]["properties"].as_object().unwrap();
        for removed in ["props", "theme", "documentId", "shared"] {
            assert!(!properties.contains_key(removed));
        }
        if tool["name"] == "frame_update" {
            assert!(properties.contains_key("html"));
        }
    }
    writeln!(
        input,
        "{}",
        json!({"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"unavailable"}})
    )
    .unwrap();
    assert_eq!(read()["error"]["code"], -32602);
    for (id, reply) in [
        (3, json!({"Ok":{"revision":"new"}})),
        (4, json!({"Err":"conflict"})),
    ] {
        let params = json!({"name":"frame_create","arguments":{"requestId":"sample","pages":[{"name":"方案","html":"<p>你好</p>\n"}]}});
        writeln!(
            input,
            "{}",
            json!({"jsonrpc":"2.0","id":id,"method":"tools/call","params":params})
        )
        .unwrap();
        let (mut stream, _) = socket.accept().unwrap();
        let mut line = String::new();
        BufReader::new(&stream).read_line(&mut line).unwrap();
        let request: Value = serde_json::from_str(&line).unwrap();
        assert_eq!(request["secret"], "test-only");
        assert_eq!(request["params"], params);
        write!(stream, "{reply}").unwrap();
        drop(stream);
        let msg = read();
        assert_eq!(msg["id"], id);
        assert_eq!(msg["result"]["isError"], id == 4);
        assert_eq!(
            msg["result"]["content"][0]["text"],
            if id == 3 {
                r#"{"revision":"new"}"#
            } else {
                "conflict"
            }
        );
    }
    drop(input);
    assert!(child.wait().unwrap().success());
    std::fs::remove_file(path).unwrap();
}
