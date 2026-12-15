pub mod detector;
pub mod installer;
pub mod shell_path;

#[cfg(test)]
mod tests {
    use crate::detector::{detect_all_agents, verify_agent_handshake};
    use crate::installer::is_allowed_adapter_package;
    use crate::shell_path::{extract_between_markers, resolve_login_shell_path, which_in_path};
    use sololab_protocol::AgentProviderId;

    #[test]
    fn extracts_login_shell_path_ignoring_banner_noise() {
        let noisy_output = "Welcome to zsh!\n[mise] activated\n__SOLOLAB_PATH_START__/Users/test/.local/bin:/opt/homebrew/bin:/usr/bin__SOLOLAB_PATH_END__\nbye";
        let extracted =
            extract_between_markers(noisy_output, "__SOLOLAB_PATH_START__", "__SOLOLAB_PATH_END__");
        assert_eq!(
            extracted,
            Some("/Users/test/.local/bin:/opt/homebrew/bin:/usr/bin")
        );
    }

    #[test]
    fn resolves_path_and_locates_system_sh() {
        let path_env = resolve_login_shell_path();
        assert!(!path_env.is_empty());
        assert!(which_in_path("sh", &path_env).is_some());
    }

    #[test]
    fn enforces_adapter_package_allowlist() {
        assert!(is_allowed_adapter_package("@agentclientprotocol/codex-acp"));
        assert!(is_allowed_adapter_package("pi-acp"));
        assert!(!is_allowed_adapter_package("malicious-pkg; rm -rf /"));
    }

    #[tokio::test]
    async fn detects_installed_local_clis_and_verifies_real_acp_handshake() {
        let agents = detect_all_agents(&[]).await;
        assert_eq!(agents.len(), 4);

        // If `agy` is installed on this dev machine, verify real `agy acp` handshake succeeds end-to-end!
        if let Some(agy) = agents.iter().find(|a| a.provider == AgentProviderId::Agy) {
            if agy.acp_ready {
                let verified = verify_agent_handshake(agy).await;
                assert_eq!(
                    verified.handshake_ok,
                    Some(true),
                    "Real `agy acp` handshake failed: {:?}",
                    verified.diagnostic_message
                );
            }
        }

        // If `grok` is installed on this dev machine, verify real `grok agent stdio` handshake succeeds
        // despite `_x.ai/*` startup notifications arriving before `id: 1`!
        if let Some(grok) = agents.iter().find(|a| a.provider == AgentProviderId::Grok) {
            if grok.acp_ready {
                let verified = verify_agent_handshake(grok).await;
                assert_eq!(
                    verified.handshake_ok,
                    Some(true),
                    "Real `grok agent stdio` handshake failed: {:?}",
                    verified.diagnostic_message
                );
            }
        }
    }
}
