//! Stable page identity is independent of the active workspace, session and pane.
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteBlock {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(default = "empty_props")]
    pub props: Value,
    #[serde(default, skip_serializing_if = "Value::is_null")]
    pub content: Value,
    #[serde(default)]
    pub children: Vec<Self>,
}

fn empty_props() -> Value {
    serde_json::json!({})
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotePage {
    pub id: String,
    pub parent_id: Option<String>,
    pub title: String,
    pub tags: Vec<String>,
    pub favorite: bool,
    pub day: Option<String>,
    pub revision: i64,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct NoteDocument {
    #[serde(flatten)]
    pub page: NotePage,
    pub blocks: Vec<NoteBlock>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteReference {
    pub page_id: String,
    pub revision: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteLinkMeta {
    pub url: String,
    pub title: Option<String>,
    pub site_name: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum NoteStartPage {
    Last,
    Home,
    Today,
}

/// Update a single preference so an older view cannot overwrite unrelated changes.
#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "key", content = "value", rename_all = "camelCase")]
pub enum NotePreference {
    StartPage(NoteStartPage),
    ShowBacklinks(bool),
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum NoteRequest {
    Index,
    Read {
        id: String,
    },
    Search {
        query: String,
    },
    Create {
        title: String,
        parent_id: Option<String>,
        request_id: String,
    },
    Save {
        document: NoteDocument,
        request_id: String,
    },
    /// Save a conflicting local draft as a new top-level document with fresh IDs.
    SaveCopy {
        document: NoteDocument,
        request_id: String,
    },
    /// Base64 bytes, without a data URL header. The response is a content ID.
    StoreImage {
        data: String,
    },
    /// Resolve an image within this library. No filesystem paths cross the bridge.
    ReadImage {
        id: String,
    },
    Daily {
        day: String,
        capture: Option<String>,
        request_id: String,
    },
    ToggleTask {
        id: String,
        revision: i64,
        block_id: String,
        checked: bool,
        request_id: String,
    },
    Trash {
        id: String,
        revision: i64,
        request_id: String,
    },
    Restore {
        id: String,
        request_id: String,
    },
    History {
        id: String,
    },
    Version {
        id: String,
        revision: i64,
    },
    Revert {
        id: String,
        revision: i64,
        target_revision: i64,
        request_id: String,
    },
    Backup,
    SetPreference {
        #[serde(flatten)]
        preference: NotePreference,
    },
    /// Fetch HTML metadata (<title>, og:title, og:site_name) for a pasted http(s) URL.
    FetchLinkMeta {
        url: String,
    },
}
