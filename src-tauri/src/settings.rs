//! App preferences, stored as JSON in the OS app-config folder.

use std::io::Write;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// Project folders whose `.claude/skills` are scanned too.
    pub projects: Vec<String>,
    /// Check for updates at launch and every `check_interval`. Off: only when asked.
    pub auto_check: bool,
    pub check_interval: CheckInterval,
    /// Closing the window hides it to the tray instead of quitting.
    pub close_to_tray: bool,
    /// Announce new updates with an OS notification.
    pub notifications: bool,
    pub pause_usage: bool,
    pub excluded_agents: Vec<crate::agents::Agent>,
    pub setup_seen: bool,
    pub codex_writes: bool,
    pub standalone_installs: bool,
    pub codex_installs: bool,
    pub cursor_installs: bool,
    pub preset_writes: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CheckInterval {
    Daily,
    Weekly,
}

impl CheckInterval {
    pub fn ms(self) -> u64 {
        const DAY_MS: u64 = 24 * 60 * 60 * 1000;
        match self {
            CheckInterval::Daily => DAY_MS,
            CheckInterval::Weekly => 7 * DAY_MS,
        }
    }
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            projects: Vec::new(),
            auto_check: true,
            check_interval: CheckInterval::Daily,
            close_to_tray: true,
            notifications: true,
            pause_usage: false,
            excluded_agents: vec![crate::agents::Agent::Codex, crate::agents::Agent::Cursor],
            setup_seen: false,
            codex_writes: false,
            standalone_installs: false,
            codex_installs: false,
            cursor_installs: false,
            preset_writes: false,
        }
    }
}

impl Settings {
    pub fn allow_change(&self, id: &str, preset: bool) -> bool {
        use crate::agents::Agent;
        if id.starts_with("standalone:codex:") {
            return !preset && self.codex_installs && !self.excluded_agents.contains(&Agent::Codex);
        }
        if id.starts_with("standalone:cursor:") {
            return !preset && self.cursor_installs && !self.excluded_agents.contains(&Agent::Cursor);
        }
        if id.starts_with("codex:") || id.starts_with("undo:") {
            return self.codex_writes && !self.excluded_agents.contains(&Agent::Codex);
        }
        !self.excluded_agents.contains(&Agent::Claude)
            && (!id.starts_with("standalone:") || self.standalone_installs)
            && (!preset || self.preset_writes)
    }

    pub fn load(file: &PathBuf) -> Self {
        std::fs::read_to_string(file)
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, file: &Path) -> Result<(), String> {
        if let Some(dir) = file.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        let json = serde_json::to_string_pretty(self).map_err(|e| e.to_string())?;
        write_atomic(file, json.as_bytes()).map_err(|e| format!("could not save settings: {e}"))
    }
}

/// Writes a sibling temp file and renames it over `file` (atomic on Windows and Unix), so a crash
/// mid-write leaves the old file whole instead of truncated.
pub fn write_atomic(file: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let tmp = file.with_extension("tmp");
    {
        let mut f = std::fs::File::create(&tmp)?;
        f.write_all(bytes)?;
        // On disk before the rename, or a power cut can still leave an empty file.
        f.sync_all()?;
    }
    std::fs::rename(&tmp, file)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_from_older_versions_keep_their_values() {
        let s: Settings = serde_json::from_str(r#"{"projects":["C:\\p"],"autoCheck":false}"#).unwrap();
        assert_eq!((s.projects.len(), s.auto_check), (1, false));
        assert_eq!(s.check_interval, CheckInterval::Daily);
        assert!(s.close_to_tray && s.notifications);
    }

    #[test]
    fn beta_capabilities_default_off_and_revoking_access_keeps_files() {
        use crate::agents::Agent;
        let dir = tempfile::tempdir().unwrap();
        let settings = dir.path().join("settings.json");
        let skill = dir.path().join("SKILL.md");
        std::fs::write(&skill, "unchanged").unwrap();
        let mut s = Settings::load(&settings);
        assert_eq!(s.excluded_agents, [Agent::Codex, Agent::Cursor]);
        assert!(s.allow_change("plugin:a:user", false));
        assert!(!s.allow_change("plugin:a:user", true));
        assert!(!s.allow_change("codex:a", false));
        assert!(!s.allow_change("standalone:a", false));
        s.codex_writes = true;
        assert!(!s.allow_change("codex:a", false));
        s.excluded_agents.clear();
        s.save(&settings).unwrap();
        assert!(Settings::load(&settings).allow_change("codex:a", false));
        s.codex_writes = false;
        s.preset_writes = true;
        s.standalone_installs = true;
        assert!(s.allow_change("plugin:a:user", true));
        assert!(s.allow_change("standalone:a", false));
        assert!(!s.allow_change("standalone:codex:a", false));
        assert!(!s.allow_change("standalone:cursor:a", false));
        s.codex_installs = true;
        assert!(s.allow_change("standalone:codex:a", false));
        assert!(!s.allow_change("standalone:codex:a", true));
        s.excluded_agents.push(Agent::Codex);
        assert!(!s.allow_change("standalone:codex:a", false));
        s.excluded_agents.push(Agent::Claude);
        s.save(&settings).unwrap();
        let s = Settings::load(&settings);
        assert!(!s.allow_change("standalone:a", false));
        assert!(!s.allow_change("undo:a", false));
        assert_eq!(std::fs::read_to_string(skill).unwrap(), "unchanged");
    }

    #[test]
    fn atomic_write_replaces_the_file_and_leaves_no_temp_file() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("settings.json");
        std::fs::write(&file, "older and longer content").unwrap();
        write_atomic(&file, b"new").unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "new");
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
    }
}
