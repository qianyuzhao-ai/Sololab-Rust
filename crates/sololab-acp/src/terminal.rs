//! Managed ACP `terminal/*` subprocess pool.

#[derive(Debug, Default)]
pub struct ManagedTerminalPool;

impl ManagedTerminalPool {
    pub fn new() -> Self {
        Self
    }
}
