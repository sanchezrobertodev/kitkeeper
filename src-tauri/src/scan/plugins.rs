//! Plugins: `claude plugin list --json` is the source of truth, merged with
//! installed_plugins.json for the commit each plugin was installed from.

use std::collections::{BTreeMap, HashMap};
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use serde::Deserialize;
use serde_json::Value;

use super::{anthropic_repo, github_repo_from_url, github_url, read_front_matter, read_json};
use crate::model::{CheckInfo, Child, Item, Kind, Source, Status};
use crate::{paths, proc};

/// The marketplace name Claude Code gives the plugins it ships with (`cc-plugin-privacy@builtin`).
/// There's no catalog to check them against, and they can be turned off but not updated or uninstalled.
pub const BUILT_IN: &str = "builtin";
pub const BUILT_IN_DETAIL: &str = "Ships with Claude Code and updates with it";
pub const DESKTOP_DETAIL: &str =
    "The Claude desktop app installs and updates this, and only its Code sessions load it. Turn it on or off there.";
/// The desktop app's own marketplaces, which Anthropic runs; its directory also lists partners' plugins.
const ANTHROPIC_DESKTOP_MARKETPLACES: [&str; 2] = ["anthropic-plugin-directory", "knowledge-work-plugins"];

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CliPlugin {
    pub id: String,
    pub version: Option<String>,
    pub scope: Option<String>,
    pub enabled: Option<bool>,
    pub install_path: Option<String>,
    pub installed_at: Option<String>,
    pub last_updated: Option<String>,
    pub mcp_servers: Option<serde_json::Map<String, Value>>,
    #[serde(default)]
    pub notes: Vec<String>,
    pub project_path: Option<String>,
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct InstalledEntry {
    pub scope: Option<String>,
    pub install_path: Option<String>,
    pub version: Option<String>,
    pub installed_at: Option<String>,
    pub last_updated: Option<String>,
    pub git_commit_sha: Option<String>,
    pub project_path: Option<String>,
}

pub fn read_installed() -> HashMap<String, Vec<InstalledEntry>> {
    read_json(&paths::installed_plugins_file())
        .and_then(|v| v.get("plugins").cloned())
        .and_then(|p| serde_json::from_value(p).ok())
        .unwrap_or_default()
}

pub async fn list_from_cli() -> Result<Vec<CliPlugin>, String> {
    let out = proc::run("claude", &["plugin", "list", "--json"], None, Duration::from_secs(90)).await?;
    if !out.success() {
        return Err(format!("`claude plugin list` failed: {}", out.stderr.trim()));
    }
    let start = out
        .stdout
        .find('[')
        .ok_or("`claude plugin list --json` printed no JSON")?;
    serde_json::from_str(&out.stdout[start..]).map_err(|e| format!("could not parse plugin list: {e}"))
}

pub async fn scan(warnings: &mut Vec<String>) -> Vec<Item> {
    let installed = read_installed();
    let listed = if proc::resolve("claude").is_none() {
        fallback_list(&installed)
    } else {
        match list_from_cli().await {
            Ok(list) => list,
            Err(e) => {
                warnings.push(format!("{e}. Showing plugins from installed_plugins.json instead."));
                fallback_list(&installed)
            }
        }
    };
    let built_in: Vec<String> = listed
        .iter()
        .filter(|p| split_id(&p.id).1 == BUILT_IN)
        .map(|p| p.id.clone())
        .collect();
    let descriptions = built_in_descriptions(built_in).await;
    let known = read_json(&paths::known_marketplaces_file()).unwrap_or(Value::Null);
    // Each plugin's skill, command and agent files are read side by side: opening them is the slow part.
    let (installed, known) = (&installed, &known);
    let mut items: Vec<Item> = std::thread::scope(|s| {
        let reads: Vec<_> = listed
            .into_iter()
            .map(|p| s.spawn(move || to_item(p, installed, known)))
            .collect();
        reads
            .into_iter()
            .map(|r| r.join().expect("reading a plugin panicked"))
            .collect()
    });
    for item in items.iter_mut().filter(|i| i.description.is_none()) {
        item.description = item.meta.get("Plugin id").and_then(|id| descriptions.get(id)).cloned();
    }
    if let Some(file) = desktop_plugin_list() {
        let extra = desktop(&file, &items);
        items.extend(extra);
    }
    items
}

/// The Claude desktop app's own plugin list (`plugin-list/<org>/<account>/plugins.json`). The Windows Store
/// build keeps its data in `Claude-Data/<package>` instead of `Claude`.
/// shortcut: with several accounts signed in, the most recently written list wins; pick by account if that misleads.
fn desktop_roots() -> Vec<PathBuf> {
    let mut roots: Vec<PathBuf> = dirs::config_dir().map(|d| d.join("Claude")).into_iter().collect();
    if let Some(local) = dirs::data_local_dir() {
        roots.extend(subdirs(&local.join("Claude-Data")));
    }
    roots
}

pub(crate) fn desktop_config() -> Option<PathBuf> {
    desktop_roots()
        .into_iter()
        .map(|root| root.join("claude_desktop_config.json"))
        .filter_map(|file| Some((file.metadata().ok()?.modified().ok()?, file)))
        .max()
        .map(|(_, file)| file)
}

pub(crate) fn desktop_plugin_list() -> Option<PathBuf> {
    desktop_roots()
        .iter()
        .flat_map(|r| subdirs(&r.join("plugin-list")))
        .flat_map(|org| subdirs(&org))
        .map(|account| account.join("plugins.json"))
        .filter_map(|f| Some((f.metadata().ok()?.modified().ok()?, f)))
        .max()
        .map(|(_, f)| f)
}

/// Plugins in the desktop app's list that Claude Code doesn't list too (the organization's synced plugins are in both).
/// Kitkeeper can't change them: the desktop app installs, updates and turns them on or off.
fn desktop(file: &Path, listed: &[Item]) -> Vec<Item> {
    let plugins: Vec<CliPlugin> = read_json(file)
        .and_then(|v| v.get("plugins").cloned())
        .and_then(|p| serde_json::from_value(p).ok())
        .unwrap_or_default();
    plugins
        .into_iter()
        .filter_map(|p| {
            // Directory plugins have an id like `<uuid>@anthropic-plugin-directory`: the name is in the manifest.
            let manifest = p
                .install_path
                .as_ref()
                .and_then(|d| read_json(&Path::new(d).join(".claude-plugin").join("plugin.json")))
                .unwrap_or(Value::Null);
            let (id_name, marketplace) = split_id(&p.id);
            let name = manifest
                .get("name")
                .and_then(Value::as_str)
                .map_or(id_name, str::to_string);
            if listed
                .iter()
                .any(|i| i.kind == Kind::Plugin && i.name.eq_ignore_ascii_case(&name))
            {
                return None;
            }
            let mut item = to_item(p, &HashMap::new(), &Value::Null);
            item.name = name;
            item.source = Source::Desktop;
            item.check = CheckInfo::None;
            item.status = Status::Managed;
            item.status_detail = Some(DESKTOP_DETAIL.into());
            item.by_anthropic = ANTHROPIC_DESKTOP_MARKETPLACES.contains(&marketplace.as_str())
                && item
                    .meta
                    .get("Author")
                    .is_some_and(|a| a.eq_ignore_ascii_case("Anthropic"));
            Some(item)
        })
        .collect()
}

/// Built-in plugins have no folder or plugin.json, so their descriptions come from `claude plugin details`.
/// shortcut: kept for the app's life, so a Claude Code update that rewrites one shows after a restart.
static BUILT_IN_DESCRIPTIONS: Mutex<BTreeMap<String, String>> = Mutex::new(BTreeMap::new());

async fn built_in_descriptions(ids: Vec<String>) -> BTreeMap<String, String> {
    let missing: Vec<String> = {
        let known = BUILT_IN_DESCRIPTIONS.lock().unwrap();
        ids.into_iter().filter(|id| !known.contains_key(id)).collect()
    };
    let found = futures::future::join_all(missing.into_iter().map(|id| async move {
        let out = proc::run("claude", &["plugin", "details", &id], None, Duration::from_secs(30))
            .await
            .ok()?;
        Some((id, details_description(&out.stdout)?))
    }))
    .await;
    let mut known = BUILT_IN_DESCRIPTIONS.lock().unwrap();
    known.extend(found.into_iter().flatten());
    known.clone()
}

/// `claude plugin details` prints no JSON: the description is its "Description:" line.
fn details_description(stdout: &str) -> Option<String> {
    let text = stdout
        .lines()
        .find_map(|l| l.trim().strip_prefix("Description:"))?
        .trim();
    (!text.is_empty()).then(|| text.to_string())
}

/// Used when the `claude` CLI isn't available.
fn fallback_list(installed: &HashMap<String, Vec<InstalledEntry>>) -> Vec<CliPlugin> {
    let enabled = read_json(&paths::user_settings_file())
        .and_then(|s| s.get("enabledPlugins").cloned())
        .unwrap_or(Value::Null);
    installed
        .iter()
        .flat_map(|(id, entries)| {
            let enabled = &enabled;
            entries.iter().map(move |e| CliPlugin {
                id: id.clone(),
                version: e.version.clone(),
                scope: e.scope.clone(),
                enabled: enabled.get(id).and_then(Value::as_bool),
                install_path: e.install_path.clone(),
                installed_at: e.installed_at.clone(),
                last_updated: e.last_updated.clone(),
                project_path: e.project_path.clone(),
                ..Default::default()
            })
        })
        .collect()
}

fn to_item(p: CliPlugin, installed: &HashMap<String, Vec<InstalledEntry>>, known: &Value) -> Item {
    let (name, marketplace) = split_id(&p.id);
    let scope = p.scope.clone().unwrap_or_else(|| "user".into());
    let synced = scope == "synced" || marketplace == "synced";

    let entry = installed.get(&p.id).and_then(|entries| {
        entries
            .iter()
            .find(|e| e.install_path.is_some() && e.install_path == p.install_path)
            .or_else(|| entries.iter().find(|e| e.scope.as_deref() == Some(scope.as_str())))
            .cloned()
    });

    // Project and local installs repeat once per project, so their ids carry it; user ids stay as they were.
    let id = match &p.project_path {
        Some(project) => format!("plugin:{}:{}:{}", p.id, scope, project),
        None => format!("plugin:{}:{}", p.id, scope),
    };
    let mut item = Item::new(
        id,
        Kind::Plugin,
        if synced { Source::Synced } else { Source::Marketplace },
        name.clone(),
    );
    item.version = p.version.clone();
    item.scope = Some(scope.clone());
    item.enabled = p.enabled;
    item.origin = Some(marketplace.clone());
    item.installed_at = p.installed_at.clone();
    item.updated_at = p.last_updated.clone();
    item.notes = p.notes.clone();
    item.meta.insert("Plugin id".into(), p.id.clone());
    item.data_bytes = paths::plugin_data_size(&p.id);

    let install_path = p.install_path.as_ref().map(PathBuf::from);
    if let Some(path) = &install_path {
        item.path = Some(path.display().to_string());
        let manifest = read_json(&path.join(".claude-plugin").join("plugin.json")).unwrap_or(Value::Null);
        item.description = manifest.get("description").and_then(Value::as_str).map(str::to_string);
        if item.version.is_none() {
            item.version = manifest.get("version").and_then(Value::as_str).map(str::to_string);
        }
        if let Some(author) = manifest
            .pointer("/author/name")
            .or_else(|| manifest.get("author"))
            .and_then(Value::as_str)
        {
            item.meta.insert("Author".into(), author.to_string());
        }
        if let Some(license) = manifest.get("license").and_then(Value::as_str) {
            item.meta.insert("License".into(), license.to_string());
        }
        item.repo_url = manifest_repo(&manifest);
        item.children = children(path, &manifest, p.mcp_servers.as_ref());
        item.is_mod = component_paths(path, &manifest, "hooks", HOOKS_FILE)
            .iter()
            .any(|f| read_json(f).is_some_and(|h| h.get("modules").is_some()));
    }

    if item.repo_url.is_none() {
        item.repo_url = marketplace_repo(known, &marketplace).map(github_url);
    }
    let anthropic_author = item
        .meta
        .get("Author")
        .is_some_and(|a| a.eq_ignore_ascii_case("Anthropic"));
    // Synced plugins come through the account's organisation, which Kitkeeper can't see past, so their author is taken at its word.
    item.by_anthropic = marketplace == BUILT_IN
        || anthropic_author && (synced || marketplace_repo(known, &marketplace).is_some_and(anthropic_repo));

    let project_path = p
        .project_path
        .clone()
        .or_else(|| entry.as_ref().and_then(|e| e.project_path.clone()))
        .map(PathBuf::from);
    if let Some(pp) = &project_path {
        item.meta.insert("Project".into(), pp.display().to_string());
    }
    let git_sha = entry.as_ref().and_then(|e| e.git_commit_sha.clone());
    if let Some(sha) = &git_sha {
        item.meta
            .insert("Installed commit".into(), sha.chars().take(12).collect());
    }

    if marketplace == BUILT_IN {
        item.status = Status::BuiltIn;
        item.status_detail = Some(BUILT_IN_DETAIL.into());
    }

    item.check = CheckInfo::Plugin {
        plugin_id: p.id.clone(),
        marketplace,
        name,
        installed_version: item.version.clone(),
        git_sha,
        install_path,
        scope,
        project_path,
    };
    item
}

/// The GitHub repo (`owner/repo`) a marketplace was added from, as known_marketplaces.json records it.
pub fn marketplace_repo<'a>(known: &'a Value, marketplace: &str) -> Option<&'a str> {
    known.get(marketplace)?.pointer("/source/repo")?.as_str()
}

pub fn split_id(id: &str) -> (String, String) {
    match id.rsplit_once('@') {
        Some((name, mkt)) => (name.to_string(), mkt.to_string()),
        None => (id.to_string(), String::new()),
    }
}

fn manifest_repo(manifest: &Value) -> Option<String> {
    let raw = manifest
        .get("repository")
        .and_then(|r| r.as_str().or_else(|| r.get("url").and_then(Value::as_str)))
        .or_else(|| manifest.get("homepage").and_then(Value::as_str))?;
    if let Some(repo) = github_repo_from_url(raw) {
        return Some(github_url(&repo));
    }
    raw.starts_with("http").then(|| raw.to_string())
}

fn skill_folders(root: &Path, manifest: &Value) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    for folder in component_paths(root, manifest, "skills", "skills") {
        if folder.join("SKILL.md").is_file() {
            dirs.push(folder);
        } else {
            dirs.extend(subdirs(&folder));
        }
    }
    dirs
}

/// Only resolve a unique match inside the installed plugin.
pub fn skill_folder(root: &Path, name: &str) -> Option<PathBuf> {
    let root = root.canonicalize().ok()?;
    let manifest = read_json(&root.join(".claude-plugin/plugin.json")).unwrap_or(Value::Null);
    let mut found = None;
    for dir in skill_folders(&root, &manifest) {
        let dir = dir.canonicalize().ok()?;
        let md = dir.join("SKILL.md");
        if !dir.starts_with(&root) || !md.is_file() || md.symlink_metadata().ok()?.is_symlink() {
            continue;
        }
        if read_front_matter(&md).name.unwrap_or_else(|| file_name(&dir)) == name {
            if found.as_ref().is_some_and(|other| other != &dir) {
                return None;
            }
            found = Some(dir);
        }
    }
    found
}

/// Skills, commands, agents, MCP servers and hooks a plugin ships.
pub fn children(root: &Path, manifest: &Value, mcp_from_cli: Option<&serde_json::Map<String, Value>>) -> Vec<Child> {
    let mut out = Vec::new();
    // A declared "./skills/x" or "./commands/x.md" is also inside its default folder.
    let mut seen: Vec<PathBuf> = Vec::new();

    for dir in skill_folders(root, manifest) {
        if seen.contains(&dir) {
            continue;
        }
        seen.push(dir.clone());
        let skill_md = dir.join("SKILL.md");
        if skill_md.is_file() {
            let fm = read_front_matter(&skill_md);
            out.push(Child {
                kind: "skill".into(),
                name: fm.name.unwrap_or_else(|| file_name(&dir)),
                description: fm.description,
            });
        }
    }
    for (kind, dir) in [("command", "commands"), ("agent", "agents")] {
        for path in component_paths(root, manifest, dir, dir) {
            let files = if path.is_file() {
                vec![path]
            } else {
                markdown_files(&path)
            };
            for file in files {
                if seen.contains(&file) {
                    continue;
                }
                seen.push(file.clone());
                let fm = read_front_matter(&file);
                out.push(Child {
                    kind: kind.into(),
                    name: fm.name.unwrap_or_else(|| file_stem(&file)),
                    description: fm.description,
                });
            }
        }
    }

    let mut mcp: Vec<String> = mcp_from_cli.map(|m| m.keys().cloned().collect()).unwrap_or_default();
    if mcp.is_empty() {
        let from_file = read_json(&root.join(".mcp.json"))
            .and_then(|v| v.get("mcpServers").cloned().or(Some(v)))
            .or_else(|| manifest.get("mcpServers").cloned());
        if let Some(Value::Object(map)) = from_file {
            mcp = map.keys().cloned().collect();
        }
    }
    out.extend(mcp.into_iter().map(|name| Child {
        kind: "mcp".into(),
        name,
        description: None,
    }));

    if let Some(Value::Object(config)) = manifest.get("hooks") {
        let hooks = config.get("hooks").and_then(Value::as_object).unwrap_or(config);
        out.extend(hooks.keys().map(|event| Child {
            kind: "hook".into(),
            name: event.clone(),
            description: None,
        }));
    }
    for file in component_paths(root, manifest, "hooks", HOOKS_FILE) {
        if let Some(Value::Object(hooks)) = read_json(&file).and_then(|v| v.get("hooks").cloned()) {
            out.extend(hooks.keys().map(|event| Child {
                kind: "hook".into(),
                name: event.clone(),
                description: None,
            }));
        }
    }
    out
}

const HOOKS_FILE: &str = "hooks/hooks.json";

/// The default place for a component plus the paths plugin.json adds to it (`"./x"` or `["./x", ...]`).
fn component_paths(root: &Path, manifest: &Value, key: &str, default: &str) -> Vec<PathBuf> {
    let declared: Vec<&str> = match manifest.get(key) {
        Some(Value::String(s)) => vec![s.as_str()],
        Some(Value::Array(list)) => list.iter().filter_map(Value::as_str).collect(),
        _ => Vec::new(),
    };
    let mut out = vec![root.join(default)];
    for rel in declared.into_iter().map(Path::new) {
        // Absolute paths and `..` would reach outside the plugin folder.
        let inside = rel
            .components()
            .all(|c| matches!(c, Component::CurDir | Component::Normal(_)));
        // Path equality ignores `./` and trailing slashes, so a declared "./skills/" matches the default.
        let path = root.join(rel);
        if inside && !out.contains(&path) {
            out.push(path);
        }
    }
    out
}

fn subdirs(dir: &Path) -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_dir())
        .collect();
    v.sort();
    v
}

fn markdown_files(dir: &Path) -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|e| e == "md"))
        .collect();
    v.sort();
    v
}

fn file_name(p: &Path) -> String {
    p.file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default()
}

fn file_stem(p: &Path) -> String {
    p.file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_cli_list_output() {
        let json = r#"[{"id":"runpod@runpod","version":"1.2.0","scope":"user","enabled":true,
            "installPath":"C:\\x","installedAt":"2026-08-30T19:18:35.518Z","lastUpdated":"2026-08-30T19:18:35.518Z",
            "mcpServers":{"runpod":{"type":"http","url":"https://mcp.getrunpod.io/"}},"projectEnabled":false},
            {"id":"design@synced","version":"1.2.0","scope":"synced","enabled":true,"installPath":"C:\\y"}]"#;
        let list: Vec<CliPlugin> = serde_json::from_str(json).unwrap();
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].mcp_servers.as_ref().unwrap().len(), 1);
        let item = to_item(list.into_iter().nth(1).unwrap(), &HashMap::new(), &Value::Null);
        assert_eq!(item.source, Source::Synced);
        assert_eq!(item.id, "plugin:design@synced:synced");
    }

    #[test]
    fn built_in_plugins_say_so_before_any_check() {
        let p = |id: &str| CliPlugin {
            id: id.into(),
            ..Default::default()
        };
        assert_eq!(
            to_item(p("cc-plugin-privacy@builtin"), &HashMap::new(), &Value::Null).status,
            Status::BuiltIn
        );
        assert_eq!(
            to_item(p("x@m"), &HashMap::new(), &Value::Null).status,
            Status::Unchecked
        );
    }

    #[test]
    fn a_built_in_description_is_read_from_plugin_details() {
        let out = "cc-plugin-easel\n  Description: Draws charts in the transcript\n  Source: cc-plugin-easel@builtin\n\nComponent inventory\n  Skills (0)\n";
        assert_eq!(
            details_description(out).as_deref(),
            Some("Draws charts in the transcript")
        );
        assert_eq!(details_description("Plugin \"x\" not found"), None);
        assert_eq!(details_description("  Description:  \n"), None);
    }

    #[test]
    fn only_anthropics_own_plugins_are_marked_as_made_by_anthropic() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join(".claude-plugin")).unwrap();
        let author = |name: &str| {
            std::fs::write(
                dir.path().join(".claude-plugin/plugin.json"),
                format!(r#"{{ "author": {{ "name": "{name}" }} }}"#),
            )
            .unwrap()
        };
        let known = serde_json::json!({
            "official": { "source": { "source": "github", "repo": "anthropics/claude-plugins-official" } },
            "other": { "source": { "source": "github", "repo": "someone/plugins" } }
        });
        let marked = |id: &str| {
            let p = CliPlugin {
                id: id.into(),
                install_path: Some(dir.path().display().to_string()),
                ..Default::default()
            };
            to_item(p, &HashMap::new(), &known).by_anthropic
        };
        author("Anthropic");
        assert!(marked("a@official"));
        assert!(!marked("a@other"), "anyone can name Anthropic as the author");
        author("Google LLC");
        assert!(
            !marked("a@official"),
            "Anthropic's marketplace also lists partners' plugins"
        );
        let built_in = CliPlugin {
            id: "cc-plugin-privacy@builtin".into(),
            ..Default::default()
        };
        assert!(to_item(built_in, &HashMap::new(), &Value::Null).by_anthropic);
        assert!(!marked("a@synced"));
        author("Anthropic");
        assert!(marked("a@synced"), "a synced plugin is taken at its word");
        assert!(anthropic_repo("anthropics/skills"));
        assert!(!anthropic_repo("anthropics-fan/skills"));
        assert!(!anthropic_repo("someone/anthropics"));
    }

    #[test]
    fn mods_are_plugins_whose_hooks_load_modules() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("hooks")).unwrap();
        let plugin = || CliPlugin {
            id: "always-skill@local-mods".into(),
            install_path: Some(dir.path().display().to_string()),
            ..Default::default()
        };
        std::fs::write(dir.path().join("hooks/hooks.json"), r#"{"hooks":{"Stop":[]}}"#).unwrap();
        assert!(!to_item(plugin(), &HashMap::new(), &Value::Null).is_mod);
        std::fs::write(
            dir.path().join("hooks/hooks.json"),
            r#"{ "modules": ["./register.tsx"] }"#,
        )
        .unwrap();
        assert!(to_item(plugin(), &HashMap::new(), &Value::Null).is_mod);
    }

    #[test]
    fn splits_plugin_ids() {
        assert_eq!(
            split_id("frontend-design@claude-plugins-official"),
            ("frontend-design".into(), "claude-plugins-official".into())
        );
    }

    #[test]
    fn inline_hooks_count_even_without_a_hooks_file() {
        let dir = tempfile::tempdir().unwrap();
        let manifest = serde_json::json!({"hooks":{"SessionStart":[{}]}});
        let entries = children(dir.path(), &manifest, None);
        assert!(entries.iter().any(|c| c.kind == "hook" && c.name == "SessionStart"));
    }

    #[test]
    fn reads_children_from_plugin_folder() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::create_dir_all(root.join("skills/alpha")).unwrap();
        std::fs::write(
            root.join("skills/alpha/SKILL.md"),
            "---\nname: alpha\ndescription: A\n---\n",
        )
        .unwrap();
        std::fs::create_dir_all(root.join("commands")).unwrap();
        std::fs::write(root.join("commands/go.md"), "# go").unwrap();
        std::fs::write(root.join(".mcp.json"), r#"{"mcpServers":{"srv":{}}}"#).unwrap();
        let kids = children(root, &Value::Null, None);
        let names: Vec<_> = kids.iter().map(|c| format!("{}:{}", c.kind, c.name)).collect();
        assert_eq!(names, ["skill:alpha", "command:go", "mcp:srv"]);
    }

    #[test]
    fn reads_components_from_paths_plugin_json_declares() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("plugin");
        for (file, text) in [
            ("plugin/skills/alpha/SKILL.md", "---\nname: alpha\n---\n"),
            ("plugin/.claude/skills/beta/SKILL.md", "---\nname: beta\n---\n"),
            ("outside/gamma/SKILL.md", "---\nname: gamma\n---\n"),
            ("plugin/hooks/hooks.json", r#"{"hooks":{"Stop":[]}}"#),
            (
                "plugin/hooks/band.json",
                r#"{"hooks":{"SessionStart":[]},"modules":["./band/register.tsx"]}"#,
            ),
        ] {
            let path = dir.path().join(file);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, text).unwrap();
        }
        let outside = dir.path().join("outside").display().to_string();
        let manifest = serde_json::json!({
            "skills": ["./skills/", "./skills/alpha", "./.claude/skills", "../outside", outside],
            "hooks": ["./hooks/hooks.json", "./hooks/band.json"],
        });
        let names: Vec<_> = children(&root, &manifest, None)
            .iter()
            .map(|c| format!("{}:{}", c.kind, c.name))
            .collect();
        assert_eq!(names, ["skill:alpha", "skill:beta", "hook:Stop", "hook:SessionStart"]);

        std::fs::create_dir_all(root.join(".claude-plugin")).unwrap();
        std::fs::write(root.join(".claude-plugin/plugin.json"), manifest.to_string()).unwrap();
        let plugin = CliPlugin {
            id: "x@m".into(),
            install_path: Some(root.display().to_string()),
            ..Default::default()
        };
        assert!(to_item(plugin, &HashMap::new(), &Value::Null).is_mod);
    }

    #[test]
    fn project_installs_get_an_id_per_project() {
        let id = |scope: &str, project: Option<&str>| {
            let p = CliPlugin {
                id: "x@m".into(),
                scope: Some(scope.into()),
                project_path: project.map(str::to_string),
                ..Default::default()
            };
            to_item(p, &HashMap::new(), &Value::Null).id
        };
        assert_eq!(id("user", None), "plugin:x@m:user");
        assert_ne!(id("project", Some("C:\\a")), id("project", Some("C:\\b")));
    }

    #[test]
    fn the_desktop_apps_own_plugins_are_listed_once_and_read_only() {
        let dir = tempfile::tempdir().unwrap();
        let plugin = |folder: &str, manifest: &str| {
            let root = dir.path().join(folder);
            std::fs::create_dir_all(root.join(".claude-plugin")).unwrap();
            std::fs::write(root.join(".claude-plugin/plugin.json"), manifest).unwrap();
            root.display().to_string().replace('\\', "/")
        };
        let simplifier = plugin(
            "a",
            r#"{ "name": "code-simplifier", "author": { "name": "Anthropic" } }"#,
        );
        let synced = plugin("b", r#"{ "name": "data", "author": { "name": "Anthropic" } }"#);
        let upload = plugin("c", r#"{ "name": "mine", "author": { "name": "Anthropic" } }"#);
        let partner = plugin("d", r#"{ "name": "meta-vr", "author": { "name": "Meta" } }"#);
        let file = dir.path().join("plugins.json");
        std::fs::write(
            &file,
            format!(
                r#"{{ "plugins": [
                    {{ "id": "29ab@anthropic-plugin-directory", "enabled": true, "installPath": "{simplifier}" }},
                    {{ "id": "data@knowledge-work-plugins", "enabled": true, "installPath": "{synced}" }},
                    {{ "id": "mine@My Uploads", "enabled": false, "installPath": "{upload}" }},
                    {{ "id": "83ae@anthropic-plugin-directory", "enabled": true, "installPath": "{partner}" }}
                ] }}"#
            ),
        )
        .unwrap();
        let listed = [Item::new(
            "plugin:data@synced:synced".into(),
            Kind::Plugin,
            Source::Synced,
            "data".into(),
        )];

        let items = desktop(&file, &listed);
        let names: Vec<&str> = items.iter().map(|i| i.name.as_str()).collect();
        assert_eq!(
            names,
            ["code-simplifier", "mine", "meta-vr"],
            "Claude Code already lists the synced one"
        );
        assert!(
            items
                .iter()
                .all(|i| i.source == Source::Desktop && i.status == Status::Managed)
        );
        assert!(
            items.iter().all(|i| matches!(i.check, CheckInfo::None)),
            "nothing to check or update"
        );
        assert_eq!(items[1].enabled, Some(false));
        let marked: Vec<bool> = items.iter().map(|i| i.by_anthropic).collect();
        assert_eq!(marked, [true, false, false], "an upload can name anyone as its author");
        assert!(desktop(&dir.path().join("missing.json"), &listed).is_empty());
    }
}
