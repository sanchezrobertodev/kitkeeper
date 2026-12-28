//! Read-only discovery. New operations must resolve a known binding before writing.
use crate::model::{Item, Kind, now_ms};
use crate::paths::AgentRoots;
use crate::settings::Settings;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Agent {
    Claude,
    Codex,
    Cursor,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Inventory {
    pub(crate) desktop: bool,
    detected: Vec<Agent>,
    pub(crate) installations: Vec<Installation>,
    diagnostics: Vec<Diagnostic>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Installation {
    pub(crate) id: String,
    pub(crate) name: String,
    pub(crate) description: Option<String>,
    pub(crate) version: Option<String>,
    pub(crate) bindings: Vec<Binding>,
}

impl Installation {
    pub(crate) fn claude_only(&self) -> bool {
        !self.bindings.is_empty() && self.bindings.iter().all(|b| b.agent == Agent::Claude)
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Binding {
    incomplete: bool,
    pub(crate) agent: Agent,
    pub(crate) client: &'static str,
    pub(crate) path: String,
    pub(crate) project: Option<String>,
    pub(crate) origin: &'static str,
    // Only this reference can grant existing Claude actions.
    pub(crate) item_id: Option<String>,
    pub(crate) observation: Observation,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Observation {
    pub(crate) at: u64,
    pub(crate) result: &'static str,
    pub(crate) coverage: &'static str,
}

#[derive(Debug, Clone, Serialize)]
struct Diagnostic {
    agent: Agent,
    path: String,
    issue: &'static str,
}

#[derive(Deserialize, Default)]
struct Config {
    #[serde(default)]
    skills: Skills,
}
#[derive(Deserialize, Default)]
struct Skills {
    #[serde(default)]
    config: Vec<Rule>,
}
#[derive(Deserialize)]
pub(crate) struct Rule {
    name: Option<String>,
    path: Option<PathBuf>,
    enabled: bool,
}

pub(crate) fn rules(file: &Path) -> Option<Vec<Rule>> {
    let text = match fs::read_to_string(file) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Some(vec![]),
        other => other.ok()?,
    };
    let rules = toml::from_str::<Config>(&text).ok()?.skills.config;
    if rules
        .iter()
        .any(|r| r.name.is_some() == r.path.is_some() || r.path.as_ref().is_some_and(|p| !p.is_absolute()))
    {
        return None;
    }
    Some(rules)
}

pub(crate) fn configured(rules: Option<&[Rule]>, name: &str, file: &Path) -> &'static str {
    let Some(rules) = rules else { return "unknown" };
    let matched = rules.iter().rev().find(|r| {
        r.name.as_deref() == Some(name)
            || r.path
                .as_ref()
                .is_some_and(|p| p == file || p.canonicalize().is_ok_and(|f| Some(f) == file.canonicalize().ok()))
    });
    if matched.is_some_and(|r| !r.enabled) {
        "disabled"
    } else {
        "found"
    }
}

fn display(p: &Path) -> String {
    p.display().to_string()
}

// Take the selected folder alone outside a repository. Never walk above the nearest worktree.
pub(crate) fn ancestors(project: &Path) -> Vec<&Path> {
    let Some(root) = project.ancestors().find(|p| p.join(".git").exists()) else {
        return vec![project];
    };
    project.ancestors().take_while(|p| p.starts_with(root)).collect()
}

/// Shared by skill and integration scans. A worktree's .git can be a file.
pub(crate) fn project_folders(projects: &[String]) -> Vec<PathBuf> {
    let mut seen = HashSet::new();
    projects
        .iter()
        .map(Path::new)
        .filter(|p| p.is_dir())
        .flat_map(ancestors)
        .filter(|p| seen.insert(p.canonicalize().unwrap_or_else(|_| p.to_path_buf())))
        .map(Path::to_path_buf)
        .collect()
}

fn codex_metadata_complete(text: &str) -> bool {
    if crate::scan::without_front_matter(text) == text.trim_start_matches('\u{feff}') {
        return false;
    }
    crate::scan::front_matter_block(text)
        .and_then(|block| serde_yaml::from_str::<serde_yaml::Mapping>(&block).ok())
        .is_some_and(|fields| {
            ["name", "description"].iter().all(|key| {
                fields
                    .get(*key)
                    .and_then(|v| v.as_str())
                    .is_some_and(|s| !s.trim().is_empty())
            })
        })
}

struct Scanner {
    installs: BTreeMap<PathBuf, Installation>,
    diagnostics: Vec<Diagnostic>,
    at: u64,
    rules: Option<Vec<Rule>>,
    visited: HashSet<(Agent, PathBuf)>,
    references_only: bool,
}

impl Scanner {
    fn warn(&mut self, agent: Agent, path: &Path, issue: &'static str) {
        self.diagnostics.push(Diagnostic {
            agent,
            path: display(path),
            issue,
        });
    }

    fn record(
        &mut self,
        item: Option<&Item>,
        folder: &Path,
        agent: Agent,
        project: Option<&Path>,
        origin: &'static str,
    ) {
        let Ok(real) = folder.canonicalize() else {
            self.warn(agent, folder, "unresolved");
            return;
        };
        // Excluded clients may still use a Claude folder. Resolve references only,
        // without loading unrelated skills or the excluded client's configuration.
        if self.references_only && !self.installs.contains_key(&real) {
            return;
        }
        let file = folder.join("SKILL.md");
        // A shared folder's Claude display name and first-line fallback do
        // not establish that Codex has both required fields.
        let mut incomplete = false;
        let meta = if let Some(i) = item {
            crate::scan::FrontMatter {
                name: Some(i.name.clone()),
                description: i.description.clone(),
                version: i.version.clone(),
            }
        } else if self.references_only {
            crate::scan::FrontMatter::default()
        } else {
            use std::io::Read;
            let mut text = Vec::new();
            if fs::File::open(&file)
                .and_then(|f| f.take(65536).read_to_end(&mut text))
                .is_err()
            {
                self.warn(agent, &file, "unresolved");
                return;
            }
            let text = String::from_utf8_lossy(&text);
            let meta = crate::scan::front_matter(&text);
            incomplete = if agent == Agent::Codex {
                !codex_metadata_complete(&text)
            } else {
                meta.name.as_deref().is_none_or(|s| s.trim().is_empty())
                    || meta.description.as_deref().is_none_or(|s| s.trim().is_empty())
            };
            meta
        };
        let name = meta
            .name
            .unwrap_or_else(|| folder.file_name().unwrap_or_default().to_string_lossy().into_owned());
        let result = if agent == Agent::Codex {
            configured(self.rules.as_deref(), &name, &file)
        } else {
            "found"
        };
        let install = self.installs.entry(real.clone()).or_insert_with(|| Installation {
            id: display(&real),
            name,
            description: meta.description,
            version: meta.version,
            bindings: vec![],
        });
        install.bindings.push(Binding {
            incomplete,
            agent,
            client: match agent {
                Agent::Claude => "code",
                Agent::Codex => "codex",
                Agent::Cursor => "cursor",
            },
            path: display(folder),
            project: project.map(display),
            origin,
            item_id: item.map(|i| i.id.clone()),
            observation: Observation {
                at: self.at,
                result,
                coverage: "disk",
            },
        });
    }

    fn skills(&mut self, agent: Agent, root: PathBuf, project: Option<&Path>, origin: &'static str) {
        if !self.visited.insert((agent, root.clone())) {
            return;
        }
        let mut stack = vec![(root, 0)];
        while let Some((dir, depth)) = stack.pop() {
            if depth > 12 {
                self.warn(agent, &dir, "limited");
                continue;
            }
            let entries = match fs::read_dir(&dir) {
                Ok(e) => e,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound && dir.symlink_metadata().is_err() => continue,
                Err(_) => {
                    self.warn(agent, &dir, "unresolved");
                    continue;
                }
            };
            for entry in entries {
                let Ok(entry) = entry else {
                    self.warn(agent, &dir, "unresolved");
                    continue;
                };
                let path = entry.path();
                if entry.file_name().to_string_lossy().starts_with('.') {
                    continue;
                }
                let Ok(meta) = path.metadata() else {
                    self.warn(agent, &path, "unresolved");
                    continue;
                };
                if !meta.is_dir() {
                    continue;
                }
                let file = path.join("SKILL.md");
                if file.is_file() {
                    self.record(None, &path, agent, project, origin);
                } else if entry.file_type().is_ok_and(|t| t.is_dir()) {
                    stack.push((path, depth + 1));
                }
            }
        }
    }

    fn cursor_folders(&mut self, project: &Path) -> Vec<PathBuf> {
        let mut scopes = Vec::new();
        let mut folders = vec![project.to_owned()];
        let mut remaining = 4096;
        while let Some(dir) = folders.pop() {
            if remaining == 0 {
                self.warn(Agent::Cursor, project, "limited");
                break;
            }
            remaining -= 1;
            let mut scoped = false;
            let Ok(entries) = fs::read_dir(&dir) else {
                self.warn(Agent::Cursor, &dir, "unresolved");
                continue;
            };
            for entry in entries {
                let Ok(entry) = entry else {
                    self.warn(Agent::Cursor, &dir, "unresolved");
                    continue;
                };
                let name = entry.file_name();
                let name = name.to_string_lossy();
                if !scoped && matches!(name.as_ref(), ".cursor" | ".agents" | ".codex" | ".claude") {
                    scopes.push(dir.clone());
                    scoped = true;
                }
                if name.starts_with('.')
                    || matches!(name.as_ref(), "node_modules" | "target" | "build" | "dist" | "vendor")
                {
                    continue;
                }
                if entry.file_type().is_ok_and(|t| t.is_dir()) && !entry.path().join(".git").exists() {
                    #[cfg(windows)]
                    if entry
                        .metadata()
                        .is_ok_and(|m| std::os::windows::fs::MetadataExt::file_attributes(&m) & 0x400 != 0)
                    {
                        continue;
                    }
                    folders.push(entry.path());
                }
            }
        }
        scopes
    }
}

pub fn scan(roots: &AgentRoots, settings: &Settings, items: &[Item]) -> Inventory {
    scan_inner(roots, settings, items, false)
}

/// Internal impact check for a Claude skill operation. Never expose this as Library inventory.
pub(crate) fn for_claude_change(roots: &AgentRoots, settings: &Settings, items: &[Item]) -> Inventory {
    scan_inner(roots, settings, items, true)
}

fn scan_inner(roots: &AgentRoots, settings: &Settings, items: &[Item], check_links: bool) -> Inventory {
    let mut scanner = Scanner {
        references_only: false,
        installs: BTreeMap::new(),
        diagnostics: vec![],
        at: now_ms(),
        rules: None,
        visited: HashSet::new(),
    };
    let projects: Vec<_> = settings.projects.iter().map(Path::new).filter(|p| p.is_dir()).collect();
    for path in settings.projects.iter().map(Path::new).filter(|p| !p.is_dir()) {
        for agent in [Agent::Codex, Agent::Cursor] {
            if !settings.excluded_agents.contains(&agent) {
                scanner.warn(agent, path, "unresolved");
            }
        }
    }
    let mut detected = vec![];
    for (index, (agent, root)) in [
        (Agent::Claude, roots.claude.clone()),
        (Agent::Codex, roots.codex.clone()),
        (Agent::Cursor, roots.home.join(".cursor")),
    ]
    .into_iter()
    .enumerate()
    {
        let excluded = settings.excluded_agents.contains(&agent);
        scanner.references_only = check_links && excluded && agent != Agent::Claude;
        let mut cursor_folders = Vec::new();
        if agent == Agent::Cursor && (!excluded || scanner.references_only) {
            for project in &projects {
                cursor_folders.extend(scanner.cursor_folders(project));
                cursor_folders.extend(ancestors(project).into_iter().skip(1).map(Path::to_owned));
            }
        }
        let found = roots.cli[index]
            || root.is_dir()
            || match agent {
                Agent::Claude => !items.is_empty(),
                Agent::Codex => {
                    roots.home.join(".agents/skills").is_dir()
                        || projects.iter().any(|p| {
                            ancestors(p)
                                .iter()
                                .any(|a| a.join(".agents/skills").is_dir() || a.join(".codex/config.toml").is_file())
                        })
                }
                Agent::Cursor => cursor_folders
                    .iter()
                    .any(|p| p.join(".cursor/skills").is_dir() || p.join(".cursor/mcp.json").is_file()),
            };
        if found {
            detected.push(agent);
        }
        if !found || (excluded && !scanner.references_only) {
            continue;
        }
        match agent {
            Agent::Claude => {
                for item in items.iter().filter(|i| i.kind == Kind::Skill) {
                    if let Some(path) = &item.path {
                        scanner.record(
                            Some(item),
                            Path::new(path),
                            agent,
                            item.meta.get("Project").map(Path::new),
                            "native",
                        );
                    }
                }
            }
            Agent::Codex => {
                if !scanner.references_only {
                    let config = root.join("config.toml");
                    scanner.rules = rules(&config);
                    if scanner.rules.is_none() {
                        scanner.warn(agent, &config, "config");
                    }
                }
                scanner.skills(agent, roots.home.join(".agents/skills"), None, "shared");
                scanner.skills(agent, root.join("skills"), None, "native");
                #[cfg(unix)]
                if roots.cli[index] {
                    scanner.skills(agent, PathBuf::from("/etc/codex/skills"), None, "admin");
                }
                for project in &projects {
                    for folder in ancestors(project) {
                        scanner.skills(agent, folder.join(".agents/skills"), Some(folder), "shared");
                    }
                }
            }
            Agent::Cursor => {
                for (dir, origin) in [
                    (root, "native"),
                    (roots.home.join(".agents"), "shared"),
                    (roots.home.join(".claude"), "compat"),
                    (roots.home.join(".codex"), "compat"),
                ] {
                    scanner.skills(agent, dir.join("skills"), None, origin);
                }
                for folder in &cursor_folders {
                    for (dir, origin) in [
                        (".cursor", "native"),
                        (".agents", "shared"),
                        (".claude", "compat"),
                        (".codex", "compat"),
                    ] {
                        scanner.skills(agent, folder.join(dir).join("skills"), Some(folder), origin);
                    }
                }
            }
        }
    }
    Inventory {
        desktop: false,
        detected,
        installations: scanner.installs.into_values().collect(),
        diagnostics: scanner.diagnostics,
    }
}

#[cfg(test)]
mod tests;
