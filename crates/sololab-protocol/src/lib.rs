pub mod acp;
pub mod events;
pub mod rpc;

pub use acp::*;
pub use events::*;
pub use rpc::*;

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn classifies_jsonrpc_request_response_and_vendor_notification() {
        let notif: RawRpcEnvelope = serde_json::from_value(json!({
            "jsonrpc": "2.0",
            "method": "_x.ai/settings/update",
            "params": { "dock_enabled": true }
        }))
        .unwrap();
        assert!(matches!(
            notif.classify(),
            Some(InboundRpcMessage::Notification { method, .. }) if method == "_x.ai/settings/update"
        ));

        let cb_req: RawRpcEnvelope = serde_json::from_value(json!({
            "jsonrpc": "2.0",
            "id": "req-42",
            "method": "session/request_permission",
            "params": { "sessionId": "s1" }
        }))
        .unwrap();
        assert!(matches!(
            cb_req.classify(),
            Some(InboundRpcMessage::Request { id: RpcId::String(id), method, .. })
                if id == "req-42" && method == "session/request_permission"
        ));

        let resp: RawRpcEnvelope = serde_json::from_value(json!({
            "jsonrpc": "2.0",
            "id": 1,
            "result": { "protocolVersion": 1 }
        }))
        .unwrap();
        assert!(matches!(
            resp.classify(),
            Some(InboundRpcMessage::Response { id: RpcId::Number(1), outcome: Ok(_) })
        ));
    }

    #[test]
    fn serializes_permission_outcome_per_acp_v1_wire_format() {
        let selected = RequestPermissionResult {
            outcome: RequestPermissionOutcome::Selected {
                option_id: "allow-once".to_string(),
            },
        };
        let v = serde_json::to_value(&selected).unwrap();
        assert_eq!(
            v,
            json!({
                "outcome": {
                    "outcome": "selected",
                    "optionId": "allow-once"
                }
            })
        );

        let cancelled = RequestPermissionResult {
            outcome: RequestPermissionOutcome::Cancelled,
        };
        assert_eq!(
            serde_json::to_value(&cancelled).unwrap(),
            json!({ "outcome": { "outcome": "cancelled" } })
        );
    }
}
