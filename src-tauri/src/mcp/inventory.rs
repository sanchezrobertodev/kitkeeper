//! Passive project discovery. A newly found file is never authority to run a CLI in that directory.
use super::{Agent, McpScope, McpServer, agent_rows, from_config};
use crate::{agents, paths, settings::Settings};
use serde::Serialize;
use serde_json::{Value, json};
use std::path::Path;

#[derive(Default, Serialize)]
pub struct Inventory {
    servers: Vec<McpServer>,
    warnings: Vec<Warning>,
    projects: Vec<Project>,
}

#[derive(Serialize)]
struct Warning {
    agent: Agent,
    file: String,
}

#[derive(Serialize)]
struct Project {
    folder: String,
    root: String,
    trusted: Option<bool>,
}

pub(super) fn parse(agent: Agent, text: &str) -> Option<Value> {
    let text = text.trim_start_matches('\u{feff}');
    let doc = if agent == Agent::Codex {
        serde_json::to_value(toml::from_str::<toml::Table>(text).ok()?).ok()?
    } else {
        serde_json::from_str(text).ok()?
    };
    doc.is_object().then_some(doc)
}

fn key(path: &Path) -> String {
    let mut s = path.to_string_lossy().into_owned();
    if cfg!(windows) {
        s = s.replace('\\', "/").to_lowercase();
    }
    s.trim_end_matches('/').to_owned()
}

fn trust(config: &Value, folder: &Path, root: &Path) -> Option<bool> {
    let projects = config.get("projects")?.as_object()?;
    for candidate in [folder, root] {
        if let Some((_, entry)) = projects.iter().find(|(p, _)| key(Path::new(p)) == key(candidate)) {
            return match entry["trust_level"].as_str()? {
                "trusted" => Some(true),
                "untrusted" => Some(false),
                _ => None,
            };
        }
    }
    None
}

impl Inventory {
    fn read(&mut self, agent: Agent, file: &Path) -> Option<Value> {
        let text = match std::fs::read_to_string(file) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return None,
            result => result.ok(),
        };
        let doc = text.as_deref().and_then(|s| parse(agent, s));
        let field = if agent == Agent::Codex {
            "mcp_servers"
        } else {
            "mcpServers"
        };
        if doc.is_none()
            || doc
                .as_ref()
                .and_then(|d| d.get(field))
                .is_some_and(|m| m.as_object().is_none_or(|rows| rows.values().any(|v| !v.is_object())))
        {
            // A parse error can contain credentials. Keep only the file location.
            self.warnings.push(Warning {
                agent,
                file: file.display().to_string(),
            });
        }
        doc
    }

    fn agent_file(&mut self, agent: Agent, file: &Path, project: Option<&str>) -> Option<Value> {
        let doc = self.read(agent, file)?;
        self.servers.extend(agent_rows(agent, &doc, project));
        Some(doc)
    }

    fn claude(&mut self, profile: &Path, home: &Path, folders: &[std::path::PathBuf]) {
        let mut config = self.read(Agent::Claude, profile).unwrap_or_else(|| json!({}));
        if !config["projects"].is_object() {
            config["projects"] = json!({});
        }
        let projects = config["projects"].as_object_mut().unwrap();
        let recorded: std::collections::HashSet<_> = projects.keys().map(|p| key(Path::new(p))).collect();
        for dir in folders {
            if !recorded.contains(&key(dir)) {
                projects.insert(dir.display().to_string(), json!({}));
            }
        }
        let own = from_config(&config, home, |dir| self.read(Agent::Claude, &dir.join(".mcp.json")));
        for o in own.iter().filter(|o| o.dir.is_dir()) {
            let mut row = o.server.clone();
            row.read_only = !recorded.contains(&key(&o.dir)) && row.scope == Some(McpScope::Project)
                || own
                    .iter()
                    .any(|p| p.dir == o.dir && p.server.name == row.name && p.server.scope != row.scope);
            self.servers.push(row);
        }
    }

    fn projects(&mut self, folders: &[std::path::PathBuf], codex: Option<&Path>) {
        let config = codex.and_then(|root| self.agent_file(Agent::Codex, &root.join("config.toml"), None));
        for dir in folders {
            let root = agents::ancestors(dir).last().copied().unwrap_or(dir);
            let folder = dir.display().to_string();
            self.projects.push(Project {
                folder: folder.clone(),
                root: root.display().to_string(),
                trusted: config.as_ref().and_then(|c| trust(c, dir, root)),
            });
            if let Some(user) = codex {
                let project = dir.join(".codex");
                if key(&project) != key(user) {
                    self.agent_file(Agent::Codex, &project.join("config.toml"), Some(&folder));
                }
            }
        }
    }
}

pub fn configured(settings: &Settings) -> Inventory {
    let roots = paths::AgentRoots::local();
    let folders = agents::project_folders(&settings.projects);
    let mut result = Inventory::default();
    if !settings.excluded_agents.contains(&Agent::Claude) {
        result.claude(&paths::claude_json(), &roots.home, &folders);
        if let Some(file) = crate::scan::plugins::desktop_config() {
            result.agent_file(Agent::Claude, &file, None);
        }
    }
    let codex = (!settings.excluded_agents.contains(&Agent::Codex)).then_some(roots.codex.as_path());
    result.projects(&folders, codex);
    if !settings.excluded_agents.contains(&Agent::Cursor) {
        result.agent_file(Agent::Cursor, &roots.home.join(".cursor/mcp.json"), None);
        for dir in &settings.projects {
            result.agent_file(Agent::Cursor, &Path::new(dir).join(".cursor/mcp.json"), Some(dir));
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn selected_worktree_finds_both_layers_without_adding_cli_targets() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("repo");
        let leaf = root.join("pkg");
        fs::create_dir_all(leaf.join(".codex")).unwrap();
        fs::create_dir_all(root.join(".codex")).unwrap();
        fs::write(root.join(".git"), "gitdir: ../git").unwrap();
        let profile = tmp.path().join(".claude.json");
        for dir in [&root, &leaf, tmp.path()] {
            fs::write(dir.join(".mcp.json"), r#"{"mcpServers":{"demo":{"command":"node"}}}"#).unwrap();
        }
        let folders = agents::project_folders(&[leaf.display().to_string(), root.display().to_string()]);
        assert_eq!(folders, [leaf.clone(), root.clone()]);
        let mut result = Inventory::default();
        result.claude(&profile, tmp.path(), &folders);
        assert_eq!(result.servers.len(), 2);
        assert!(result.servers.iter().all(|s| s.read_only));
        assert!(result.warnings.is_empty());

        fs::write(
            &profile,
            json!({"projects":{root.display().to_string():{}}}).to_string(),
        )
        .unwrap();
        let mut result = Inventory::default();
        result.claude(&profile, tmp.path(), &folders);
        assert_eq!(result.servers.iter().filter(|s| !s.read_only).count(), 1);
        assert_eq!(result.servers.len(), 2);
    }

    #[test]
    fn codex_trust_and_invalid_layers_keep_valid_entries_and_redact_errors() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("repo");
        let leaf = root.join("nested");
        fs::create_dir_all(root.join(".codex")).unwrap();
        fs::create_dir_all(leaf.join(".codex")).unwrap();
        fs::write(root.join(".git"), "").unwrap();
        fs::write(root.join(".codex/config.toml"), "[mcp_servers.demo]\ncommand='node'").unwrap();
        fs::write(leaf.join(".codex/config.toml"), "token='private").unwrap();
        let folders = agents::project_folders(&[leaf.display().to_string()]);
        for (level, expected) in [("trusted", Some(true)), ("untrusted", Some(false)), ("other", None)] {
            fs::write(
                tmp.path().join("config.toml"),
                format!("[projects.{}]\ntrust_level='{level}'", json!(root)),
            )
            .unwrap();
            let mut result = Inventory::default();
            result.projects(&folders, Some(tmp.path()));
            assert_eq!(result.projects[0].trusted, expected);
            assert_eq!(result.servers.len(), 1);
            assert_eq!(result.warnings.len(), 1);
            assert!(!serde_json::to_string(&result).unwrap().contains("private"));
        }
    }
}
