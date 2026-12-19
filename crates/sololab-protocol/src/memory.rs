use serde::{Deserialize, Serialize};
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MemoryMode {
    Manual,
    Review,
    Auto,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum MemoryRequest {
    Index,
    Search {
        query: String,
    },
    SetMode {
        mode: MemoryMode,
    },
    SetRecall {
        enabled: bool,
    },
    SetExtract {
        enabled: bool,
    },
    Review {
        id: String,
        accept: bool,
    },
    Save {
        id: Option<String>,
        expected_revision: i64,
        title: String,
        text: String,
        pinned: bool,
        project_id: Option<String>,
    },
    Forget {
        id: String,
        expected_revision: i64,
    },
    History {
        id: String,
    },
}
