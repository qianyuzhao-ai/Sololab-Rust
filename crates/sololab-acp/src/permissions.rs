//! `session/request_permission` suspension & resolution broker.

#[derive(Debug, Default)]
pub struct PermissionBroker;

impl PermissionBroker {
    pub fn new() -> Self {
        Self
    }
}
