mod attachments;
mod browser;
#[cfg(unix)]
pub use browser::automation::run_stdio as run_browser_stdio;
mod canvas_files;
#[cfg(unix)]
pub mod canvas_mcp;
pub mod commands;
mod conversation_export;
#[cfg(target_os = "macos")]
mod fullscreen;
mod git;
#[cfg(unix)]
mod mcp;
pub mod memory;
mod message_image;
pub mod notes;
#[cfg(target_os = "macos")]
mod notifications;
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
    #[cfg(all(sololab_chromium, feature = "chromium-smoke"))]
    if !browser::native::smoke::isolated() {
        eprintln!("Run the smoke bundle only via its isolated verifier");
        return;
    }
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
    #[cfg(sololab_chromium)]
    let builder = builder.plugin(browser::native::plugin(&host_state));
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
                #[cfg(sololab_chromium)]
                browser::native::reset();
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
            #[cfg(all(sololab_chromium, feature = "chromium-smoke"))]
            browser::native::smoke::start(app)?;
            #[cfg(all(
                target_os = "macos",
                not(all(sololab_chromium, feature = "chromium-smoke"))
            ))]
            {
                voice::install(app.handle());
                screenshot::install(app.handle());
                if let Err(error) = usage_tray::setup(app) {
                    tracing::warn!(%error, "Could not create usage tray");
                } else {
                    usage::prefetch(app.handle());
                }
            }
            let app_handle = app.handle().clone();
            let mut rx = session_mgr_for_events.subscribe();
            tauri::async_runtime::spawn(async move {
                forward_acp_events(&mut rx, |event| {
                    let _ = app_handle.emit_to("main", "sololab://acp-event", event);
                    #[cfg(all(
                        target_os = "macos",
                        not(all(sololab_chromium, feature = "chromium-smoke"))
                    ))]
                    notifications::on_event(event);
                })
                .await;
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            #[cfg(target_os = "macos")]
            commands::title_bar_double_click,
            #[cfg(target_os = "macos")]
            voice::voice,
            #[cfg(target_os = "macos")]
            notifications::notification_preferences,
            #[cfg(target_os = "macos")]
            screenshot::screenshot,
            #[cfg(target_os = "macos")]
            screenshot::screenshot_config,
            usage::read_usage,
            usage::open_usage_settings,
            usage::hide_usage_panel,
            #[cfg(unix)]
            canvas_mcp::canvas_mcp_reply,
            #[cfg(sololab_chromium)]
            browser::native::commands::native_browser,
            #[cfg(sololab_chromium)]
            browser::native::commands::native_browser_layout,
            #[cfg(sololab_chromium)]
            browser::native::commands::native_browser_preference,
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
            message_image::read_message_video,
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
            conversation_export::export_conversation,
            notes::notes_request,
            memory::memory_request,
            memory::open_memory_folder,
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
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Ready = event {
                extern "C" {
                    fn sololab_install_dock_icon() -> bool;
                }
                // SAFETY: Ready runs on the AppKit main thread after Tauri sets the dev icon.
                if !unsafe { sololab_install_dock_icon() } {
                    eprintln!("Could not load DockDark.icns, keeping the default Dock icon");
                }
            }
            #[cfg(sololab_chromium)]
            match &event {
                // The notes close handler may still veto window close. Drain
                // Chromium only once the application itself requests exit.
                tauri::RunEvent::ExitRequested { api, .. } if browser::native::prevent_exit() => {
                    api.prevent_exit()
                }
                tauri::RunEvent::Exit => browser::native::shutdown(),
                _ => {}
            }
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

const ACP_EVENT_COALESCE_WINDOW: std::time::Duration = std::time::Duration::from_millis(16);

fn is_coalesceable_event(event: &sololab_protocol::WorkbenchEvent) -> bool {
    use sololab_protocol::WorkbenchEvent;
    matches!(
        event,
        WorkbenchEvent::MessageDelta { .. }
            | WorkbenchEvent::ThoughtDelta { .. }
            | WorkbenchEvent::TerminalOutputUpdated {
                exit_status: None,
                ..
            }
    )
}

fn try_coalesce_event(
    pending: &mut sololab_protocol::WorkbenchEvent,
    incoming: sololab_protocol::WorkbenchEvent,
) -> Result<(), sololab_protocol::WorkbenchEvent> {
    use sololab_protocol::WorkbenchEvent;
    match (pending, incoming) {
        (
            WorkbenchEvent::MessageDelta {
                session_id: ps,
                message_id: pm,
                phase: pp,
                text: pt,
            },
            WorkbenchEvent::MessageDelta {
                session_id: is,
                message_id: im,
                phase: ip,
                text: it,
            },
        ) if *ps == is && *pm == im && *pp == ip => {
            pt.push_str(&it);
            Ok(())
        }
        (
            WorkbenchEvent::ThoughtDelta {
                session_id: ps,
                message_id: pm,
                text: pt,
            },
            WorkbenchEvent::ThoughtDelta {
                session_id: is,
                message_id: im,
                text: it,
            },
        ) if *ps == is && *pm == im => {
            pt.push_str(&it);
            Ok(())
        }
        (
            WorkbenchEvent::TerminalOutputUpdated {
                session_id: ps,
                terminal_id: pt,
                command: pc,
                output: po,
                exit_status: None,
            },
            WorkbenchEvent::TerminalOutputUpdated {
                session_id: is,
                terminal_id: it,
                command: ic,
                output: io,
                exit_status: None,
            },
        ) if *ps == is && *pt == it => {
            *pc = ic;
            *po = io;
            Ok(())
        }
        (_, other) => Err(other),
    }
}

async fn forward_acp_events<F>(
    rx: &mut tokio::sync::broadcast::Receiver<sololab_protocol::WorkbenchEvent>,
    mut emit: F,
) where
    F: FnMut(&sololab_protocol::WorkbenchEvent),
{
    use tokio::sync::broadcast::error::RecvError;

    let mut pending: Option<sololab_protocol::WorkbenchEvent> = None;
    let mut deadline: Option<tokio::time::Instant> = None;

    loop {
        let flush_fut = async {
            if let Some(until) = deadline {
                tokio::time::sleep_until(until).await;
            } else {
                std::future::pending::<()>().await;
            }
        };

        tokio::select! {
            biased;
            received = rx.recv() => {
                match received {
                    Ok(event) => {
                        if let Some(mut buffered) = pending.take() {
                            match try_coalesce_event(&mut buffered, event) {
                                Ok(()) => {
                                    pending = Some(buffered);
                                }
                                Err(next) => {
                                    emit(&buffered);
                                    deadline = None;
                                    if is_coalesceable_event(&next) {
                                        pending = Some(next);
                                        deadline = Some(tokio::time::Instant::now() + ACP_EVENT_COALESCE_WINDOW);
                                    } else {
                                        emit(&next);
                                    }
                                }
                            }
                        } else if is_coalesceable_event(&event) {
                            pending = Some(event);
                            deadline = Some(tokio::time::Instant::now() + ACP_EVENT_COALESCE_WINDOW);
                        } else {
                            emit(&event);
                        }
                    }
                    Err(RecvError::Lagged(count)) => {
                        tracing::warn!(count, "ACP events skipped");
                    }
                    Err(RecvError::Closed) => {
                        if let Some(buffered) = pending.take() {
                            emit(&buffered);
                        }
                        break;
                    }
                }
            }
            _ = flush_fut => {
                if let Some(buffered) = pending.take() {
                    emit(&buffered);
                }
                deadline = None;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{allow_webview_navigation, forward_acp_events};
    use sololab_protocol::WorkbenchEvent;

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

    #[tokio::test]
    async fn coalesces_consecutive_deltas_and_preserves_event_order() {
        let (tx, mut rx) = tokio::sync::broadcast::channel(32);
        tx.send(WorkbenchEvent::MessageDelta {
            phase: None,
            session_id: "s1".into(),
            message_id: Some("m1".into()),
            text: "Hel".into(),
        })
        .unwrap();
        tx.send(WorkbenchEvent::MessageDelta {
            phase: None,
            session_id: "s1".into(),
            message_id: Some("m1".into()),
            text: "lo ".into(),
        })
        .unwrap();
        tx.send(WorkbenchEvent::MessageDelta {
            phase: None,
            session_id: "s1".into(),
            message_id: Some("m1".into()),
            text: "world".into(),
        })
        .unwrap();
        tx.send(WorkbenchEvent::TurnCompleted {
            session_id: "s1".into(),
            stop_reason: "end_turn".into(),
            turn_tokens: None,
        })
        .unwrap();
        drop(tx);

        let mut emitted = Vec::new();
        forward_acp_events(&mut rx, |ev| emitted.push(ev.clone())).await;

        assert_eq!(emitted.len(), 2);
        match &emitted[0] {
            WorkbenchEvent::MessageDelta { text, .. } => assert_eq!(text, "Hello world"),
            other => panic!("expected merged MessageDelta, got {other:?}"),
        }
        assert!(matches!(emitted[1], WorkbenchEvent::TurnCompleted { .. }));
    }
}
