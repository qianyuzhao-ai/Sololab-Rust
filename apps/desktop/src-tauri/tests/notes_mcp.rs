#![cfg(unix)]

use serde_json::{json, Value};
use sololab_storage::notes::Notes;
use std::io::{BufRead, BufReader, Write};
use std::os::unix::{fs::DirBuilderExt, net::UnixListener};
use std::process::{Command, Stdio};

#[test]
fn isolated_notes_server_reads_and_writes_without_an_open_pane() {
    let dir =
        std::path::PathBuf::from("/tmp").join(format!("sololab-test-{}", uuid::Uuid::new_v4()));
    std::fs::DirBuilder::new().mode(0o700).create(&dir).unwrap();
    let path = dir.join("notes.sock");
    let listener = UnixListener::bind(&path).unwrap();
    let mut child = Command::new(env!("CARGO_BIN_EXE_sololab-desktop"))
        .arg("--notes-mcp")
        .env("SOLOLAB_NOTES_SOCKET", &path)
        .env("SOLOLAB_NOTES_SECRET", "test-only")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut input = child.stdin.take().unwrap();
    let mut output = BufReader::new(child.stdout.take().unwrap()).lines();
    let mut read = || serde_json::from_str::<Value>(&output.next().unwrap().unwrap()).unwrap();
    writeln!(input, "{}", json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}})).unwrap();
    assert_eq!(read()["result"]["serverInfo"]["name"], "sololab-notes");
    writeln!(
        input,
        "{}",
        json!({"jsonrpc":"2.0","id":2,"method":"tools/list"})
    )
    .unwrap();
    let names: Vec<_> = read()["result"]["tools"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t["name"].clone())
        .collect();
    assert_eq!(
        names,
        ["notes_search", "notes_read", "notes_create", "notes_edit"]
    );
    writeln!(
        input,
        "{}",
        json!({"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"canvas_list"}})
    )
    .unwrap();
    assert_eq!(read()["error"]["code"], -32602);

    let mut call = |name: &str, args: Value| -> Result<Value, String> {
        let params = json!({"name":name,"arguments":args});
        writeln!(
            input,
            "{}",
            json!({"jsonrpc":"2.0","id":4,"method":"tools/call","params":params})
        )
        .unwrap();
        let (mut stream, _) = listener.accept().unwrap();
        let mut line = String::new();
        BufReader::new(&stream).read_line(&mut line).unwrap();
        let envelope: Value = serde_json::from_str(&line).unwrap();
        assert_eq!(envelope["secret"], "test-only");
        assert_eq!(envelope["params"], params);
        // Just like the desktop host, reopen the same library on each call.
        let reply = Notes::open(&dir)
            .unwrap()
            .agent("session-a", name, &args)
            .map_err(|e| e.to_string());
        serde_json::to_writer(&mut stream, &reply).unwrap();
        drop(stream);
        let response = read();
        let result = &response["result"];
        let text = result["content"][0]["text"].as_str().unwrap();
        if result["isError"] == true {
            Err(text.to_string())
        } else {
            Ok(serde_json::from_str(text).unwrap())
        }
    };
    let create = json!({"requestId":"new","title":"学习计划","text":"阅读第一章\n\n准备笔记","tags":["阅读"]});
    let created = call("notes_create", create.clone()).unwrap();
    assert_eq!(call("notes_create", create).unwrap(), created);
    let id = &created["pageId"];
    let search = call("notes_search", json!({"query":"#阅读"})).unwrap();
    assert_eq!(search["pages"].as_array().unwrap().len(), 1);
    assert_eq!(search["pages"][0]["pageId"], *id);
    let read_args = json!({"pageId":id});
    let doc = call("notes_read", read_args.clone()).unwrap();
    let mut edit = json!({"pageId":id,"requestId":"edit","expectedRevision":doc["revision"],
        "blockId":doc["blocks"][0]["blockId"],"text":"已读第一章"});
    assert_eq!(call("notes_edit", edit.clone()).unwrap()["revision"], 2);
    edit["requestId"] = json!("stale");
    assert!(call("notes_edit", edit)
        .unwrap_err()
        .contains("已在其他位置更新"));
    let updated = call("notes_read", read_args).unwrap();
    assert_eq!(updated["blocks"][0]["text"], "已读第一章");
    assert_eq!(updated["blocks"][1], doc["blocks"][1]);

    drop(input);
    assert!(child.wait().unwrap().success());
    std::fs::remove_dir_all(dir).unwrap();
}
