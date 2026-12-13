//! Discover: the plugins listed in the marketplaces you've added, read from their catalogs on
//! disk (the copies the update check refreshes). Nothing is run; a plugin whose files are on GitHub
//! is looked up only when its review asks (`look_up`).

use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use futures::stream::{self, StreamExt};
use serde::Serialize;
use serde_json::Value;

use crate::cost::{self, Cost};
use crate::model::{CheckInfo, Child, Item, Kind, Source, now_ms};
use crate::paths;
use crate::scan::plugins::{children, marketplace_repo, split_id};
use crate::scan::{anthropic_repo, read_json};
use crate::updates::plugins::{locate, relative_source};
use crate::updates::risk::{self, Risk};
use crate::updates::skills::Github;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    /// `name@marketplace`, as `claude plugin install` takes it.
    pub id: String,
    pub name: String,
    pub marketplace: String,
    pub description: Option<String>,
    pub version: Option<String>,
    pub category: Option<String>,
    pub author: Option<String>,
    /// It names Anthropic as its author, in a marketplace from Anthropic's GitHub (which also lists partners' plugins).
    pub by_anthropic: bool,
    /// Its keywords and tags, for search.
    pub keywords: Vec<String>,
    /// Its homepage or repository (https). Shown only: `open_catalog_page` looks it up again.
    pub page: Option<String>,
    /// local | github | url | git-subdir | npm | command, as the catalog names it.
    pub source: String,
    /// Where its files come from when they aren't in the marketplace copy: a repo, URL, npm package or command.
    pub from: Option<String>,
    /// What it ships, from its files in the marketplace copy; `None` when they're elsewhere.
    pub contents: Option<Contents>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Contents {
    pub children: Vec<Child>,
    pub cost: Option<Cost>,
    /// Hooks, MCP servers, scripts and pre-approved tools in its files.
    pub risks: Vec<Risk>,
}

pub fn list() -> Vec<Entry> {
    list_from(&read_json(&paths::known_marketplaces_file()).unwrap_or(Value::Null))
}

fn list_from(known: &Value) -> Vec<Entry> {
    let mut catalogs = Vec::new();
    for (marketplace, m) in known.as_object().into_iter().flatten() {
        let Some(location) = m.get("installLocation").and_then(Value::as_str).map(PathBuf::from) else {
            continue;
        };
        let Some(catalog) = read_json(&location.join(".claude-plugin").join("marketplace.json")) else {
            continue;
        };
        let anthropic = marketplace_repo(known, marketplace).is_some_and(anthropic_repo);
        catalogs.push((marketplace, location, catalog, anthropic));
    }
    let work: Vec<_> = catalogs
        .iter()
        .flat_map(|(m, location, catalog, anthropic)| {
            let plugins = catalog.get("plugins").and_then(Value::as_array).into_iter().flatten();
            plugins.map(move |e| (m.as_str(), location.as_path(), e, *anthropic))
        })
        .collect();
    // Reading a local plugin's folder for its contents and cost is the slow part, so entries are read on several threads,
    // each taking every nth one so a marketplace full of local plugins is shared out; the list keeps its order.
    let threads = std::thread::available_parallelism().map_or(4, |n| n.get().min(8));
    let mut slots: Vec<Option<Entry>> = std::iter::repeat_with(|| None).take(work.len()).collect();
    std::thread::scope(|s| {
        let parts: Vec<_> = (0..threads)
            .map(|t| {
                let work = &work;
                s.spawn(move || {
                    work.iter()
                        .enumerate()
                        .skip(t)
                        .step_by(threads)
                        .map(|(i, &(m, location, e, anthropic))| (i, entry(m, location, e, anthropic)))
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        for part in parts {
            for (i, e) in part.join().expect("reading a catalog entry panicked") {
                slots[i] = e;
            }
        }
    });
    slots.into_iter().flatten().collect()
}

fn entry(marketplace: &str, location: &Path, e: &Value, anthropic_marketplace: bool) -> Option<Entry> {
    let name = e.get("name")?.as_str()?.to_string();
    let text = |key: &str| e.get(key).and_then(Value::as_str).map(str::to_string);
    let (source, from, contents) = match e.get("source") {
        Some(Value::String(rel)) => ("local".to_string(), None, local_contents(&name, location, rel, e)),
        Some(Value::Object(src)) => {
            let kind = src.get("source").and_then(Value::as_str).unwrap_or_default();
            (kind.to_string(), describe(kind, src), None)
        }
        _ => (String::new(), None, None),
    };
    let author = e
        .pointer("/author/name")
        .or_else(|| e.get("author"))
        .and_then(Value::as_str)
        .map(str::to_string);
    Some(Entry {
        id: format!("{name}@{marketplace}"),
        description: text("description"),
        version: text("version"),
        category: text("category"),
        by_anthropic: anthropic_marketplace && author.as_deref().is_some_and(|a| a.eq_ignore_ascii_case("Anthropic")),
        author,
        keywords: ["keywords", "tags"]
            .iter()
            .filter_map(|k| e.get(k).and_then(Value::as_array))
            .flatten()
            .filter_map(Value::as_str)
            .map(str::to_string)
            .collect(),
        page: page(e),
        marketplace: marketplace.to_string(),
        name,
        source,
        from,
        contents,
    })
}

fn local_contents(name: &str, location: &Path, rel: &str, entry: &Value) -> Option<Contents> {
    let rel = relative_source(rel);
    // A catalog can't point outside its own marketplace folder.
    if !Path::new(rel)
        .components()
        .all(|c| matches!(c, Component::CurDir | Component::Normal(_)))
    {
        return None;
    }
    let dir = location.join(rel);
    if !dir.is_dir() {
        return None;
    }
    Some(contents_in(&dir, name, entry))
}

fn contents_in(dir: &Path, name: &str, entry: &Value) -> Contents {
    // A `strict: false` entry declares its components in the catalog instead of a plugin.json.
    // shortcut: Claude Code merges the two when both exist, this takes plugin.json alone; merge if such a plugin lists wrong.
    let manifest = read_json(&dir.join(risk::PLUGIN_JSON)).unwrap_or_else(|| entry.clone());
    let mut item = Item::new(String::new(), Kind::Plugin, Source::Marketplace, name.to_string());
    item.children = children(dir, &manifest, None);
    Contents {
        cost: cost::estimate(&item),
        children: item.children,
        risks: risk::in_folder(dir, entry),
    }
}

/// Files read from GitHub to look a plugin up: its .md and .json, which hold its skills, commands,
/// agents, hooks and MCP servers. Other files only count by name (scripts), so they're left empty.
const READ_EXTENSIONS: &[&str] = &["md", "json"];
const MAX_READ: usize = 300;
const MAX_FILES: usize = 5000;
const MAX_BYTES: u64 = 512 * 1024;

/// What a plugin whose files are on GitHub ships: a copy of its .md and .json files in a temp
/// folder, read as a local plugin is. Nothing in it runs.
pub async fn look_up(id: &str) -> Result<Contents, String> {
    let (name, marketplace) = split_id(id);
    let (_, entry) = locate(&marketplace, &name)?;
    let (repo, folder, at) = github_source(&entry)
        .ok_or_else(|| format!("`{name}` isn't on GitHub, so its files can't be read before you install it"))?;
    let gh = Github::new().await;
    let files = gh.files(&repo, &folder, &at).await?;
    let files: Vec<(PathBuf, String, u64)> = files
        .into_iter()
        .filter_map(|(rel, size)| safe_relative(&rel).map(|p| (p, rel, size)))
        .collect();
    let prefix = if folder.is_empty() {
        String::new()
    } else {
        format!("{folder}/")
    };
    let is_text = |p: &Path| {
        p.extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| READ_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
    };
    // Left empty, it could hide hooks, MCP servers or allowed tools, so the review would say none.
    if let Some((_, rel, _)) = files.iter().find(|(p, _, size)| *size > MAX_BYTES && is_text(p)) {
        return Err(format!("`{rel}` is too big to read from GitHub."));
    }
    // Owned paths: the command's future must be Send, which borrowed stream items trip up.
    let read: Vec<(PathBuf, String)> = files
        .iter()
        .filter(|(p, _, _)| is_text(p))
        .map(|(p, rel, _)| (p.clone(), format!("{prefix}{rel}")))
        .collect();
    if files.len() > MAX_FILES || read.len() > MAX_READ {
        return Err("It has too many files to read from GitHub.".into());
    }
    let (gh, repo, at) = (&gh, repo.as_str(), at.as_str());
    let reads: Vec<_> = read
        .into_iter()
        .map(|(p, path)| async move { gh.raw(repo, at, &path).await.map(|text| (p, text)) })
        .collect();
    let texts: Vec<Result<(PathBuf, String), String>> = stream::iter(reads).buffer_unordered(8).collect().await;

    let tmp = TempDir::new()?;
    for (p, _, _) in &files {
        write(&tmp.0.join(p), "")?;
    }
    for text in texts {
        let (p, text) = text?;
        write(&tmp.0.join(p), &text)?;
    }
    Ok(contents_in(&tmp.0, &name, &entry))
}

/// `owner/repo`, the folder in it ("" for the whole repo) and the commit or ref to read, for a
/// catalog entry whose files are on GitHub. Anything that could leave the repo is refused.
fn github_source(entry: &Value) -> Option<(String, String, String)> {
    let src = entry.get("source")?.as_object()?;
    let get = |key: &str| src.get(key).and_then(Value::as_str);
    let repo = match get("source")? {
        "github" => get("repo")?.to_string(),
        "url" | "git-subdir" => get("url")?
            .strip_prefix("https://github.com/")?
            .trim_end_matches('/')
            .trim_end_matches(".git")
            .to_string(),
        _ => return None,
    };
    let part = |s: &str| {
        !s.is_empty() && s != "." && s != ".." && s.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
    };
    let (owner, name) = repo.split_once('/')?;
    if !part(owner) || !part(name) {
        return None;
    }
    let folder = get("path").unwrap_or_default().trim_matches('/').to_string();
    if !folder.is_empty() && !folder.split('/').all(part) {
        return None;
    }
    let at = get("sha").or_else(|| get("ref")).unwrap_or("HEAD").to_string();
    if !at.split('/').all(part) {
        return None;
    }
    Some((repo, folder, at))
}

/// A path from GitHub's tree as a relative path that stays inside the folder it's written to.
fn safe_relative(rel: &str) -> Option<PathBuf> {
    let p = PathBuf::from(rel);
    p.components()
        .all(|c| matches!(c, Component::Normal(_)))
        .then_some(p)
        .filter(|p| p.components().count() > 0)
}

fn write(path: &Path, text: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::write(path, text).map_err(|e| e.to_string())
}

/// A folder in the temp directory, removed when dropped.
struct TempDir(PathBuf);

impl TempDir {
    fn new() -> Result<Self, String> {
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let n = NEXT.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!("kitkeeper-lookup-{}-{}-{n}", std::process::id(), now_ms()));
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        Ok(TempDir(dir))
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn describe(kind: &str, src: &serde_json::Map<String, Value>) -> Option<String> {
    let get = |key: &str| src.get(key).and_then(Value::as_str);
    let bare = |url: &str| {
        let url = url.split_once("://").map_or(url, |(_, rest)| rest);
        url.trim_end_matches('/').trim_end_matches(".git").to_string()
    };
    match kind {
        "github" => get("repo").map(|r| format!("github.com/{r}")),
        "url" => get("url").map(bare),
        "git-subdir" => get("url").map(|u| match get("path") {
            Some(p) => format!("{}/{}", bare(u), p.trim_matches('/')),
            None => bare(u),
        }),
        "npm" => get("package").map(str::to_string),
        "command" => get("command").map(str::to_string),
        _ => None,
    }
}

/// An https page for the plugin: its homepage, else its repository.
fn page(e: &Value) -> Option<String> {
    let https = |u: &str| {
        u.starts_with("https://")
            .then(|| u.trim_end_matches(".git").to_string())
    };
    let repository = e
        .get("repository")
        .and_then(|r| r.as_str().or_else(|| r.get("url").and_then(Value::as_str)));
    let src = e.get("source").filter(|s| s.is_object());
    let from_source = src.and_then(|s| match s.get("source").and_then(Value::as_str)? {
        "github" => s
            .get("repo")
            .and_then(Value::as_str)
            .map(|r| format!("https://github.com/{r}")),
        "url" | "git-subdir" => s.get("url").and_then(Value::as_str).and_then(https),
        _ => None,
    });
    e.get("homepage")
        .and_then(Value::as_str)
        .and_then(https)
        .or_else(|| repository.and_then(https))
        .or(from_source)
}

/// The page to open for a listed plugin, looked up again so the UI can't name any other URL.
pub fn page_for(id: &str) -> Result<String, String> {
    let (name, marketplace) = split_id(id);
    let (_, entry) = locate(&marketplace, &name)?;
    page(&entry).ok_or_else(|| format!("`{name}` lists no web page"))
}

/// The job item for installing `name@marketplace`, for your user. Only plugins your marketplaces list.
pub fn install_item(id: &str) -> Result<Item, String> {
    let (name, marketplace) = split_id(id);
    locate(&marketplace, &name)?;
    let mut item = Item::new(id.to_string(), Kind::Plugin, Source::Marketplace, name.clone());
    item.check = CheckInfo::Plugin {
        plugin_id: id.to_string(),
        marketplace,
        name,
        installed_version: None,
        git_sha: None,
        install_path: None,
        scope: "user".into(),
        project_path: None,
    };
    Ok(item)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn lists_local_plugins_with_contents_and_remote_ones_with_their_origin() {
        let dir = tempfile::tempdir().unwrap();
        let write = |rel: &str, text: &str| {
            let path = dir.path().join(rel);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, text).unwrap();
        };
        write(
            "plugins/a/skills/s/SKILL.md",
            "---\nname: s\ndescription: Does a thing.\n---\n",
        );
        write("plugins/a/hooks/hooks.json", "{\"hooks\":{\"SessionStart\":[]}}");
        write("secret/notes.sh", "echo");
        let catalog = json!({ "plugins": [
            { "name": "a", "source": "./plugins/a", "author": { "name": "Ann" }, "homepage": "http://insecure.example",
              "keywords": ["db", 3], "tags": ["sql"] },
            { "name": "b", "source": { "source": "git-subdir", "url": "https://github.com/o/r.git", "path": "plugins/b" } },
            { "name": "c", "source": { "source": "github", "repo": "o/c" } },
            { "name": "escape", "source": "../secret" },
            { "source": "./plugins/a" }
        ]});
        write(".claude-plugin/marketplace.json", &catalog.to_string());
        let known = json!({ "m": { "installLocation": dir.path() }, "gone": { "installLocation": "/nowhere" } });

        let entries = list_from(&known);
        let ids: Vec<&str> = entries.iter().map(|e| e.id.as_str()).collect();
        assert_eq!(
            ids,
            ["a@m", "b@m", "c@m", "escape@m"],
            "an entry without a name is skipped"
        );

        let a = &entries[0];
        assert_eq!(a.author.as_deref(), Some("Ann"));
        assert_eq!(a.keywords, ["db", "sql"], "keywords and tags, text only");
        let contents = a.contents.as_ref().unwrap();
        let kinds: Vec<&str> = contents.children.iter().map(|c| c.kind.as_str()).collect();
        assert_eq!(kinds, ["skill", "hook"]);
        assert!(contents.cost.as_ref().is_some_and(|c| c.total > 0));
        assert_eq!(
            contents.risks.iter().map(|r| r.kind).collect::<Vec<_>>(),
            [risk::RiskKind::Hooks]
        );

        assert_eq!(entries[1].from.as_deref(), Some("github.com/o/r/plugins/b"));
        assert!(entries[1].contents.is_none());
        assert_eq!(entries[2].from.as_deref(), Some("github.com/o/c"));
        assert!(
            entries[3].contents.is_none(),
            "a source outside the marketplace folder isn't read"
        );

        assert_eq!(page(&catalog["plugins"][0]), None, "only https pages");
        assert_eq!(
            github_source(&catalog["plugins"][0]),
            None,
            "a local plugin isn't looked up"
        );
        assert_eq!(page(&catalog["plugins"][1]).as_deref(), Some("https://github.com/o/r"));
        assert_eq!(page(&catalog["plugins"][2]).as_deref(), Some("https://github.com/o/c"));
    }

    #[test]
    fn reads_github_sources_and_refuses_ones_that_leave_the_repo() {
        let src = |s: Value| github_source(&json!({ "source": s }));
        let some = |repo: &str, folder: &str, at: &str| Some((repo.to_string(), folder.to_string(), at.to_string()));
        assert_eq!(
            src(
                json!({ "source": "git-subdir", "url": "https://github.com/o/r.git", "path": "/plugins/b/", "ref": "v1.5.5", "sha": "abc123" })
            ),
            some("o/r", "plugins/b", "abc123"),
            "the pinned commit wins over the tag"
        );
        assert_eq!(
            src(json!({ "source": "url", "url": "https://github.com/o/r.git", "ref": "release/2" })),
            some("o/r", "", "release/2")
        );
        assert_eq!(
            src(json!({ "source": "github", "repo": "o/c" })),
            some("o/c", "", "HEAD")
        );
        for bad in [
            json!({ "source": "url", "url": "https://gitlab.com/o/r.git" }),
            json!({ "source": "url", "url": "https://github.com/o/r/extra" }),
            json!({ "source": "github", "repo": "../r" }),
            json!({ "source": "git-subdir", "url": "https://github.com/o/r", "path": "a/../../b" }),
            json!({ "source": "github", "repo": "o/r", "ref": "main?x=1" }),
            json!({ "source": "npm", "package": "p" }),
        ] {
            assert_eq!(src(bad.clone()), None, "{bad}");
        }
        assert_eq!(
            safe_relative("skills/a/SKILL.md"),
            Some(PathBuf::from("skills/a/SKILL.md"))
        );
        assert_eq!(safe_relative("../x"), None);
        assert_eq!(safe_relative("/etc/x"), None);
        assert_eq!(safe_relative(""), None);
    }
}
