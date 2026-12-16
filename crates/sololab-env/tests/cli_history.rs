use sololab_acp::session::{AcpSessionManager, StartSessionRequest};
use sololab_env::detector::{build_transport_for_agent, detect_all_agents};
use sololab_env::shell_path::build_acp_child_env;
use sololab_protocol::WorkbenchEvent;
use std::path::Path;

#[tokio::test]
#[ignore = "requires configured local CLIs and existing history"]
async fn list_and_replay_local_history_without_sending_a_prompt() {
    let manager = AcpSessionManager::new(build_acp_child_env());
    let mut failures = Vec::new();
    for agent in detect_all_agents(&[])
        .await
        .into_iter()
        .filter(|a| a.acp_ready)
    {
        let config = build_transport_for_agent(&agent, None, Default::default()).unwrap();
        let sessions = match AcpSessionManager::list_sessions(&config).await {
            Ok(sessions) => sessions,
            Err(error) => {
                eprintln!("{} list failed: {error}", agent.display_name);
                failures.push(agent.provider);
                continue;
            }
        };
        eprintln!("{}: {} sessions", agent.display_name, sessions.len());
        let Some(info) = sessions.iter().rev().find(|s| Path::new(&s.cwd).is_dir()) else {
            continue;
        };
        let request = StartSessionRequest {
            provider: agent.provider.clone(),
            workbench_session_id: None,
            transport: build_transport_for_agent(
                &agent,
                Some(info.cwd.clone()),
                Default::default(),
            )
            .unwrap(),
            workspace_root: info.cwd.clone().into(),
            auto_approve: false,
        };
        match manager.load_session(request, info.session_id.clone()).await {
            Ok((summary, history)) => {
                assert_eq!(summary.acp_session_id, info.session_id);
                eprintln!("read-only: {}", summary.read_only);
                let users = history
                    .iter()
                    .filter(|ev| matches!(ev, WorkbenchEvent::UserMessageDelta { .. }))
                    .count();
                let replies = history
                    .iter()
                    .filter(|ev| matches!(ev, WorkbenchEvent::MessageDelta { .. }))
                    .count();
                eprintln!(
                    "replay: {} events, {users} user chunks, {replies} assistant chunks",
                    history.len()
                );
                manager.close_session(&summary.session_id).await;
            }
            Err(error) => {
                eprintln!("{} load failed: {error}", agent.display_name);
                failures.push(agent.provider);
            }
        }
    }
    assert!(failures.is_empty(), "Failed providers: {failures:?}");
}
