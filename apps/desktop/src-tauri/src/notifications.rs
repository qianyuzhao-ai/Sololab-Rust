use sololab_protocol::WorkbenchEvent;

extern "C" {
    fn sololab_notification_preference(completion: bool, write: bool, enabled: bool) -> bool;
    fn sololab_notify(completion: bool);
}

#[derive(serde::Serialize, serde::Deserialize)]
pub struct Preferences {
    choice: bool,
    completion: bool,
}

#[tauri::command]
pub fn notification_preferences(
    window: tauri::WebviewWindow,
    preferences: Option<Preferences>,
) -> Result<Preferences, String> {
    if window.label() != "main" {
        return Err("仅限主窗口".into());
    }
    let write = preferences.is_some();
    let values = preferences.unwrap_or(Preferences {
        choice: true,
        completion: true,
    });
    unsafe {
        Ok(Preferences {
            choice: sololab_notification_preference(false, write, values.choice),
            completion: sololab_notification_preference(true, write, values.completion),
        })
    }
}

#[derive(Debug, PartialEq)]
enum Notice {
    Choice,
    Completion,
}

fn notice(event: &WorkbenchEvent) -> Option<Notice> {
    match event {
        WorkbenchEvent::PermissionRequested { .. }
        | WorkbenchEvent::ElicitationRequested { .. } => Some(Notice::Choice),
        WorkbenchEvent::TurnCompleted { stop_reason, .. } if stop_reason == "end_turn" => {
            Some(Notice::Completion)
        }
        _ => None,
    }
}

pub fn on_event(event: &WorkbenchEvent) {
    if let Some(kind) = notice(event) {
        unsafe { sololab_notify(kind == Notice::Completion) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_successful_turns_notify_completion() {
        for reason in ["cancelled", "max_tokens", "refusal", "end_turn"] {
            let event = WorkbenchEvent::TurnCompleted {
                session_id: "s".into(),
                stop_reason: reason.into(),
                turn_tokens: None,
            };
            assert_eq!(
                notice(&event),
                (reason == "end_turn").then_some(Notice::Completion)
            );
        }
    }

    #[test]
    fn approvals_and_questions_notify_choice() {
        for kind in ["permission_requested", "elicitation_requested"] {
            let event = serde_json::from_value(serde_json::json!({
                "type": kind, "sessionId": "s",
                "request": {
                    "sessionId": "s", "approvalId": "a", "elicitationId": "e", "title": "test",
                    "message": "test", "fields": [], "locations": [], "options": [], "createdAt": ""
                }
            }))
            .unwrap();
            assert_eq!(notice(&event), Some(Notice::Choice));
        }
    }
}
