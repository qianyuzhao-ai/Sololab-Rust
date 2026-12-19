//! `elicitation/create` suspension, JSON Schema form parsing, and cancellation broker.

use chrono::Utc;
use serde_json::Value;
use sololab_protocol::{
    ElicitationCreateParams, ElicitationField, ElicitationFieldKind, ElicitationOptionItem,
    ElicitationResult, PendingElicitationRequest, RpcError, WorkbenchEvent,
};
use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use tokio::sync::{broadcast, oneshot};
use uuid::Uuid;

struct WaitingElicitation {
    session_id: String,
    responder: oneshot::Sender<ElicitationResult>,
}

pub struct ElicitationBroker {
    waiting: Mutex<HashMap<String, WaitingElicitation>>,
}

impl Default for ElicitationBroker {
    fn default() -> Self {
        Self::new()
    }
}

impl ElicitationBroker {
    pub fn new() -> Self {
        Self {
            waiting: Mutex::new(HashMap::new()),
        }
    }

    pub fn cancel_session(&self, session_id: &str) -> Vec<(String, ElicitationResult)> {
        let mut resolved = Vec::new();
        if let Ok(mut waiting) = self.waiting.lock() {
            let matching_ids: Vec<String> = waiting
                .iter()
                .filter(|(_, item)| item.session_id == session_id)
                .map(|(id, _)| id.clone())
                .collect();

            for id in matching_ids {
                if let Some(entry) = waiting.remove(&id) {
                    let response = ElicitationResult::cancelled();
                    let _ = entry.responder.send(response.clone());
                    resolved.push((id, response));
                }
            }
        }
        resolved
    }

    pub fn resolve(&self, elicitation_id: &str, response: ElicitationResult) -> Option<String> {
        let entry = self
            .waiting
            .lock()
            .ok()
            .and_then(|mut map| map.remove(elicitation_id))?;

        let session_id = entry.session_id.clone();
        let _ = entry.responder.send(response);
        Some(session_id)
    }

    pub async fn handle_elicitation_request(
        &self,
        workbench_session_id: &str,
        params: ElicitationCreateParams,
        event_tx: &broadcast::Sender<WorkbenchEvent>,
    ) -> Result<ElicitationResult, RpcError> {
        if let Some(mode) = params.mode.as_deref() {
            if mode != "form" {
                return Err(RpcError::invalid_params(format!(
                    "Unsupported elicitation mode: {mode}"
                )));
            }
        }

        let elicitation_id = Uuid::new_v4().to_string();
        let (tx, rx) = oneshot::channel();

        let request = PendingElicitationRequest {
            elicitation_id: elicitation_id.clone(),
            session_id: workbench_session_id.to_string(),
            tool_call_id: params.tool_call_id,
            message: params.message,
            fields: parse_elicitation_fields(&params.requested_schema),
            created_at: Utc::now().to_rfc3339(),
        };

        if let Ok(mut waiting) = self.waiting.lock() {
            waiting.insert(
                elicitation_id.clone(),
                WaitingElicitation {
                    session_id: workbench_session_id.to_string(),
                    responder: tx,
                },
            );
        }

        let _ = event_tx.send(WorkbenchEvent::ElicitationRequested {
            session_id: workbench_session_id.to_string(),
            request,
        });

        let response = rx.await.unwrap_or_else(|_| ElicitationResult::cancelled());
        let _ = event_tx.send(WorkbenchEvent::ElicitationResolved {
            session_id: workbench_session_id.to_string(),
            elicitation_id,
            response: response.clone(),
        });

        Ok(response)
    }
}

pub fn parse_elicitation_fields(schema: &Value) -> Vec<ElicitationField> {
    let Some(properties) = schema.get("properties").and_then(Value::as_object) else {
        return Vec::new();
    };
    let required: HashSet<&str> = schema
        .get("required")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect();

    // Detect optional `<key>_other` companion string fields paired with select fields (used by `agy acp`).
    let mut consumed_other_keys = HashSet::new();
    let mut paired_other: HashMap<String, (String, Option<String>)> = HashMap::new();
    for (key, prop) in properties {
        if !is_select_schema(prop) {
            continue;
        }
        // Async Codex forms identify their companion note explicitly.
        // Preserve the wire key so the reply goes back to the right question.
        let note_key = format!("{key}_note");
        let other_key = if properties.get(&note_key).is_some_and(|note| {
            note.pointer("/_meta/codex/role").and_then(Value::as_str) == Some("user_note")
                && note
                    .pointer("/_meta/codex/questionId")
                    .and_then(Value::as_str)
                    == Some(key.as_str())
        }) {
            note_key
        } else {
            format!("{key}_other")
        };
        if required.contains(other_key.as_str()) {
            continue;
        }
        if let Some(other_prop) = properties.get(&other_key) {
            if is_plain_string_schema(other_prop) {
                let placeholder = other_prop
                    .get("description")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty() && !s.starts_with("Optional free-form answer to:"))
                    .map(str::to_owned);
                consumed_other_keys.insert(other_key.clone());
                paired_other.insert(key.clone(), (other_key, placeholder));
            }
        }
    }

    let mut fields = Vec::new();
    for (key, prop) in properties {
        if consumed_other_keys.contains(key) {
            continue;
        }
        let label = prop
            .get("title")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(key)
            .to_string();
        let description = prop
            .get("description")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let default_value = prop.get("default").cloned();
        let is_required = required.contains(key.as_str());

        let (kind, options, integer_only) = classify_field(prop);
        let (other_key, other_placeholder) = paired_other
            .remove(key)
            .map(|(k, p)| (Some(k), p))
            .unwrap_or((None, None));

        fields.push(ElicitationField {
            key: key.clone(),
            label,
            description,
            kind,
            required: is_required,
            options,
            other_key,
            other_placeholder,
            default_value,
            integer_only,
            minimum: prop.get("minimum").and_then(Value::as_f64),
            maximum: prop.get("maximum").and_then(Value::as_f64),
        });
    }

    fields
}

fn is_select_schema(prop: &Value) -> bool {
    let kind = prop.get("type").and_then(Value::as_str);
    if kind == Some("array") {
        let items = prop.get("items");
        return items
            .and_then(|i| {
                i.get("anyOf")
                    .or_else(|| i.get("oneOf"))
                    .or_else(|| i.get("enum"))
            })
            .and_then(Value::as_array)
            .is_some();
    }
    prop.get("oneOf")
        .or_else(|| prop.get("enum"))
        .and_then(Value::as_array)
        .is_some()
}

fn is_plain_string_schema(prop: &Value) -> bool {
    prop.get("type").and_then(Value::as_str) == Some("string")
        && prop.get("oneOf").is_none()
        && prop.get("enum").is_none()
}

fn classify_field(prop: &Value) -> (ElicitationFieldKind, Vec<ElicitationOptionItem>, bool) {
    let schema_type = prop.get("type").and_then(Value::as_str);

    if schema_type == Some("array") {
        if let Some(items) = prop.get("items") {
            let options = extract_options(items);
            if !options.is_empty() {
                return (ElicitationFieldKind::MultiSelect, options, false);
            }
        }
    }

    let single_options = extract_options(prop);
    if !single_options.is_empty() {
        return (ElicitationFieldKind::SingleSelect, single_options, false);
    }

    match schema_type {
        Some("boolean") => (ElicitationFieldKind::Boolean, Vec::new(), false),
        Some("integer") => (ElicitationFieldKind::Number, Vec::new(), true),
        Some("number") => (ElicitationFieldKind::Number, Vec::new(), false),
        _ => (ElicitationFieldKind::Text, Vec::new(), false),
    }
}

fn extract_options(schema: &Value) -> Vec<ElicitationOptionItem> {
    if let Some(entries) = schema
        .get("oneOf")
        .or_else(|| schema.get("anyOf"))
        .and_then(Value::as_array)
    {
        let mut out = Vec::new();
        for entry in entries {
            let Some(id) = scalar_to_string(entry.get("const")) else {
                continue;
            };
            let raw_title = entry.get("title").and_then(Value::as_str).unwrap_or(&id);
            let (label, recommended) = parse_recommended_label(raw_title);
            let description = entry
                .get("description")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_owned);
            out.push(ElicitationOptionItem {
                id,
                label,
                description,
                recommended,
            });
        }
        return out;
    }

    if let Some(values) = schema.get("enum").and_then(Value::as_array) {
        let names = schema.get("enumNames").and_then(Value::as_array);
        let mut out = Vec::new();
        for (idx, val) in values.iter().enumerate() {
            let Some(id) = scalar_to_string(Some(val)) else {
                continue;
            };
            let raw_title = names
                .and_then(|arr| arr.get(idx))
                .and_then(Value::as_str)
                .unwrap_or(&id);
            let (label, recommended) = parse_recommended_label(raw_title);
            out.push(ElicitationOptionItem {
                id,
                label,
                description: None,
                recommended,
            });
        }
        return out;
    }

    Vec::new()
}

fn scalar_to_string(value: Option<&Value>) -> Option<String> {
    match value? {
        Value::String(s) => Some(s.clone()),
        Value::Number(n) => Some(n.to_string()),
        Value::Bool(b) => Some(b.to_string()),
        _ => None,
    }
}

fn parse_recommended_label(raw: &str) -> (String, bool) {
    let trimmed = raw.trim();
    for prefix in [
        "(Recommended)",
        "(recommended)",
        "（Recommended）",
        "(推荐)",
        "（推荐）",
    ] {
        if let Some(rest) = trimmed.strip_prefix(prefix) {
            let cleaned = rest.trim();
            if !cleaned.is_empty() {
                return (cleaned.to_string(), true);
            }
        }
    }
    (trimmed.to_string(), false)
}
