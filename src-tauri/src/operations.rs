//! Review tickets are single use. The queue repeats local discovery under the action lock.
use crate::{
    AppState,
    actions::{self, Action, ActionRequest, JobState, Plan},
    agents::{self, Agent, Inventory},
    catalog, codex_edit,
    model::{CheckInfo, Item, Kind, Source, now_ms},
    paths::{self, AgentRoots},
    scan,
    settings::{self, Settings},
    standalone::Candidate,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};

pub fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
const STALE: &str = "The reviewed target changed. Rescan and review again.";

#[derive(Clone, Serialize, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Row {
    pub id: String,
    pub name: String,
    pub action: Action,
    pub scope: String,
    pub path: Option<String>,
    pub clients: Vec<Agent>,
    pub version: Option<String>,
    pub next: Option<String>,
    pub effect: String,
    pub delete_data: bool,
    pub archive: Option<String>,
    #[serde(skip)]
    pub key: String,
    #[serde(skip)]
    pub config: String,
    #[serde(skip)]
    fingerprint: String,
}

#[derive(Clone, Serialize)]
pub struct Preview {
    pub id: u64,
    pub rows: Vec<Row>,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub id: String,
    name: String,
    action: Action,
    path: Option<String>,
    scope: String,
    before: Option<String>,
    intended: Option<String>,
    #[serde(default)]
    archive: Option<String>,
    pub state: JobState,
    at: u64,
}

fn lock_matches(file: &Path, id: &str, next: Option<&str>) -> Option<bool> {
    let revision = next?.strip_prefix('#')?;
    if revision.is_empty() {
        return None;
    }
    let lock = scan::skills::read_lock(file);
    let entry = lock.get(id.strip_prefix("skill:")?)?;
    Some(entry.skill_folder_hash.as_deref()?.starts_with(revision))
}

impl Entry {
    fn observed(&self) -> bool {
        let path = self.path.as_deref().map(Path::new);
        match self.action {
            Action::Update => lock_matches(&paths::skill_lock_file(), &self.id, self.intended.as_deref()) == Some(true),
            Action::Install if self.id.starts_with("standalone:") => path.is_some_and(|p| p.join("SKILL.md").is_file()),
            Action::Uninstall => path.is_some_and(|p| {
                p.symlink_metadata()
                    .is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound)
            }),
            Action::Enable | Action::Disable if self.id.starts_with("codex:") || self.id.starts_with("undo:") => {
                let Some(path) = path else { return false };
                let name = scan::read_front_matter(path).name.unwrap_or_default();
                let Some(rules) = agents::rules(&AgentRoots::local().codex.join("config.toml")) else {
                    return false;
                };
                let result = agents::configured(Some(&rules), &name, path);
                path.is_file() && (result == "disabled") == (self.action == Action::Disable)
            }
            _ => false,
        }
    }
}

impl Row {
    pub fn outcome(&self, file: &Path, default: JobState) -> (JobState, Option<String>) {
        if self.action == Action::Update {
            match lock_matches(file, &self.id, self.next.as_deref()) {
                Some(true) if default != JobState::Success => {
                    return (
                        JobState::Success,
                        Some("The lock entry reached the reviewed revision.".into()),
                    );
                }
                Some(false) | None
                    if default == JobState::Success
                        && self.next.as_deref().is_some_and(|s| s.starts_with('#'))
                        && self.id.starts_with("skill:") =>
                {
                    return (
                        JobState::Failed,
                        Some("The lock entry did not reach the reviewed revision.".into()),
                    );
                }
                _ => {}
            }
        }
        (default, None)
    }
    pub fn archive(&self) -> Result<(), String> {
        let Some(dest) = &self.archive else { return Ok(()) };
        let root = PathBuf::from(&self.key);
        let dest = Path::new(dest);
        let parent = dest.parent().ok_or(STALE)?;
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        if dest.exists() && crate::compare::identical(&root, dest) == Some(true) {
            return Ok(());
        }
        let temp = tempfile::tempdir_in(parent).map_err(|e| e.to_string())?;
        let mut pending = vec![root.clone()];
        while let Some(folder) = pending.pop() {
            for e in fs::read_dir(folder).map_err(|e| e.to_string())? {
                let path = e.map_err(|e| e.to_string())?.path();
                let to = temp.path().join(path.strip_prefix(&root).map_err(|_| STALE)?);
                if fs::read_link(&path).is_ok() {
                    return Err("Cannot archive linked files".into());
                }
                if path.is_dir() {
                    fs::create_dir(to).map_err(|e| e.to_string())?;
                    pending.push(path);
                } else if path.is_file() {
                    fs::copy(path, to).map_err(|e| e.to_string())?;
                } else {
                    return Err(STALE.into());
                }
            }
        }
        if crate::compare::identical(&root, temp.path()) != Some(true) {
            return Err(STALE.into());
        }
        fs::rename(temp.path(), dest).map_err(|e| e.to_string())
    }
}

#[derive(Default)]
struct Queue {
    next: u64,
    ticket: Option<(Preview, Vec<ActionRequest>)>,
    running: HashSet<String>,
}

pub struct Book {
    pub data: PathBuf,
    queue: Mutex<Queue>,
    journal: Mutex<Vec<Entry>>,
    pub candidates: Mutex<HashMap<String, Candidate>>,
}

impl Book {
    pub fn new(data: &Path) -> Self {
        let mut entries: Vec<Entry> = scan::read_json(&data.join("operations.json"))
            .and_then(|v| serde_json::from_value(v).ok())
            .unwrap_or_default();
        let mut interrupted = false;
        // Never replay interrupted jobs. Compare their intended effect with local state.
        for e in &mut entries {
            if e.state == JobState::Running {
                interrupted = true;
                e.state = if e.observed() {
                    JobState::Success
                } else {
                    JobState::Cancelled
                };
            }
        }
        if interrupted && let Ok(bytes) = serde_json::to_vec(&entries) {
            let _ = settings::write_atomic(&data.join("operations.json"), &bytes);
        }
        Self {
            data: data.into(),
            queue: Mutex::new(Queue::default()),
            journal: Mutex::new(entries),
            candidates: Mutex::new(HashMap::new()),
        }
    }
    pub fn history(&self) -> Vec<Entry> {
        self.journal.lock().unwrap().clone()
    }
    pub fn record(&self, rows: &[Row], state: JobState) -> Result<(), String> {
        let mut history = self.journal.lock().unwrap();
        for row in rows {
            if state == JobState::Running {
                history.push(Entry {
                    id: row.id.clone(),
                    name: row.name.clone(),
                    action: row.action,
                    path: row.path.clone(),
                    scope: row.scope.clone(),
                    before: row.version.clone(),
                    intended: row.next.clone(),
                    archive: row.archive.clone(),
                    state,
                    at: now_ms(),
                });
            } else if let Some(entry) = history
                .iter_mut()
                .rev()
                .find(|e| e.id == row.id && e.state == JobState::Running)
            {
                entry.state = state;
            }
        }
        let n = history.len().saturating_sub(500);
        history.drain(0..n);
        let bytes = serde_json::to_vec(&*history).map_err(|e| e.to_string())?;
        settings::write_atomic(&self.data.join("operations.json"), &bytes).map_err(|e| e.to_string())
    }
    pub fn issue(&self, changes: Vec<(ActionRequest, Row)>) -> Result<Preview, String> {
        let mut queue = self.queue.lock().unwrap();
        let mut seen = HashSet::new();
        let mut unique = vec![];
        for (req, row) in changes {
            if queue.running.contains(&row.key) {
                return Err("Already queued".into());
            }
            if !seen.insert(row.key.clone()) {
                if unique.iter().any(|(_, prior): &(_, Row)| prior == &row) {
                    continue;
                }
                return Err("Two actions address the same installation. Review them separately.".into());
            }
            unique.push((req, row));
        }
        if unique.is_empty() {
            return Err("No operations selected".into());
        }
        let (requests, rows) = unique.into_iter().unzip();
        queue.next += 1;
        let preview = Preview { id: queue.next, rows };
        queue.ticket = Some((preview.clone(), requests));
        Ok(preview)
    }
    pub fn take(&self, id: u64) -> Result<Vec<(ActionRequest, Row)>, String> {
        let mut queue = self.queue.lock().unwrap();
        if !matches!(&queue.ticket,Some((p,_)) if p.id==id) {
            return Err(STALE.into());
        }
        let (preview, requests) = queue.ticket.take().unwrap();
        for r in &preview.rows {
            queue.running.insert(r.key.clone());
        }
        Ok(requests.into_iter().zip(preview.rows).collect())
    }
    pub fn release(&self, rows: &[Row]) {
        let mut queue = self.queue.lock().unwrap();
        for row in rows {
            queue.running.remove(&row.key);
        }
    }
}

pub struct Live {
    inventory: std::cell::OnceCell<Inventory>,
    impact: std::cell::OnceCell<Inventory>,
    roots: AgentRoots,
    settings: Settings,
    items: Vec<Item>,
}

fn identity(path: &Path) -> Result<String, String> {
    let real = path.canonicalize().map_err(|_| STALE)?;
    Ok(real.to_str().ok_or(STALE)?.to_string())
}

pub(crate) fn stamp(path: &Path) -> Result<String, String> {
    let mut sha = Sha256::new();
    sha.update(identity(path)?);
    if let Ok(link) = fs::read_link(path) {
        sha.update(link.as_os_str().as_encoded_bytes());
    }
    let mut dirs = vec![PathBuf::from(identity(path)?)];
    while let Some(dir) = dirs.pop() {
        let mut entries = fs::read_dir(dir)
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        entries.sort_by_key(|e| e.file_name());
        for entry in entries {
            let p = entry.path();
            let m = p.symlink_metadata().map_err(|e| e.to_string())?;
            sha.update(p.as_os_str().as_encoded_bytes());
            sha.update(m.len().to_le_bytes());
            sha.update(format!("{:?}", m.modified()));
            if let Ok(to) = fs::read_link(&p) {
                sha.update(to.as_os_str().as_encoded_bytes());
            } else if m.is_dir() {
                dirs.push(p);
            } else if m.is_file() && m.len() <= 1_048_576 {
                sha.update(fs::read(p).map_err(|e| e.to_string())?);
            }
        }
    }
    Ok(format!("{:x}", sha.finalize()))
}

fn toggle_state(file: &Path, id: &str, observed: Option<bool>, expected: Option<bool>) -> Result<String, String> {
    if expected.is_some() && observed != expected {
        return Err(STALE.into());
    }
    let value = match fs::read(file) {
        Ok(bytes) => serde_json::from_slice::<serde_json::Value>(&bytes)
            .ok()
            .map(|v| v["enabledPlugins"][id].clone()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Some(serde_json::Value::Null),
        Err(_) => None,
    };
    if let Some(expected) = expected {
        let value = value.as_ref().ok_or(STALE)?;
        if !value.is_null() && value.as_bool() != Some(expected) {
            return Err(STALE.into());
        }
    }
    Ok(format!("{value:?}"))
}

#[test]
fn profile_guard_rejects_external_edits_without_invalidating_siblings() {
    let root = tempfile::tempdir().unwrap();
    let file = root.path().join("settings.json");
    let check = || toggle_state(&file, "a", Some(true), Some(true));
    fs::write(&file, r#"{"enabledPlugins":{"a":true}}"#).unwrap();
    let before = check().unwrap();
    fs::write(&file, r#"{"enabledPlugins":{"a":true,"b":false}}"#).unwrap();
    assert_eq!(check().unwrap(), before);
    fs::write(&file, r#"{"enabledPlugins":{"a":false}}"#).unwrap();
    assert!(check().is_err());
    fs::write(&file, "invalid").unwrap();
    assert!(check().is_err());
}

impl Live {
    pub fn read(state: &AppState) -> Self {
        let settings = state.settings.lock().unwrap().clone();
        let roots = AgentRoots::local();
        let mut items = state.items.lock().unwrap().clone();
        if !settings.excluded_agents.contains(&Agent::Claude) {
            items.retain(|i| i.kind == Kind::Plugin);
            items.extend(scan::skills::scan(&settings, &mut vec![]));
        } else {
            items.clear();
        }
        Self {
            inventory: Default::default(),
            impact: Default::default(),
            roots,
            settings,
            items,
        }
    }

    pub fn resolve(&self, state: &AppState, req: &ActionRequest) -> Result<(Item, Plan, Row), String> {
        let id = &req.item_id;
        if !self.settings.allow_change(id, req.expected_enabled.is_some()) {
            return Err("This operation is disabled in Settings".into());
        }
        let mut row = Row {
            id: id.clone(),
            name: String::new(),
            action: req.action,
            scope: "global".into(),
            path: None,
            clients: vec![Agent::Claude],
            version: None,
            next: None,
            effect: "cli".into(),
            delete_data: req.delete_data,
            archive: None,
            key: id.clone(),
            config: String::new(),
            fingerprint: String::new(),
        };
        if let Some(path) = id.strip_prefix("codex:").or_else(|| id.strip_prefix("undo:")) {
            if self.settings.excluded_agents.contains(&Agent::Codex)
                || !matches!(req.action, Action::Enable | Action::Disable)
            {
                return Err(STALE.into());
            }
            let (install, b) = self
                .inventory
                .get_or_init(|| agents::scan(&self.roots, &self.settings, &self.items))
                .installations
                .iter()
                .find_map(|i| {
                    i.bindings
                        .iter()
                        .find(|b| {
                            b.agent == Agent::Codex && b.path == path && b.project.is_none() && b.origin != "admin"
                        })
                        .map(|b| (i, b))
                })
                .ok_or(STALE)?;
            let file = Path::new(path).join("SKILL.md");
            let config = self.roots.codex.join("config.toml");
            let undo = id.starts_with("undo:");
            let enabled = req.action == Action::Enable;
            let disabled = b.observation.result == "disabled";
            if b.observation.result == "unknown"
                || enabled != disabled
                || (undo && !codex_edit::can_undo(&state.operations.data, &config, &file))
            {
                return Err(STALE.into());
            }
            row.config = codex_edit::revision(&config)?;
            row.fingerprint = stamp(Path::new(path))?;
            row.clients = vec![Agent::Codex];
            row.key = "codex-config".into();
            row.path = Some(file.display().to_string());
            row.version = Some((!disabled).to_string());
            row.next = Some(enabled.to_string());
            row.name = install.name.clone();
            row.effect = if undo { "undo" } else { "toggle" }.into();
            let item = Item::new(id.clone(), Kind::Skill, Source::Local, row.name.clone());
            return Ok((item, Plan::Codex { file, enabled, undo }, row));
        }
        if id.starts_with("standalone:") {
            if req.action != Action::Install {
                return Err(STALE.into());
            }
            let (client, root, candidate) = if let Some(key) = id.strip_prefix("standalone:codex:") {
                (
                    Agent::Codex,
                    self.roots.home.join(".agents/skills"),
                    format!("standalone:{key}"),
                )
            } else if let Some(key) = id.strip_prefix("standalone:cursor:") {
                (
                    Agent::Cursor,
                    self.roots.home.join(".cursor/skills"),
                    format!("standalone:{key}"),
                )
            } else {
                (Agent::Claude, paths::user_skills_dir(), id.clone())
            };
            row.clients = vec![client];
            let c = state
                .operations
                .candidates
                .lock()
                .unwrap()
                .get(&candidate)
                .cloned()
                .ok_or(STALE)?;
            let dest = root.join(&c.name);
            if root.is_symlink()
                || dest.symlink_metadata().is_ok()
                || root.parent().is_some_and(Path::is_symlink)
                || (client == Agent::Claude && self.items.iter().any(|i| i.kind == Kind::Skill && i.name == c.name))
                || (client != Agent::Claude
                    && self
                        .inventory
                        .get_or_init(|| agents::scan(&self.roots, &self.settings, &self.items))
                        .installations
                        .iter()
                        .any(|i| i.name == c.name && i.bindings.iter().any(|b| b.agent == client)))
            {
                return Err("Choose a new skill name. Existing folders cannot be overwritten.".into());
            }
            row.key = dest.display().to_string();
            row.name = c.name.clone();
            row.next = Some(c.revision);
            row.path = Some(row.key.clone());
            row.effect = "add".into();
            row.fingerprint = hash(c.content.as_bytes());
            if client != Agent::Cursor && (self.roots.home.join(".cursor").is_dir() || self.roots.cli[2]) {
                row.clients.push(Agent::Cursor);
            }
            return Ok((
                Item::new(id.clone(), Kind::Skill, Source::Local, c.name),
                Plan::Standalone {
                    destination: dest,
                    content: c.content,
                },
                row,
            ));
        }
        if self.settings.excluded_agents.contains(&Agent::Claude) {
            return Err(STALE.into());
        }
        let mut item = if req.action == Action::Install {
            catalog::install_item(id)?
        } else {
            state.item(id)?
        };
        row.name = item.name.clone();
        row.scope = item
            .meta
            .get("Project")
            .cloned()
            .or_else(|| item.scope.clone())
            .unwrap_or_else(|| "global".into());
        row.version = item.version.clone();
        row.next = if matches!(req.action, Action::Update | Action::Reinstall) {
            item.latest.clone()
        } else {
            None
        };
        row.path = item.path.clone();
        if item.kind == Kind::Skill {
            let live = self.items.iter().find(|i| &i.id == id).ok_or(STALE)?;
            if live.path != item.path
                || live.source != item.source
                || live.version != item.version
                || live.updated_at != item.updated_at
                || format!("{:?}", live.check) != format!("{:?}", item.check)
            {
                return Err(STALE.into());
            }
            let path = Path::new(item.path.as_deref().ok_or(STALE)?);
            row.key = identity(path)?;
            row.fingerprint = stamp(path)?;
            let install = self
                .impact
                .get_or_init(|| agents::for_claude_change(&self.roots, &self.settings, &self.items))
                .installations
                .iter()
                .find(|i| i.id == row.key)
                .ok_or(STALE)?;
            let mut bindings = install
                .bindings
                .iter()
                .map(|b| {
                    format!(
                        "{:?}:{}:{:?}:{}:{}",
                        b.agent, b.path, b.project, b.origin, b.observation.result
                    )
                })
                .collect::<Vec<_>>();
            bindings.sort();
            row.fingerprint.push_str(&hash(bindings.join("\n").as_bytes()));
            for b in &install.bindings {
                if !row.clients.contains(&b.agent) {
                    row.clients.push(b.agent);
                }
            }
            if let CheckInfo::SkillsCli { name, .. } = &item.check {
                let target = paths::agents_skills_dir().join(name);
                if identity(&target)? != row.key {
                    return Err("Claude has a separate copy. Resolve it before changing this skill.".into());
                }
                if req.action == Action::Uninstall {
                    row.clients = vec![Agent::Claude];
                    row.effect = "unlink".into();
                }
            } else if req.action == Action::Uninstall {
                if !install.claude_only() {
                    return Err("Shared folders cannot be removed.".into());
                }
                row.effect = "trash".into();
            }
        } else if let CheckInfo::Plugin {
            plugin_id,
            scope,
            project_path,
            ..
        } = &item.check
        {
            item.data_bytes = paths::plugin_data_size(plugin_id);
            let record =
                scan::read_json(&paths::installed_plugins_file()).and_then(|v| v["plugins"].get(plugin_id).cloned());
            let enabled =
                scan::read_json(&paths::user_settings_file()).and_then(|v| v["enabledPlugins"].get(plugin_id).cloned());
            row.fingerprint = format!("{record:?}{enabled:?}{:?}", item.enabled);
            if row.delete_data {
                row.fingerprint.push_str(&format!("{:?}", item.data_bytes));
            }
            if let Some(p) = &row.path {
                row.fingerprint.push_str(&identity(Path::new(p))?);
            }
            if matches!(req.action, Action::Enable | Action::Disable) {
                let file = match (scope.as_str(), project_path) {
                    ("project", Some(p)) => p.join(".claude/settings.json"),
                    ("local", Some(p)) => p.join(".claude/settings.local.json"),
                    ("user", None) => paths::user_settings_file(),
                    _ if req.expected_enabled.is_some() => return Err(STALE.into()),
                    _ => paths::user_settings_file(),
                };
                row.fingerprint
                    .push_str(&toggle_state(&file, plugin_id, item.enabled, req.expected_enabled)?);
                if req.expected_enabled.is_some()
                    && (item.source != Source::Marketplace || item.enabled == Some(req.action == Action::Enable))
                {
                    return Err(STALE.into());
                }
                row.version = item.enabled.map(|v| v.to_string());
                row.next = Some((req.action == Action::Enable).to_string());
            }
            if req.action == Action::Install {
                let entry = catalog::list().into_iter().find(|e| &e.id == id).ok_or(STALE)?;
                row.fingerprint
                    .push_str(&hash(&serde_json::to_vec(&entry).map_err(|e| e.to_string())?));
            }
        }
        if req.action == Action::Uninstall && item.status == crate::model::Status::Removed && item.kind == Kind::Skill {
            row.archive = Some(
                state
                    .operations
                    .data
                    .join("skill-archives")
                    .join(&row.fingerprint[..32])
                    .display()
                    .to_string(),
            );
        }
        let plan = actions::plan(&item, req)?;
        Ok((item, plan, row))
    }
    pub fn verify(&self, state: &AppState, req: &ActionRequest, expected: &Row) -> Result<Plan, String> {
        let (_, plan, row) = self.resolve(state, req)?;
        if row != *expected {
            return Err(STALE.into());
        }
        Ok(plan)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn fixture(root: &Path) -> (ActionRequest, Row) {
        let id = "skill:a".to_string();
        let path = root.display().to_string();
        (
            ActionRequest {
                item_id: id.clone(),
                action: Action::Update,
                accept_command: None,
                expected_enabled: None,
                delete_data: false,
            },
            Row {
                id,
                name: "a".into(),
                action: Action::Update,
                scope: "global".into(),
                path: Some(path.clone()),
                key: path,
                clients: vec![Agent::Claude, Agent::Codex],
                version: Some("#old".into()),
                next: Some("#1234567".into()),
                effect: "cli".into(),
                archive: None,
                config: String::new(),
                fingerprint: String::new(),
                delete_data: false,
            },
        )
    }
    #[test]
    fn tickets_reserve_one_physical_target_once() {
        let dir = tempfile::tempdir().unwrap();
        let book = Book::new(dir.path());
        let change = fixture(dir.path());
        let preview = book.issue(vec![change.clone(), change.clone()]).unwrap();
        assert_eq!(preview.rows.len(), 1);
        let _running = book.take(preview.id).unwrap();
        assert!(book.take(preview.id).is_err());
        assert!(book.issue(vec![change.clone()]).is_err());
        book.release(&preview.rows);
        assert!(book.issue(vec![change]).is_ok());
    }

    #[test]
    fn outcomes_use_each_lock_entry_even_on_cancellation() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("lock.json");
        fs::write(
            &file,
            r#"{"skills":{"a":{"skillFolderHash":"1234567aaaa"},"b":{"skillFolderHash":"4567890bbbb"}}}"#,
        )
        .unwrap();
        let (_, mut row) = fixture(dir.path());
        assert_eq!(row.outcome(&file, JobState::Success), (JobState::Success, None));
        for exit in [JobState::Failed, JobState::Cancelled] {
            assert_eq!(row.outcome(&file, exit).0, JobState::Success);
        }
        row.id = "skill:b".into();
        assert_eq!(row.outcome(&file, JobState::Cancelled).0, JobState::Cancelled);
        assert_eq!(row.outcome(&file, JobState::Success).0, JobState::Failed);
        row.id = "skill:missing".into();
        assert_eq!(row.outcome(&file, JobState::Success).0, JobState::Failed);
    }

    #[test]
    fn interrupted_removal_reconciles_once_and_archives_all_files() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("skill");
        let dest = dir.path().join("archives/rev");
        fs::create_dir_all(source.join("scripts")).unwrap();
        fs::write(source.join("SKILL.md"), "sample").unwrap();
        fs::write(source.join("scripts/data"), [255, 0, 10]).unwrap();
        let (_, mut row) = fixture(&source);
        row.action = Action::Uninstall;
        row.archive = Some(dest.display().to_string());
        row.archive().unwrap();
        assert_eq!(crate::compare::identical(&source, &dest), Some(true));
        let mut missing = row.clone();
        missing.path = Some(dir.path().join("missing").display().to_string());
        missing.id = "skill:missing".into();
        let book = Book::new(dir.path());
        book.record(&[row, missing], JobState::Running).unwrap();
        let entries = Book::new(dir.path()).history();
        assert_eq!(entries[0].state, JobState::Cancelled);
        assert_eq!(entries[1].state, JobState::Success);
        fs::create_dir(dir.path().join("missing")).unwrap();
        assert_eq!(Book::new(dir.path()).history()[1].state, JobState::Success);
    }
}
