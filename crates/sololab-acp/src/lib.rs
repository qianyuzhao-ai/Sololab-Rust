pub mod elicitations;
pub mod fs_guard;
pub mod permissions;
#[cfg(target_os = "macos")]
mod services;
pub mod session;
pub mod terminal;
pub mod transport;

#[cfg(test)]
mod tests {
    use crate::elicitations::{parse_elicitation_fields, ElicitationBroker};
    use crate::fs_guard::WorkspaceFsGuard;
    use crate::permissions::PermissionBroker;
    use crate::session::normalize_session_update;
    use crate::terminal::ManagedTerminalPool;
    use crate::transport::AcpRpcChannel;
    use serde_json::{json, Value};
    use sololab_protocol::{
        CreateTerminalParams, ElicitationAction, ElicitationCreateParams, ElicitationFieldKind,
        ElicitationResult, InitializeParams, InitializeResult, PermissionOption,
        PermissionOptionKind, ReadTextFileParams, RequestPermissionOutcome,
        RequestPermissionParams, RpcError, WorkbenchEvent, WriteTextFileParams,
    };
    use std::collections::HashMap;
    use std::path::PathBuf;
    use std::sync::{Arc, Mutex};
    use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
    use tokio::sync::broadcast;
    use uuid::Uuid;

    #[tokio::test]
    async fn handles_interleaved_notifications_and_bidirectional_callbacks() {
        let (client_io, agent_io) = tokio::io::duplex(16 * 1024);
        let (client_read, client_write) = tokio::io::split(client_io);
        let (agent_read, mut agent_write) = tokio::io::split(agent_io);

        let seen_notifications: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
        let seen_clone = Arc::clone(&seen_notifications);

        let req_handler = Arc::new(|method: String, _params: Option<Value>| async move {
            if method == "fs/read_text_file" {
                Ok(json!({ "content": "fn main() {}\n" }))
            } else {
                Err(RpcError::method_not_found(&method))
            }
        });

        let notif_handler = Arc::new(move |method: String, _params: Option<Value>| {
            seen_clone.lock().unwrap().push(method);
        });

        let channel =
            AcpRpcChannel::from_streams(client_read, client_write, req_handler, notif_handler);

        // Simulated ACP Agent (mimicking `grok agent stdio` emitting `_x.ai/*` before `id: 1` response,
        // AND calling back `fs/read_text_file` before replying!).
        let agent_task = tokio::spawn(async move {
            let mut lines = BufReader::new(agent_read).lines();

            // 1. Read client's `initialize` request
            let init_line = lines.next_line().await.unwrap().unwrap();
            let init_json: Value = serde_json::from_str(&init_line).unwrap();
            assert_eq!(init_json["method"], "initialize");
            let req_id = init_json["id"].clone();

            // 2. Emit out-of-order vendor notification BEFORE replying to `initialize`
            let vendor_notif = json!({
                "jsonrpc": "2.0",
                "method": "_x.ai/settings/update",
                "params": { "dock_enabled": true }
            });
            agent_write
                .write_all(format!("{}\n", vendor_notif).as_bytes())
                .await
                .unwrap();

            // 3. Issue reverse Agent -> Client callback request (`fs/read_text_file`) while `initialize` is still in flight
            let callback_req = json!({
                "jsonrpc": "2.0",
                "id": "agent-cb-1",
                "method": "fs/read_text_file",
                "params": { "sessionId": "s1", "path": "/tmp/main.rs" }
            });
            agent_write
                .write_all(format!("{}\n", callback_req).as_bytes())
                .await
                .unwrap();
            agent_write.flush().await.unwrap();

            // 4. Verify client responded to callback without deadlocking
            let cb_resp_line = lines.next_line().await.unwrap().unwrap();
            let cb_resp: Value = serde_json::from_str(&cb_resp_line).unwrap();
            assert_eq!(cb_resp["id"], "agent-cb-1");
            assert_eq!(cb_resp["result"]["content"], "fn main() {}\n");

            // 5. Finally send `initialize` response
            let init_resp = json!({
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "protocolVersion": 1,
                    "agentCapabilities": { "loadSession": true },
                    "agentInfo": { "name": "Mock ACP Agent", "version": "1.0.0" }
                }
            });
            agent_write
                .write_all(format!("{}\n", init_resp).as_bytes())
                .await
                .unwrap();
            agent_write.flush().await.unwrap();
        });

        let res: InitializeResult = channel
            .request("initialize", &InitializeParams::default())
            .await
            .unwrap();

        agent_task.await.unwrap();
        assert_eq!(res.protocol_version, 1);
        assert_eq!(res.agent_info.unwrap().name, "Mock ACP Agent");
        assert_eq!(
            *seen_notifications.lock().unwrap(),
            vec!["_x.ai/settings/update".to_string()]
        );
    }

    #[tokio::test]
    async fn permission_broker_suspends_resolves_remembers_always_and_cancels() {
        let broker = Arc::new(PermissionBroker::new());
        let (tx, mut rx) = broadcast::channel(32);

        let options = vec![
            PermissionOption {
                option_id: "allow-once".into(),
                name: "Allow Once".into(),
                kind: PermissionOptionKind::AllowOnce,
            },
            PermissionOption {
                option_id: "allow-always".into(),
                name: "Allow Always".into(),
                kind: PermissionOptionKind::AllowAlways,
            },
            PermissionOption {
                option_id: "reject".into(),
                name: "Reject".into(),
                kind: PermissionOptionKind::RejectOnce,
            },
        ];

        // 1. Async suspension + user selects `allow-always` for kind `execute`
        let broker_task = Arc::clone(&broker);
        let tx_task = tx.clone();
        let opts_clone = options.clone();
        let pending_handle = tokio::spawn(async move {
            broker_task
                .handle_permission_request(
                    "sess-1",
                    RequestPermissionParams {
                        meta: Some(json!({"antigravity":{"autoReview":{"approved":false,"trigger":"outside"}}})),
                        session_id: "acp-1".into(),
                        tool_call: json!({
                            "toolCallId": "tc-1",
                            "title": "Run cargo test",
                            "kind": "execute"
                        }),
                        options: opts_clone,
                    },
                    &tx_task,
                )
                .await
        });

        let ev = rx.recv().await.unwrap();
        let approval_id = match ev {
            WorkbenchEvent::PermissionRequested { request, .. } => {
                assert_eq!(request.title, "Run cargo test");
                let review = request.auto_review.unwrap();
                assert!(!review.approved);
                assert_eq!(review.trigger.as_deref(), Some("outside"));
                request.approval_id
            }
            other => panic!("Expected PermissionRequested, got {other:?}"),
        };

        assert!(broker
            .resolve(
                &approval_id,
                RequestPermissionOutcome::Selected {
                    option_id: "allow-always".into()
                }
            )
            .is_some());

        let result = pending_handle.await.unwrap();
        assert_eq!(
            result.outcome,
            RequestPermissionOutcome::Selected {
                option_id: "allow-always".into()
            }
        );

        // 2. Subsequent request of same kind `execute` auto-resolves without blocking!
        let auto_res = broker
            .handle_permission_request(
                "sess-1",
                RequestPermissionParams {
                    meta: None,
                    session_id: "acp-1".into(),
                    tool_call: json!({ "title": "Run cargo check", "kind": "execute" }),
                    options: options.clone(),
                },
                &tx,
            )
            .await;
        assert_eq!(
            auto_res.outcome,
            RequestPermissionOutcome::Selected {
                option_id: "allow-once".into()
            }
        );

        // The same wire kind also covers two calls that must not inherit
        // remembered shell approval: a sandbox escalation and an MCP tool.
        for (name, expected_kind) in [("run_command", "execute"), ("call_mcp_tool", "mcp")] {
            let meta = (name == "run_command").then(|| {
                json!({"antigravity":{"autoReview":{
                    "decision":"escalated", "mode":"auto", "trigger":{"type":"default_fallback"}
                }}})
            });
            let params = RequestPermissionParams {
                session_id: "acp-1".into(),
                meta,
                tool_call: json!({"toolCallId":"tc-2", "name":name, "kind":"execute"}),
                options: options.clone(),
            };
            let pending = broker.handle_permission_request("sess-1", params, &tx);
            tokio::pin!(pending);
            let request = loop {
                tokio::select! {
                    result = &mut pending => panic!("unexpected automatic decision: {result:?}"),
                    ev = rx.recv() => if let WorkbenchEvent::PermissionRequested{request,..} = ev.unwrap() {
                        break request;
                    }
                }
            };
            assert_eq!(request.kind.as_deref(), Some(expected_kind));
            if name == "run_command" {
                let review = request.auto_review.unwrap();
                assert_eq!(
                    review.decision,
                    Some(sololab_protocol::AutoReviewDecision::Escalated)
                );
                assert!(!review.approved);
                assert_eq!(review.trigger.as_deref(), Some("default_fallback"));
            }
            broker.resolve(&request.approval_id, RequestPermissionOutcome::Cancelled);
            assert_eq!(pending.await.outcome, RequestPermissionOutcome::Cancelled);
        }

        // 3. Request of a different kind (`edit`) suspends, and `cancel_session` resolves with `Cancelled`
        let broker_cancel = Arc::clone(&broker);
        let tx_cancel = tx.clone();
        let cancel_handle = tokio::spawn(async move {
            broker_cancel
                .handle_permission_request(
                    "sess-1",
                    RequestPermissionParams {
                        meta: None,
                        session_id: "acp-1".into(),
                        tool_call: json!({ "title": "Edit Cargo.toml", "kind": "edit" }),
                        options,
                    },
                    &tx_cancel,
                )
                .await
        });

        // Wait until PermissionRequested event arrives
        loop {
            if let Ok(WorkbenchEvent::PermissionRequested { .. }) = rx.recv().await {
                break;
            }
        }
        let cancelled = broker.cancel_session("sess-1");
        assert_eq!(cancelled.len(), 1);
        assert_eq!(
            cancel_handle.await.unwrap().outcome,
            RequestPermissionOutcome::Cancelled
        );
    }

    #[tokio::test]
    async fn elicitation_broker_parses_multi_question_schema_preserves_order_and_resolves() {
        let schema = json!({
            "type": "object",
            "required": ["note"],
            "properties": {
                "q1": {
                    "type": "string",
                    "title": "这次调整的范围是？",
                    "oneOf": [
                        { "const": "1", "title": "(Recommended) 同步更新 Figma 和源码" },
                        { "const": "2", "title": "仅调整 Figma" }
                    ]
                },
                "q1_other": {
                    "type": "string",
                    "title": "Other",
                    "description": "Optional free-form answer to: 这次调整的范围是？"
                },
                "q2": {
                    "type": "array",
                    "title": "偏好哪些选项？",
                    "items": {
                        "anyOf": [
                            { "const": "1", "title": "Rust" },
                            { "const": "2", "title": "TypeScript" }
                        ]
                    }
                },
                "q2_other": {
                    "type": "string",
                    "title": "Other",
                    "description": "Optional free-form answer to: 偏好哪些选项？"
                },
                "q10": {
                    "type": "boolean",
                    "title": "立即执行？"
                },
                "limit": {
                    "type": "integer",
                    "title": "数量上限",
                    "minimum": 1,
                    "maximum": 10
                },
                "note": {
                    "type": "string",
                    "title": "补充说明"
                }
            }
        });

        let fields = parse_elicitation_fields(&schema);
        let keys: Vec<&str> = fields.iter().map(|f| f.key.as_str()).collect();
        assert_eq!(keys, vec!["q1", "q2", "q10", "limit", "note"]);

        assert_eq!(fields[0].kind, ElicitationFieldKind::SingleSelect);
        assert_eq!(fields[0].other_key.as_deref(), Some("q1_other"));
        assert!(fields[0].options[0].recommended);
        assert_eq!(fields[0].options[0].label, "同步更新 Figma 和源码");
        assert!(!fields[0].options[1].recommended);

        assert_eq!(fields[1].kind, ElicitationFieldKind::MultiSelect);
        assert_eq!(fields[1].other_key.as_deref(), Some("q2_other"));
        assert_eq!(fields[1].options.len(), 2);

        assert_eq!(fields[2].kind, ElicitationFieldKind::Boolean);
        assert_eq!(fields[3].kind, ElicitationFieldKind::Number);
        assert!(fields[3].integer_only);
        assert_eq!(fields[3].minimum, Some(1.0));
        assert_eq!(fields[3].maximum, Some(10.0));
        assert_eq!(fields[4].kind, ElicitationFieldKind::Text);
        assert!(fields[4].required);

        let broker = Arc::new(ElicitationBroker::new());
        let (tx, mut rx) = broadcast::channel(16);

        // Unsupported mode is rejected immediately
        let bad = broker
            .handle_elicitation_request(
                "sess-1",
                ElicitationCreateParams {
                    session_id: Some("acp-1".into()),
                    tool_call_id: None,
                    mode: Some("url".into()),
                    message: "Open browser".into(),
                    requested_schema: json!({}),
                },
                &tx,
            )
            .await;
        assert!(bad.is_err());

        // Form elicitation suspends and resolves with user's content
        let broker_task = Arc::clone(&broker);
        let tx_task = tx.clone();
        let pending = tokio::spawn(async move {
            broker_task
                .handle_elicitation_request(
                    "sess-1",
                    ElicitationCreateParams {
                        session_id: Some("acp-1".into()),
                        tool_call_id: Some("call_1".into()),
                        mode: Some("form".into()),
                        message: "The agent has 2 questions.".into(),
                        requested_schema: schema,
                    },
                    &tx_task,
                )
                .await
        });

        let elicitation_id = match rx.recv().await.unwrap() {
            WorkbenchEvent::ElicitationRequested { request, .. } => {
                assert_eq!(request.tool_call_id.as_deref(), Some("call_1"));
                assert_eq!(request.fields.len(), 5);
                request.elicitation_id
            }
            other => panic!("Expected ElicitationRequested, got {other:?}"),
        };

        let mut content = serde_json::Map::new();
        content.insert("q1".into(), json!("1"));
        content.insert("q2".into(), json!(["1", "2"]));
        content.insert("note".into(), json!("ok"));
        assert!(broker
            .resolve(
                &elicitation_id,
                ElicitationResult {
                    action: ElicitationAction::Accept,
                    content: Some(content.clone()),
                },
            )
            .is_some());

        let result = pending.await.unwrap().unwrap();
        assert_eq!(result.action, ElicitationAction::Accept);
        assert_eq!(result.content, Some(content));
        assert!(matches!(
            rx.recv().await.unwrap(),
            WorkbenchEvent::ElicitationResolved { .. }
        ));

        // Cancel session unblocks waiting elicitation with Cancel
        let broker_cancel = Arc::clone(&broker);
        let tx_cancel = tx.clone();
        let waiting = tokio::spawn(async move {
            broker_cancel
                .handle_elicitation_request(
                    "sess-1",
                    ElicitationCreateParams {
                        session_id: Some("acp-1".into()),
                        tool_call_id: None,
                        mode: Some("form".into()),
                        message: "Confirm?".into(),
                        requested_schema: json!({ "type": "object", "properties": {} }),
                    },
                    &tx_cancel,
                )
                .await
        });
        assert!(matches!(
            rx.recv().await.unwrap(),
            WorkbenchEvent::ElicitationRequested { .. }
        ));
        let cancelled = broker.cancel_session("sess-1");
        assert_eq!(cancelled.len(), 1);
        assert_eq!(
            waiting.await.unwrap().unwrap().action,
            ElicitationAction::Cancel
        );
    }

    #[tokio::test]
    async fn fs_guard_enforces_workspace_boundary_computes_diff_and_rolls_back() {
        let temp_root = std::env::temp_dir().join(format!("sololab-fs-test-{}", Uuid::new_v4()));
        tokio::fs::create_dir_all(&temp_root).await.unwrap();

        let guard = WorkspaceFsGuard::new(temp_root.clone());

        // 1. Reject path traversal outside workspace
        let escape_err = guard
            .write_text_file(
                "s1",
                WriteTextFileParams {
                    session_id: "acp-1".into(),
                    path: temp_root.join("../escaped.txt"),
                    content: "nope".into(),
                },
            )
            .await;
        assert!(escape_err.is_err());

        // 2. Write initial file & read line slice
        let target = temp_root.join("src/hello.rs");
        let first = guard
            .write_text_file(
                "s1",
                WriteTextFileParams {
                    session_id: "acp-1".into(),
                    path: target.clone(),
                    content: "line1\nline2\nline3\nline4\n".into(),
                },
            )
            .await
            .unwrap();
        assert_eq!(first.file_path, "src/hello.rs");
        assert_eq!(first.additions, 4);
        assert_eq!(first.deletions, 0);

        let sliced = guard
            .read_text_file(ReadTextFileParams {
                session_id: "acp-1".into(),
                path: target.clone(),
                line: Some(2),
                limit: Some(2),
            })
            .await
            .unwrap();
        assert_eq!(sliced.content, "line2\nline3");

        // 3. Modify file -> check unified diff -> rollback to previous content
        let second = guard
            .write_text_file(
                "s1",
                WriteTextFileParams {
                    session_id: "acp-1".into(),
                    path: target.clone(),
                    content: "line1\nline2_updated\nline3\nline4\n".into(),
                },
            )
            .await
            .unwrap();
        assert_eq!(second.additions, 1);
        assert_eq!(second.deletions, 1);
        assert!(second.unified_diff.contains("-line2"));
        assert!(second.unified_diff.contains("+line2_updated"));

        guard.rollback_change(&second.id).await.unwrap();
        let restored = tokio::fs::read_to_string(&target).await.unwrap();
        assert_eq!(restored, "line1\nline2\nline3\nline4\n");

        let _ = tokio::fs::remove_dir_all(&temp_root).await;
    }

    #[tokio::test]
    async fn rollback_rejects_later_edits_and_distinguishes_deletion_from_empty_files() {
        let root = std::env::temp_dir().join(format!("sololab-rollback-{}", Uuid::new_v4()));
        tokio::fs::create_dir_all(&root).await.unwrap();
        let guard = WorkspaceFsGuard::new(root.clone());
        let target = root.join("file.txt");
        let params = |text: &str| WriteTextFileParams {
            session_id: "session".into(),
            path: target.clone(),
            content: text.into(),
        };

        let first = guard.write_text_file("s", params("first")).await.unwrap();
        let second = guard.write_text_file("s", params("second")).await.unwrap();
        assert!(guard.rollback_change(&first.id).await.is_err());
        assert_eq!(tokio::fs::read_to_string(&target).await.unwrap(), "second");

        tokio::fs::write(&target, "manual edit").await.unwrap();
        assert!(guard.rollback_change(&second.id).await.is_err());
        assert_eq!(
            tokio::fs::read_to_string(&target).await.unwrap(),
            "manual edit"
        );

        tokio::fs::write(&target, "first").await.unwrap();
        let removed = guard.rollback_change(&first.id).await.unwrap();
        assert!(!target.exists());
        tokio::fs::write(&target, "").await.unwrap();
        assert!(guard.rollback_change(&removed.id).await.is_err());
        tokio::fs::remove_file(&target).await.unwrap();
        guard.rollback_change(&removed.id).await.unwrap();
        assert_eq!(tokio::fs::read_to_string(&target).await.unwrap(), "first");

        let _ = tokio::fs::remove_dir_all(&root).await;
    }

    #[tokio::test]
    async fn terminal_pool_captures_output_and_truncates_utf8_safely() {
        let pool = ManagedTerminalPool::new(HashMap::new());
        let (tx, _rx) = broadcast::channel(32);
        let cwd = std::env::temp_dir();

        let created = pool
            .create_terminal(
                "s1",
                &PathBuf::from(&cwd),
                CreateTerminalParams {
                    session_id: "acp-1".into(),
                    command: "/bin/sh".into(),
                    args: vec!["-c".into(), "printf '你好世界-Sololab-ACP-Terminal'".into()],
                    env: Vec::new(),
                    cwd: None,
                    output_byte_limit: Some(64),
                },
                &tx,
            )
            .await
            .unwrap();

        let exit = pool.wait_for_exit(&created.terminal_id).await.unwrap();
        assert_eq!(exit.exit_code, Some(0));

        let out = pool.terminal_output(&created.terminal_id).unwrap();
        assert!(out.output.contains("Sololab-ACP-Terminal"));
        pool.release_terminal(&created.terminal_id).unwrap();
    }

    #[test]
    fn preserves_optional_timeline_metadata_without_inventing_decisions() {
        let normalize = |update| {
            let events = normalize_session_update("s1", &json!({"update": update}), None);
            serde_json::to_value(&events[0]).unwrap()
        };
        let msg = normalize(json!({"sessionUpdate":"agent_message_chunk",
            "_meta":{"codex":{"phase":"partial_answer"}}, "content":{"type":"text","text":"part"}}));
        assert_eq!(msg["phase"], "partial_answer");
        let tool =
            |meta| normalize(json!({"sessionUpdate":"tool_call", "toolCallId":"t", "_meta":meta}));
        assert_eq!(
            tool(json!({"is_mcp_tool_call":true}))["toolCall"]["isMcp"],
            true
        );
        let review =
            json!({"decision":"escalated","mode":"auto","trigger":{"type":"default_fallback"}});
        assert_eq!(
            tool(json!({"antigravity":{"autoReview":review}}))["toolCall"]["autoReview"],
            json!({"approved":false,"decision":"escalated","trigger":"default_fallback"})
        );
        assert!(
            tool(json!({"antigravity":{"autoReview":{"decision":"unknown","approved":true}}}))
                ["toolCall"]
                .get("autoReview")
                .is_none()
        );
        let review = json!({"approved":false,"trigger":"outside workspace"});
        assert_eq!(
            tool(json!({"antigravity":{"autoReview":review}}))["toolCall"]["autoReview"],
            review
        );
        assert!(
            tool(json!({"antigravity":{"autoReview":{"approved":"yes"}}}))["toolCall"]
                .get("autoReview")
                .is_none()
        );
    }

    #[test]
    fn provider_tool_results_and_reviews_survive_sparse_updates() {
        use sololab_protocol::AgentProviderId::{Agy, Codex};
        let tool = |provider, update| {
            let events = crate::session::normalize_provider_update(
                Some(&provider),
                "s",
                &json!({"update":update}),
                None,
            );
            serde_json::to_value(&events[0]).unwrap()["toolCall"].clone()
        };
        let mut end = json!({"sessionUpdate":"tool_call_update","toolCallId":"exec-1",
            "rawOutput":{"result":{"content":[{"type":"text","text":"probe"}],"structuredContent":{"value":1}},"error":null}});
        assert_eq!(tool(Codex, end.clone())["textOutput"], "probe");
        assert!(tool(Agy, end.clone())["textOutput"].is_null());
        end["content"] = json!([{"type":"content","content":{"type":"text","text":"canonical"}}]);
        assert_eq!(tool(Codex, end)["textOutput"], "canonical");
        let start = json!({"sessionUpdate":"tool_call","toolCallId":"call_1","kind":"execute","name":"call_mcp_tool"});
        assert_eq!(tool(Agy, start.clone())["isMcp"], true);
        assert!(tool(Codex, start)["isMcp"].is_null());
        for (status, decision) in [
            ("approved", json!(true)),
            ("denied", json!(false)),
            ("timedOut", Value::Null),
        ] {
            let review = json!({"sessionUpdate":"tool_call_update","toolCallId":"guardian_assessment:1",
                "status":"completed","rawOutput":{"review":{"status":status}}});
            assert_eq!(
                tool(Codex, review.clone())["autoReview"]["approved"],
                decision
            );
            assert!(tool(Agy, review)["autoReview"].is_null());
        }
    }

    #[test]
    fn pairs_only_explicit_codex_question_notes() {
        let mut schema = json!({"properties":{
            "question_0":{"type":"string","title":"选择","oneOf":[{"const":"猫","title":"猫"}]},
            "question_0_note":{"type":"string","_meta":{"codex":{"role":"user_note","questionId":"question_0"}}}
        }});
        let fields = parse_elicitation_fields(&schema);
        assert_eq!(fields.len(), 1);
        assert_eq!(fields[0].other_key.as_deref(), Some("question_0_note"));
        schema["properties"]["question_0_note"]["_meta"] = Value::Null;
        assert_eq!(parse_elicitation_fields(&schema).len(), 2);
    }

    #[test]
    fn session_provider_scopes_step_tools_and_terminal_extensions() {
        use sololab_protocol::AgentProviderId::{Agy, Codex};
        let normalize = |provider, update| {
            crate::session::normalize_provider_update(
                Some(&provider),
                "s",
                &json!({"update":update}),
                None,
            )
        };
        let steps = json!({"sessionUpdate":"tool_call", "toolCallId":"a", "name":"update_steps",
            "rawInput":{"steps":[{"title":"check","status":"pending"}]}});
        assert!(matches!(
            normalize(Agy, steps.clone())[0],
            WorkbenchEvent::PlanUpdated { .. }
        ));
        assert!(matches!(
            normalize(Codex, steps)[0],
            WorkbenchEvent::ToolCallUpdated { .. }
        ));
        let update = json!({"sessionUpdate":"tool_call_update","toolCallId":"t","_meta":{
            "terminal_output_delta":{"data":"last line"}, "terminal_exit":{"exit_code":2}
        }});
        let event = serde_json::to_value(&normalize(Codex, update.clone())[0]).unwrap();
        assert_eq!(event["toolCall"]["outputDelta"], "last line");
        assert_eq!(event["toolCall"]["exitStatus"]["exitCode"], 2);
        let event = serde_json::to_value(&normalize(Agy, update)[0]).unwrap();
        assert!(event["toolCall"].get("outputDelta").is_none());
    }

    #[test]
    fn agy_run_command_keeps_process_failure_separate_from_rpc_success() {
        use sololab_protocol::AgentProviderId;
        let mut payload = json!({"update":{
            "sessionUpdate":"tool_call_update","toolCallId":"call_1","name":"run_command",
            "kind":"execute","status":"completed","rawInput":{"CommandLine":"node test.mjs"},
            "rawOutput":{"exit_code":1,"output":"failure"},
            "content":[{"type":"content","content":{"type":"text","text":"failure"}}]
        }});
        let snapshot = |params: &Value| {
            let events = crate::session::normalize_provider_update(
                Some(&AgentProviderId::Agy),
                "s",
                params,
                None,
            );
            serde_json::to_value(&events[0]).unwrap()["toolCall"].clone()
        };
        let failed = snapshot(&payload);
        assert_eq!(failed["exitStatus"]["exitCode"], 1);
        assert_eq!(failed["textOutput"], "failure");
        payload["update"]["content"] = json!([]);
        payload["update"]["rawOutput"] = json!({"exit_code":0,"output":"pass"});
        let passed = snapshot(&payload);
        assert_eq!(passed["exitStatus"]["exitCode"], 0);
        assert_eq!(passed["textOutput"], "pass");
        payload["update"]["name"] = json!("some_mcp_tool");
        assert!(snapshot(&payload).get("exitStatus").is_none());
    }

    #[test]
    fn forwards_context_usage_and_optional_provider_details() {
        let normalize = |update| normalize_session_update("s1", &json!({"update": update}), None);
        let events = normalize(json!({
            "sessionUpdate":"usage_update", "used":123, "size":4096,
            "cost":{"currency":"USD","amount":0.02},
            "_meta":{"antigravity":{"turnUsage":{"inputTokens":90,"cachedReadTokens":12}}}
        }));
        assert_eq!(
            serde_json::to_value(events).unwrap(),
            json!([{
                "type":"usage_updated", "sessionId":"s1",
                "usage":{"used":123,"size":4096,"costUsd":0.02,"turnTokens":{"inputTokens":90,"cachedReadTokens":12}}
            }])
        );
        assert_eq!(
            normalize(json!({"sessionUpdate":"usage_update","used":0,"size":4096})).len(),
            1
        );
        assert!(normalize(json!({"sessionUpdate":"usage_update","used":10,"size":0})).is_empty());
        assert!(normalize(json!({"sessionUpdate":"usage_update","size":4096})).is_empty());
    }

    #[test]
    fn preserves_agent_image_content_for_the_desktop() {
        let events = normalize_session_update(
            "s1",
            &json!({"update": {
                "sessionUpdate": "agent_message_chunk",
                "content": {"type": "image", "mimeType": "image/png", "data": "iVBORw0KGgo="}
            }}),
            None,
        );
        assert_eq!(
            serde_json::to_value(&events[0]).unwrap(),
            json!({
                "type":"message_image", "sessionId":"s1", "mimeType":"image/png", "data":"iVBORw0KGgo="
            })
        );
    }

    #[test]
    fn preserves_user_and_tool_images_without_text_placeholders() {
        let image = json!({"type":"image","mimeType":"image/png","data":"iVBORw0KGgo="});
        let user = normalize_session_update(
            "s1",
            &json!({"update": {
                "sessionUpdate":"user_message_chunk", "content": image
            }}),
            None,
        );
        let tool = normalize_session_update(
            "s1",
            &json!({"update": {
                "sessionUpdate":"tool_call_update","toolCallId":"read-1",
                "content":[{"type":"content","content":image},
                           {"type":"content","content":{"type":"text","text":"caption"}}]
            }}),
            None,
        );
        let url = "data:image/png;base64,iVBORw0KGgo=";
        let user = serde_json::to_value(&user[0]).unwrap();
        let tool = serde_json::to_value(&tool[0]).unwrap();
        assert_eq!(user["imageUrl"], url);
        assert_eq!(user["text"], "");
        assert_eq!(tool["toolCall"]["imageUrls"], json!([url]));
        assert_eq!(tool["toolCall"]["textOutput"], "caption");
    }

    #[test]
    fn normalizes_session_update_chunks_commands_and_tool_diffs() {
        let msg_events = normalize_session_update(
            "s1",
            &json!({
                "sessionId": "acp-1",
                "update": {
                    "sessionUpdate": "agent_message_chunk",
                    "messageId": "m1",
                    "content": { "type": "text", "text": "Hello ACP" }
                }
            }),
            None,
        );
        assert!(matches!(
            &msg_events[0],
            WorkbenchEvent::MessageDelta { text, .. } if text == "Hello ACP"
        ));

        let tool_events = normalize_session_update(
            "s1",
            &json!({
                "sessionId": "acp-1",
                "update": {
                    "sessionUpdate": "tool_call_update",
                    "toolCallId": "tc-9",
                    "title": "Apply patch",
                    "status": "completed",
                    "content": [
                        {
                            "type": "diff",
                            "path": "src/lib.rs",
                            "oldText": "pub fn a() {}\n",
                            "newText": "pub fn b() {}\n"
                        }
                    ]
                }
            }),
            None,
        );
        assert_eq!(tool_events.len(), 2);
        assert!(matches!(
            &tool_events[0],
            WorkbenchEvent::FileDiffRecorded { .. }
        ));
        assert!(matches!(
            &tool_events[1],
            WorkbenchEvent::ToolCallUpdated { .. }
        ));
    }

    #[test]
    fn normalizes_agy_update_steps_and_acp_plan_events() {
        let normalize = |update| normalize_session_update("s1", &json!({ "update": update }), None);

        // 1. agy `update_steps` tool call becomes PlanUpdated without emitting a noisy raw tool row
        let agy_steps = normalize(json!({
            "sessionUpdate": "tool_call",
            "toolCallId": "call_steps_1",
            "name": "update_steps",
            "title": "Run update_steps",
            "kind": "other",
            "status": "completed",
            "rawInput": {
                "steps": [
                    { "status": "done", "title": "盘点消息流对话组件与代码实现" },
                    { "status": "in_progress", "title": "搭建展示板" },
                    { "status": "skipped", "title": "旧版兼容" },
                    { "status": "failed", "title": "截图验收" },
                    { "status": "pending", "title": "提交代码" }
                ]
            }
        }));
        assert_eq!(agy_steps.len(), 1);
        match &agy_steps[0] {
            WorkbenchEvent::PlanUpdated { entries, .. } => {
                let pairs: Vec<(&str, &str)> = entries
                    .iter()
                    .map(|e| (e.content.as_str(), e.status.as_str()))
                    .collect();
                assert_eq!(
                    pairs,
                    vec![
                        ("盘点消息流对话组件与代码实现", "completed"),
                        ("搭建展示板", "in_progress"),
                        ("旧版兼容", "skipped"),
                        ("截图验收", "failed"),
                        ("提交代码", "pending"),
                    ]
                );
            }
            other => panic!("Expected PlanUpdated, got {other:?}"),
        }

        // 2. Humanized title without `name` still normalizes when `rawInput` is purely `{ steps }`
        let humanized = normalize(json!({
            "sessionUpdate": "tool_call_update",
            "toolCallId": "call_steps_2",
            "title": "Update steps",
            "kind": "other",
            "status": "completed",
            "rawInput": {
                "steps": [{ "status": "done", "title": "完成验收" }]
            }
        }));
        assert_eq!(humanized.len(), 1);
        assert!(matches!(
            &humanized[0],
            WorkbenchEvent::PlanUpdated { entries, .. }
                if entries.len() == 1 && entries[0].status == "completed"
        ));

        // 3. `update_steps` pending without args yet is suppressed cleanly
        let partial = normalize(json!({
            "sessionUpdate": "tool_call",
            "toolCallId": "call_steps_3",
            "name": "update_steps",
            "title": "Run update_steps",
            "status": "pending"
        }));
        assert!(partial.is_empty());

        let failed = normalize(json!({
            "sessionUpdate":"tool_call_update", "toolCallId":"call_steps_3",
            "name":"update_steps", "status":"failed", "rawOutput":"invalid step",
            "rawInput":{"steps":[{"title":"Not applied","status":"done"}]}
        }));
        assert!(matches!(
            failed.as_slice(),
            [WorkbenchEvent::ToolCallUpdated { tool_call, .. }]
                if tool_call.text_output.as_deref() == Some("invalid step")
        ));

        // 4. `plan_update` and `plan_removed`
        let updated = normalize(json!({
            "sessionUpdate": "plan_update",
            "plan": {
                "entries": [{ "content": "Run tests", "status": "done" }]
            }
        }));
        assert!(matches!(
            &updated[0],
            WorkbenchEvent::PlanUpdated { entries, .. }
                if entries.len() == 1 && entries[0].status == "completed"
        ));

        let removed = normalize(json!({ "sessionUpdate": "plan_removed" }));
        assert!(matches!(
            &removed[0],
            WorkbenchEvent::PlanUpdated { entries, .. } if entries.is_empty()
        ));
    }
}
