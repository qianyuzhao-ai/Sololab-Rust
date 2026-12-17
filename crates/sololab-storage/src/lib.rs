pub mod store;
pub use store::*;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn persists_preferences_and_projects_without_legacy_sessions() {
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

            store.set_theme_preference("dark".into()).unwrap();
            store.set_agy_plan(Some("AI Ultra 20x".into())).unwrap();
        }

        let path = temp_root.join("workbench-state.json");
        let mut old: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        old["sessions"] = serde_json::json!([{"title":"legacy"}]);
        std::fs::write(&path, serde_json::to_vec(&old).unwrap()).unwrap();
        let mut reloaded = LocalStore::load_or_default(temp_root.clone());
        assert_eq!(reloaded.theme_preference(), "dark");
        assert_eq!(reloaded.agy_plan(), Some("AI Ultra 20x"));
        reloaded.set_agy_plan(Some("  ".into())).unwrap();
        assert_eq!(reloaded.agy_plan(), None);
        let workspaces = reloaded.list_workspaces();
        assert_eq!(workspaces.len(), 1);
        assert!(reloaded.remove_workspace(&workspaces[0].id).unwrap());
        let saved: serde_json::Value =
            serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
        assert!(saved.get("sessions").is_none());

        let _ = std::fs::remove_dir_all(&temp_root);
    }
}
