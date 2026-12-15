//! Isolated ACP adapter installer (`npm install --prefix <app_data_dir>/adapters`).

use std::path::PathBuf;

pub fn managed_adapters_dir() -> PathBuf {
    dirs::data_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("com.sololab.app")
        .join("adapters")
}
