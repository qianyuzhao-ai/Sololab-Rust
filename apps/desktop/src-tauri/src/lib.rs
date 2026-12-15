pub mod commands;

use commands::{list_agent_presets, list_workspaces, DesktopHostState};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "sololab=info,tauri=info".into()),
        )
        .try_init();

    tauri::Builder::default()
        .manage(DesktopHostState::default())
        .invoke_handler(tauri::generate_handler![
            list_agent_presets,
            list_workspaces,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Sololab desktop application");
}
