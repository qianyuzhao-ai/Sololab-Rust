use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const JSONRPC_VERSION: &str = "2.0";
pub const RPC_PARSE_ERROR: i64 = -32700;
pub const RPC_INVALID_REQUEST: i64 = -32600;
pub const RPC_METHOD_NOT_FOUND: i64 = -32601;
pub const RPC_INVALID_PARAMS: i64 = -32602;
pub const RPC_INTERNAL_ERROR: i64 = -32603;

/// JSON-RPC 2.0 request ID (supports both integer and string IDs per spec).
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(untagged)]
pub enum RpcId {
    Number(i64),
    String(String),
}

/// Raw JSON-RPC 2.0 envelope capable of classifying Client/Server Requests,
/// Responses, and Notifications (including vendor-specific extensions like `_x.ai/*`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RawRpcEnvelope {
    #[serde(default = "default_jsonrpc")]
    pub jsonrpc: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<RpcId>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub method: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub params: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<RpcError>,
}

fn default_jsonrpc() -> String {
    JSONRPC_VERSION.to_string()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RpcError {
    pub code: i64,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<Value>,
}

impl RpcError {
    pub fn new(code: i64, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            data: None,
        }
    }

    pub fn method_not_found(method: &str) -> Self {
        Self::new(RPC_METHOD_NOT_FOUND, format!("Method not found: {method}"))
    }

    pub fn invalid_params(msg: impl Into<String>) -> Self {
        Self::new(RPC_INVALID_PARAMS, msg)
    }

    pub fn internal(msg: impl Into<String>) -> Self {
        Self::new(RPC_INTERNAL_ERROR, msg)
    }
}

/// Classified inbound JSON-RPC 2.0 message from an ACP agent subprocess.
#[derive(Debug, Clone)]
pub enum InboundRpcMessage {
    /// Agent -> Client callback request (`session/request_permission`, `fs/*`, `terminal/*`).
    Request {
        id: RpcId,
        method: String,
        params: Option<Value>,
    },
    /// Agent -> Client response matching an outbound request ID.
    Response {
        id: RpcId,
        outcome: Result<Value, RpcError>,
    },
    /// Agent -> Client one-way notification (`session/update`, `_x.ai/*`, etc.).
    Notification {
        method: String,
        params: Option<Value>,
    },
}

impl RawRpcEnvelope {
    pub fn request(id: RpcId, method: impl Into<String>, params: Option<Value>) -> Self {
        Self {
            jsonrpc: JSONRPC_VERSION.to_string(),
            id: Some(id),
            method: Some(method.into()),
            params,
            result: None,
            error: None,
        }
    }

    pub fn notification(method: impl Into<String>, params: Option<Value>) -> Self {
        Self {
            jsonrpc: JSONRPC_VERSION.to_string(),
            id: None,
            method: Some(method.into()),
            params,
            result: None,
            error: None,
        }
    }

    pub fn success_response(id: RpcId, result: Value) -> Self {
        Self {
            jsonrpc: JSONRPC_VERSION.to_string(),
            id: Some(id),
            method: None,
            params: None,
            result: Some(result),
            error: None,
        }
    }

    pub fn error_response(id: RpcId, error: RpcError) -> Self {
        Self {
            jsonrpc: JSONRPC_VERSION.to_string(),
            id: Some(id),
            method: None,
            params: None,
            result: None,
            error: Some(error),
        }
    }

    pub fn classify(self) -> Option<InboundRpcMessage> {
        match (self.id, self.method, self.result, self.error) {
            (Some(id), Some(method), _, _) => Some(InboundRpcMessage::Request {
                id,
                method,
                params: self.params,
            }),
            (Some(id), None, _, Some(err)) => Some(InboundRpcMessage::Response {
                id,
                outcome: Err(err),
            }),
            (Some(id), None, result, None) => Some(InboundRpcMessage::Response {
                id,
                outcome: Ok(result.unwrap_or(Value::Null)),
            }),
            (None, Some(method), _, _) => Some(InboundRpcMessage::Notification {
                method,
                params: self.params,
            }),
            _ => None,
        }
    }
}
