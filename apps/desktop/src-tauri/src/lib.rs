mod attachments;
mod browser;
#[cfg(unix)]
pub use browser::automation::run_stdio as run_browser_stdio;
mod canvas_files;
#[cfg(unix)]
pub mod canvas_mcp;
pub mod commands;
#[cfg(target_os = "macos")]
mod fullscreen;
mod git;
#[cfg(unix)]
mod mcp;
mod message_image;
pub mod notes;
mod project_context;
mod project_processes;
#[cfg(target_os = "macos")]
mod screenshot;
mod terminal;
mod usage;
#[cfg(target_os = "macos")]
mod usage_tray;
#[cfg(target_os = "macos")]
mod voice;

use commands::*;
use std::sync::Arc;
use tauri::{Emitter, Manager};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "sololab=info,tauri=info".into()),
        )
        .try_init();

    #[cfg(unix)]
    let builder = tauri::Builder::default().manage(canvas_mcp::Pending::default());
    #[cfg(not(unix))]
    let builder = tauri::Builder::default();
    let host_state = DesktopHostState::default();
    let session_mgr_for_events = Arc::clone(&host_state.session_manager);
    let session_mgr_for_exit = Arc::clone(&host_state.session_manager);

    let context = tauri::generate_context!();
    let dev_url = tauri::is_dev()
        .then(|| context.config().build.dev_url.clone())
        .flatten();
    #[cfg(target_os = "macos")]
    let context = {
        use tauri::utils::{config::WindowEffectsConfig, WindowEffect, WindowEffectState};

        let mut context = context;
        if let Some(window) = context
            .config_mut()
            .app
            .windows
            .iter_mut()
            .find(|w| w.label == "main")
        {
            window.transparent = true;
            window.window_effects = Some(WindowEffectsConfig {
                effects: vec![WindowEffect::Sidebar],
                state: Some(WindowEffectState::Active),
                ..Default::default()
            });
            if let Ok(store) = host_state.store.lock() {
                window.theme = native_theme(store.theme_preference());
            }
        }
        context
    };

    builder
        .plugin(navigation_guard_plugin(dev_url))
        .manage(host_state)
        .manage(usage::Cache::default())
        .manage(terminal::Terminals::default())
        .manage(browser::AgentBrowserManager::default())
        .on_window_event(|window, event| {
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
                #[cfg(target_os = "macos")]
                let _ = window.run_on_main_thread(|| {
                    voice::reset_composer();
                    screenshot::reset();
                });
                if let Some(panel) = window.get_webview_window("usage") {
                    let _ = panel.destroy();
                }
            }
        })
        .on_page_load(|webview, payload| {
            if webview.label() == "main"
                && matches!(payload.event(), tauri::webview::PageLoadEvent::Started)
            {
                webview.state::<terminal::Terminals>().close_all();
                #[cfg(target_os = "macos")]
                let _ = webview.run_on_main_thread(|| {
                    voice::reset_composer();
                    screenshot::reset();
                });
                webview
                    .state::<browser::AgentBrowserManager>()
                    .detach_all_streams();
            }
        })
        .setup(move |app| {
            #[cfg(target_os = "macos")]
            fullscreen::observe(app)?;
            #[cfg(target_os = "macos")]
            if let Some(main) = app.get_webview_window("main") {
                main.with_webview(|webview| {
                    extern "C" {
                        fn sololab_follow_display(view: *const std::ffi::c_void) -> bool;
                    }
                    // SAFETY: Tauri passes the live WKWebView on the UI thread.
                    if !unsafe { sololab_follow_display(webview.inner().cast()) } {
                        tracing::debug!("Using default WebKit refresh policy");
                    }
                })?;
            }
            #[cfg(target_os = "macos")]
            voice::install(app.handle());
            #[cfg(target_os = "macos")]
            screenshot::install(app.handle());
            #[cfg(target_os = "macos")]
            if let Err(error) = usage_tray::setup(app) {
                tracing::warn!(%error, "Could not create usage tray");
            } else {
                usage::prefetch(app.handle());
            }
            let app_handle = app.handle().clone();
            let mut rx = session_mgr_for_events.subscribe();
            tauri::async_runtime::spawn(async move {
                use tokio::sync::broadcast::error::RecvError;
                loop {
                    match rx.recv().await {
                        Ok(event) => {
                            let _ = app_handle.emit("sololab://acp-event", &event);
                        }
                        Err(RecvError::Lagged(count)) => {
                            tracing::warn!(count, "ACP events skipped")
                        }
                        Err(RecvError::Closed) => break,
                    }
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            #[cfg(target_os = "macos")]
            commands::title_bar_double_click,
            #[cfg(target_os = "macos")]
            voice::voice,
            #[cfg(target_os = "macos")]
            screenshot::screenshot,
            #[cfg(target_os = "macos")]
            screenshot::screenshot_config,
            usage::read_usage,
            usage::open_usage_settings,
            usage::hide_usage_panel,
            #[cfg(unix)]
            canvas_mcp::canvas_mcp_reply,
            browser::browser_env_status,
            browser::browser_install,
            browser::browser_resolve_session,
            browser::browser_has_active_page,
            browser::browser_get_security,
            browser::browser_set_security,
            browser::browser_attach,
            browser::browser_detach,
            browser::browser_input,
            browser::browser_command,
            browser::automation::browser_control,
            terminal::open_terminal,
            terminal::read_terminal,
            terminal::write_terminal,
            terminal::resize_terminal,
            terminal::close_terminal,
            list_agent_presets,
            probe_agent_handshake,
            install_acp_adapter,
            launch_cli_login_in_terminal,
            pick_workspace_directory,
            attachments::pick_attachment_files,
            attachments::resolve_pasteboard_file_paths,
            attachments::stage_oversized_attachment,
            attachments::read_attachment_image,
            list_workspaces,
            message_image::read_message_image,
            add_workspace,
            remove_workspace,
            list_acp_sessions,
            set_codex_archived,
            load_acp_session,
            upsert_custom_agent,
            remove_custom_agent,
            get_theme_preference,
            set_theme_preference,
            get_agy_plan_preference,
            set_agy_plan_preference,
            start_acp_session,
            send_acp_prompt,
            notes::notes_request,
            canvas_files::load_canvas_library,
            canvas_files::save_canvas_library,
            project_context::project_context,
            project_processes::list_project_processes,
            project_processes::stop_project_process,
            project_context::switch_project_branch,
            git::git_snapshot,
            git::git_commit_detail,
            git::git_diff,
            git::git_commit,
            git::git_discard_file,
            git::git_checkout_branch,
            git::git_pull,
            git::git_push,
            cancel_acp_prompt,
            set_acp_mode,
            set_acp_model,
            set_acp_speed,
            set_session_auto_approve,
            resolve_acp_permission,
            resolve_acp_elicitation,
            rollback_acp_file_change,
            close_acp_session,
        ])
        .build(context)
        .expect("error while building Sololab desktop application")
        .run(move |app_handle, event| {
            if let tauri::RunEvent::Exit = event {
                #[cfg(target_os = "macos")]
                screenshot::close_pins();
                app_handle.state::<terminal::Terminals>().close_all();
                let browser_mgr = app_handle.state::<browser::AgentBrowserManager>();
                let mgr = Arc::clone(&session_mgr_for_exit);
                tauri::async_runtime::block_on(async move {
                    browser_mgr.close_all_sessions().await;
                    mgr.shutdown_all().await;
                });
            }
        });
}

fn allow_webview_navigation(url: &tauri::Url, dev_url: Option<&tauri::Url>) -> bool {
    match url.scheme() {
        "tauri" => url.host_str() == Some("localhost"),
        "about" => matches!(url.path(), "blank" | "srcdoc"),
        "http" | "https" => {
            if url.host_str() == Some("tauri.localhost") {
                return true;
            }
            dev_url.is_some_and(|allowed| allowed.origin() == url.origin())
        }
        _ => false,
    }
}

fn navigation_guard_plugin<R: tauri::Runtime>(
    dev_url: Option<tauri::Url>,
) -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("sololab-navigation-guard")
        .on_navigation(move |webview, url| {
            let allowed = allow_webview_navigation(url, dev_url.as_ref());
            if !allowed {
                tracing::debug!(
                    webview = webview.label(),
                    %url,
                    "Blocked external webview navigation"
                );
            }
            allowed
        })
        .build()
}

#[cfg(test)]
mod tests {
    use super::allow_webview_navigation;

    fn parse(raw: &str) -> tauri::Url {
        tauri::Url::parse(raw).expect("valid url")
    }

    #[test]
    fn allows_app_origins_and_embedded_iframes() {
        let dev = parse("http://localhost:1420");
        assert!(allow_webview_navigation(&parse("tauri://localhost/"), None));
        assert!(allow_webview_navigation(
            &parse("tauri://localhost/index.html#usage"),
            None
        ));
        assert!(allow_webview_navigation(
            &parse("https://tauri.localhost/index.html"),
            None
        ));
        assert!(allow_webview_navigation(&parse("about:blank"), None));
        assert!(allow_webview_navigation(&parse("about:srcdoc"), None));
        assert!(allow_webview_navigation(
            &parse("about:srcdoc#step-2"),
            None
        ));
        assert!(allow_webview_navigation(
            &parse("http://localhost:1420/"),
            Some(&dev)
        ));
        assert!(allow_webview_navigation(
            &parse("http://localhost:1420/index.html#usage"),
            Some(&dev)
        ));
    }

    #[test]
    fn blocks_dropped_files_and_external_urls() {
        let dev = parse("http://localhost:1420");
        assert!(!allow_webview_navigation(
            &parse("file:///Users/demo/Desktop/photo.png"),
            Some(&dev)
        ));
        assert!(!allow_webview_navigation(
            &parse("file:///Users/demo/Movies/clip.mp4"),
            None
        ));
        assert!(!allow_webview_navigation(
            &parse("https://example.com/image.png"),
            Some(&dev)
        ));
        assert!(!allow_webview_navigation(
            &parse("http://localhost:1420/"),
            None
        ));
        assert!(!allow_webview_navigation(
            &parse("http://localhost:3000/"),
            Some(&dev)
        ));
        assert!(!allow_webview_navigation(
            &parse("data:image/png;base64,AAAA"),
            Some(&dev)
        ));
        assert!(!allow_webview_navigation(
            &parse("blob:http://localhost:1420/1234"),
            Some(&dev)
        ));
    }
}
