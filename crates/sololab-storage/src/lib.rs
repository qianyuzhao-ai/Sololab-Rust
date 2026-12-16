pub mod store;
pub use store::*;

#[cfg(test)]
mod tests {
    use super::*;
    use sololab_protocol::{AgentProviderId, SavedSessionRecord};

    #[test]
    fn persists_workspaces_sessions_and_custom_agents_atomically() {
        let temp_root =
            std::env::temp_dir().join(format!("sololab-store-test-{}", uuid::Uuid::new_v4()));
        let project_dir = temp_root.join("demo-repo");
        std::fs::create_dir_all(&project_dir).unwrap();

        {
            let mut store = LocalStore::load_or_default(temp_root.clone());
            let ws1 = store
                .add_workspace(&project_dir.to_string_lossy(), None)
                .unwrap();
            assert_eq!(ws1.name, "demo-repo");

            // Adding same path deduplicates cleanly
            let ws_dup = store
                .add_workspace(&project_dir.to_string_lossy(), Some("Ignored".into()))
                .unwrap();
            assert_eq!(ws1.id, ws_dup.id);
            assert_eq!(store.list_workspaces().len(), 1);

            store
                .upsert_session(SavedSessionRecord {
                    id: "sess-1".into(),
                    acp_session_id: Some("acp-99".into()),
                    workspace_id: Some(ws1.id.clone()),
                    provider: AgentProviderId::Agy,
                    title: "Refactor parser".into(),
                    cwd: ws1.root_path.clone(),
                    current_mode_id: Some("default".into()),
                    current_model_id: None,
                    created_at: "2026-12-15T00:00:00Z".into(),
                    updated_at: "2026-12-15T00:00:00Z".into(),
                })
                .unwrap();
            let mut independent = store.list_sessions(None).pop().unwrap();
            independent.id = "independent".into();
            independent.workspace_id = None;
            store.upsert_session(independent).unwrap();
            store.set_theme_preference("dark".into()).unwrap();
        }

        // Reload from disk and verify integrity
        let mut reloaded = LocalStore::load_or_default(temp_root.clone());
        assert_eq!(reloaded.theme_preference(), "dark");
        let workspaces = reloaded.list_workspaces();
        assert_eq!(workspaces.len(), 1);
        assert_eq!(reloaded.list_sessions(Some(&workspaces[0].id)).len(), 1);

        // Removing workspace cascades to its sessions
        assert!(reloaded.remove_workspace(&workspaces[0].id).unwrap());
        let remaining = reloaded.list_sessions(None);
        assert_eq!(remaining.len(), 1);
        assert_eq!(remaining[0].id, "independent");
        assert_eq!(remaining[0].workspace_id, None);

        let _ = std::fs::remove_dir_all(&temp_root);
    }
}
