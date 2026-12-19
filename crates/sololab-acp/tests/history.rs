#![cfg(unix)]

use sololab_acp::session::{AcpSessionManager, StartSessionRequest};
use sololab_acp::transport::AcpTransportConfig;
use sololab_protocol::{AgentProviderId, PromptContentBlock, WorkbenchEvent};

// A strict NDJSON fixture: fail on session/new, a lost cursor or a changed native ID.
fn transport() -> AcpTransportConfig {
    let script = r#"
read_request() { IFS= read -r line || exit 1; }
reply() { printf '{"jsonrpc":"2.0","id":%s,"result":%s}\n' "$1" "$2"; }
read_request
reply 1 '{}'
read_request
case "$line" in
  *session/list*)
    reply 2 '{"sessions":[{"sessionId":"one","cwd":"/tmp"}],"nextCursor":"more"}'
    read_request
    case "$line" in *'"cursor":"more"'*) reply 3 '{"sessions":[{"sessionId":"two","cwd":"/tmp"}]}' ;; esac
    ;;
  *session/load*)
    case "$line" in *'"sessionId":"two"'*) ;; *) exit 1 ;; esac
    i=0
    while [ "$i" -lt 600 ]; do
      printf '{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"two","update":{"sessionUpdate":"user_message_chunk","content":{"type":"text","text":"%s"}}}}\n' "$i"
      i=$((i+1))
    done
    reply 2 '{"modes":{"currentModeId":"ask","availableModes":[]}}'
    read_request
    case "$line" in *session/prompt*) ;; *) exit 1 ;; esac
    case "$line" in *'"sessionId":"two"'*) reply 3 '{"stopReason":"end_turn"}' ;; esac
    ;;
esac
"#;
    AcpTransportConfig {
        program: "/bin/sh".into(),
        args: vec!["-c".into(), script.into()],
        cwd: None,
        env: Default::default(),
    }
}

#[tokio::test]
async fn paginates_replays_beyond_broadcast_capacity_and_continues_the_native_session() {
    let items = AcpSessionManager::list_sessions(&transport())
        .await
        .unwrap();
    assert_eq!(items.len(), 2);
    assert_eq!(items[1].session_id, "two");
    let manager = AcpSessionManager::default();
    let mut events = manager.subscribe();
    let req = StartSessionRequest {
        workbench_session_id: Some("pi:two".into()),
        provider: AgentProviderId::Pi,
        transport: transport(),
        workspace_root: "/tmp".into(),
        auto_approve: false,
    };
    let (summary, replay) = manager
        .load_session(req, items[1].session_id.clone())
        .await
        .unwrap();
    assert_eq!(summary.modes.unwrap().current_mode_id, "ask");
    assert_eq!(replay.len(), 600);
    for (idx, event) in replay.iter().enumerate() {
        assert!(
            matches!(event, WorkbenchEvent::UserMessageDelta {session_id, text, ..}
            if session_id == "pi:two" && text == &idx.to_string())
        );
    }
    assert!(events.is_empty());
    let response = manager
        .send_prompt(
            &summary.session_id,
            vec![PromptContentBlock::Text {
                text: "next".into(),
            }],
        )
        .await
        .unwrap();
    assert_eq!(response.stop_reason, "end_turn");
    assert!(matches!(
        events.try_recv(),
        Ok(WorkbenchEvent::TurnCompleted { .. })
    ));
    manager.close_session(&summary.session_id).await;
}

#[tokio::test]
async fn codex_archive_negotiates_air_and_keeps_filter_across_pages() {
    let mut config = transport();
    config.args[1] = r#"
read_request() { IFS= read -r line || exit 1; }
reply() { printf '{"jsonrpc":"2.0","id":%s,"result":%s}\n' "$1" "$2"; }
read_request
case "$line" in *'"sessionIndex"'*) ;; *) exit 1 ;; esac
reply 1 '{"_meta":{"jetbrains":{"air":{"capabilities":["sessionIndex","sessionArchive"]}}}}'
read_request
case "$line" in
  *session/list*)
    case "$line" in *'"archived":"all"'*) ;; *) exit 1 ;; esac
    reply 2 '{"sessions":[{"sessionId":"one","cwd":"/tmp"}],"nextCursor":"more"}'
    read_request
    case "$line" in *'"archived":"all"'*'"cursor":"more"'*) ;; *) exit 1 ;; esac
    reply 3 '{"sessions":[{"sessionId":"two","cwd":"/tmp","_meta":{"jetbrains":{"air":{"archived":true}}}}]}'
    ;;
  *"_session/archive"*'"sessionId":"one"'*|*"_session/unarchive"*'"sessionId":"two"'*) reply 2 '{}' ;;
  *) exit 1 ;;
esac
"#.into();
    let items = AcpSessionManager::list_codex_sessions(&config)
        .await
        .unwrap();
    assert_eq!(items.len(), 2);
    assert!(!items[0].archived);
    assert_eq!(serde_json::to_value(&items[1]).unwrap()["archived"], true);
    AcpSessionManager::set_codex_archived(&config, "one", true)
        .await
        .unwrap();
    AcpSessionManager::set_codex_archived(&config, "two", false)
        .await
        .unwrap();
    let err = AcpSessionManager::set_codex_archived(&transport(), "one", true)
        .await
        .unwrap_err();
    assert!(err.to_string().contains("不支持原生归档"));
}

#[tokio::test]
async fn startup_replay_returns_complete_history_without_a_live_session() {
    let manager = AcpSessionManager::default();
    let events = manager.subscribe();
    for provider in [AgentProviderId::Pi, AgentProviderId::Codex] {
        let mut config = transport();
        if provider == AgentProviderId::Codex {
            config.args[1] = config.args[1].replace("session/load", "_session/read");
        }
        let request = StartSessionRequest {
            workbench_session_id: Some("preview".into()),
            provider,
            transport: config,
            workspace_root: "/tmp".into(),
            auto_approve: false,
        };
        let (summary, history) = manager
            .preview_history(request, "two".into())
            .await
            .unwrap();
        assert!(summary.read_only);
        assert_eq!(history.len(), 600);
        assert!(manager
            .send_prompt(&summary.session_id, vec![])
            .await
            .is_err());
        assert!(events.is_empty());
    }
}

#[tokio::test]
async fn live_sessions_register_mcp_and_release_the_server_on_close() {
    use sololab_acp::session::SessionMcp;
    use std::sync::Arc;

    for native in [None, Some("native".to_string())] {
        let mut config = transport();
        config.args[1] = r#"
          read -r line
          printf '%s\n' '{"jsonrpc":"2.0","id":1,"result":{}}'
          read -r line
          case "$line" in
            *'"mcpServers":[{"name":"sololab-canvas"'*'"name":"sololab-notes"'*) ;;
            *) exit 1 ;;
          esac
          printf '%s\n' '{"jsonrpc":"2.0","id":2,"result":{"sessionId":"native"}}'
          read -r line
        "#
        .into();
        let manager = AcpSessionManager::default();
        let lease = Arc::new(());
        let weak = Arc::downgrade(&lease);
        let server = SessionMcp {
            config: serde_json::json!({"name":"sololab-canvas","command":"example","args":[],"env":[]}),
            lease: lease.clone(),
        };
        let notes = SessionMcp {
            config: serde_json::json!({"name":"sololab-notes","command":"example","args":[],"env":[]}),
            lease,
        };
        let request = StartSessionRequest {
            workbench_session_id: Some("active".into()),
            provider: AgentProviderId::Pi,
            transport: config,
            workspace_root: "/tmp".into(),
            auto_approve: false,
        };
        manager
            .open_with_mcp(request, native, false, [server, notes])
            .await
            .unwrap();
        assert!(weak.upgrade().is_some());
        manager.close_session("active").await;
        assert!(weak.upgrade().is_none());
    }
}

#[tokio::test]
async fn replay_keeps_agent_diff_without_registering_a_rollback_snapshot() {
    let mut config = transport();
    config.args[1] = r#"
    IFS= read -r line
    echo '{"jsonrpc":"2.0","id":1,"result":{}}'
    IFS= read -r line
    echo '{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"s","update":{"sessionUpdate":"tool_call","toolCallId":"edit","kind":"edit","status":"completed","content":[{"type":"diff","path":"list.mjs","oldText":"old","newText":"new"}]}}}'
    echo '{"jsonrpc":"2.0","id":2,"result":{}}'
    IFS= read -r line
    "#.into();
    let manager = AcpSessionManager::default();
    let (summary, history) = manager
        .load_session(
            StartSessionRequest {
                workbench_session_id: None,
                provider: AgentProviderId::Codex,
                transport: config,
                workspace_root: "/tmp".into(),
                auto_approve: false,
            },
            "s".into(),
        )
        .await
        .unwrap();
    let WorkbenchEvent::FileDiffRecorded { change, .. } = &history[0] else {
        panic!("missing replay diff");
    };
    assert_eq!(
        change.source,
        sololab_protocol::FileChangeSource::AgentToolDiff
    );
    assert_eq!(change.additions, 1);
    assert!(manager
        .rollback_file_change(&summary.session_id, &change.id)
        .await
        .is_err());
    manager.close_session(&summary.session_id).await;
}

#[tokio::test]
async fn browser_tool_scope_ends_on_cancellation_before_prompt_returns() {
    let mut config = transport();
    config.args[1] = r#"
        read -r line
        echo '{"jsonrpc":"2.0","id":1,"result":{}}'
        read -r line
        echo '{"jsonrpc":"2.0","id":2,"result":{"sessionId":"native"}}'
        read -r line
        read -r line
        case "$line" in *session/cancel*) ;; *) exit 1 ;; esac
        echo '{"jsonrpc":"2.0","id":3,"result":{"stopReason":"cancelled"}}'
        read -r line
    "#
    .into();
    let manager = AcpSessionManager::default();
    manager
        .start_session(StartSessionRequest {
            workbench_session_id: Some("test".into()),
            provider: AgentProviderId::Pi,
            transport: config,
            workspace_root: "/tmp".into(),
            auto_approve: false,
        })
        .await
        .unwrap();
    assert!(manager.active_prompt("test").is_none());
    let prompt = manager.send_prompt("test", vec![]);
    tokio::pin!(prompt);
    tokio::select! {
        biased;
        _ = &mut prompt => panic!("fixture returned before cancellation"),
        _ = tokio::task::yield_now() => (),
    }
    let mut guard = manager.active_prompt("test").unwrap();
    manager.cancel_prompt("test").unwrap();
    assert!(guard.has_changed().unwrap());
    assert!(guard.borrow_and_update().is_none());
    assert!(manager.active_prompt("test").is_none());
    prompt.await.unwrap();
    manager.close_session("test").await;
    assert!(manager.active_prompt("test").is_none());
}
