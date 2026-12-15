//! Full-duplex stdio NDJSON JSON-RPC 2.0 transport (implemented in Phase 2).

#[derive(Debug, Default)]
pub struct AcpTransportConfig {
    pub program: String,
    pub args: Vec<String>,
    pub cwd: Option<String>,
}
