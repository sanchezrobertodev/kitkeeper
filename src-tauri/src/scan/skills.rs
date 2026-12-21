//! Skills in ~/.claude/skills (tracked by the `skills` CLI lockfile or not) and
//! in <project>/.claude/skills for each project folder in settings.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use serde::Deserialize;
use serde_json::Value;

use super::{anthropic_repo, github_url, read_front_matter, read_json};
use crate::model::{CheckInfo, Item, Kind, Source};
use crate::settings::Settings;
use crate::updates::plugins::folders_differ;
use crate::{health, paths};

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LockEntry {
    pub source: Option<String>,
    pub source_type: Option<String>,
    pub source_url: Option<String>,
    pub skill_path: Option<String>,
    pub skill_folder_hash: Option<String>,
    pub plugin_name: Option<String>,
    pub installed_at: Option<String>,
    pub updated_at: Option<String>,
}

pub fn read_lock(path: &Path) -> HashMap<String, LockEntry> {
    read_json(path)
        .and_then(|v| v.get("skills").cloned())
        .and_then(|s| serde_json::from_value(s).ok())
        .unwrap_or_default()
}

pub fn scan(settings: &Settings, warnings: &mut Vec<String>) -> Vec<Item> {
    let lock = read_lock(&paths::skill_lock_file());
    let mut items = user_skills(&paths::user_skills_dir(), &lock);
    items.extend(synced_skills(&paths::user_skills_dir().join("synced")));

    items.extend(project_skills(&settings.projects, warnings));
    items
}

fn project_skills(projects: &[String], warnings: &mut Vec<String>) -> Vec<Item> {
    let mut items = vec![];
    for project in projects {
        let root = PathBuf::from(project);
        if !root.is_dir() {
            warnings.push(format!("Project folder not found: {project}"));
        }
    }
    for root in crate::agents::project_folders(projects) {
        for dir in skill_dirs(&root.join(".claude").join("skills")) {
            items.push(project_skill(&dir, &root));
        }
    }
    items
}

// Claude owns this cache. Never attach a skills-CLI lock entry or a release
// installer to a download. Do not follow directory links out of the cache.
fn synced_skills(root: &Path) -> Vec<Item> {
    let mut items = Vec::new();
    let mut stack = vec![(root.to_path_buf(), 0)];
    while let Some((dir, depth)) = stack.pop() {
        if crate::actions::is_link(&dir) || !dir.is_dir() {
            continue;
        }
        if depth > 0 && dir.join("SKILL.md").is_file() {
            let mut item = base_item(&dir, format!("synced-skill:{}", dir.display()), Source::Synced);
            item.scope = Some("global".into());
            item.origin = Some("claude.ai".into());
            item.check = CheckInfo::None;
            item.status = crate::model::Status::Managed;
            items.push(item);
        } else if depth < 5 {
            for entry in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
                if entry.file_type().is_ok_and(|t| t.is_dir()) {
                    stack.push((entry.path(), depth + 1));
                }
            }
        }
    }
    items.sort_by(|a, b| a.id.cmp(&b.id));
    items
}

/// Claude Code loads folders here. The shared installer lock may outlive a Claude link.
pub(crate) fn user_skills(dir: &Path, lock: &HashMap<String, LockEntry>) -> Vec<Item> {
    skill_dirs(dir).iter().map(|d| user_skill(d, lock)).collect()
}

/// Folders that contain a SKILL.md (following symlinks/junctions).
fn skill_dirs(root: &Path) -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = std::fs::read_dir(root)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.join("SKILL.md").is_file())
        .collect();
    v.sort();
    v
}

fn dir_name(dir: &Path) -> String {
    dir.file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default()
}

fn base_item(dir: &Path, id: String, source: Source) -> Item {
    let folder = dir_name(dir);
    let fm = read_front_matter(&dir.join("SKILL.md"));
    let mut item = Item::new(
        id,
        Kind::Skill,
        source,
        fm.name.clone().unwrap_or_else(|| folder.clone()),
    );
    item.description = fm.description;
    item.version = fm.version;
    item.path = Some(dir.display().to_string());
    if fm.name.is_some_and(|n| n != folder) {
        item.meta.insert("Folder".into(), folder);
    }
    if crate::actions::is_link(dir)
        && let Ok(target) = std::fs::read_link(dir)
    {
        item.meta.insert("Links to".into(), target.display().to_string());
    }
    if let Some(release) = read_json(&dir.join("skill-release.json")) {
        if item.version.is_none() {
            item.version = release.get("version").and_then(Value::as_str).map(str::to_string);
        }
        if let Some(channel) = release.get("channel").and_then(Value::as_str) {
            item.meta.insert("Release channel".into(), channel.to_string());
        }
        if let Some(repo) = release.pointer("/source/repository").and_then(Value::as_str) {
            item.repo_url = Some(repo.trim_end_matches(".git").to_string());
        }
        if let Some(url) = release.get("updateManifestUrl").and_then(Value::as_str) {
            item.check = CheckInfo::ReleaseManifest {
                url: url.to_string(),
                version: release.get("version").and_then(Value::as_str).map(str::to_string),
            };
        }
    }
    item
}

/// When the folder was made, as an ISO date; None where the file system doesn't keep it.
fn created(dir: &Path) -> Option<String> {
    let at = std::fs::metadata(dir).ok()?.created().ok()?;
    let ms = at.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis();
    Some(crate::logs::utc(ms as u64))
}

fn user_skill(dir: &Path, lock: &HashMap<String, LockEntry>) -> Item {
    let folder = dir_name(dir);
    let Some(entry) = lock.get(&folder) else {
        let mut item = base_item(dir, format!("skill:{folder}"), Source::Local);
        item.scope = Some("global".into());
        // No installer records a date, so the folder's creation time tells Clean Up how new it is.
        item.installed_at = created(dir);
        return item;
    };

    let mut item = base_item(dir, format!("skill:{folder}"), Source::SkillsCli);
    item.scope = Some("global".into());
    // A real folder where the CLI's link should be: updates go to ~/.agents/skills and Claude Code keeps this copy.
    let managed = paths::agents_skills_dir().join(&folder);
    let is_link = crate::actions::is_link(dir);
    if crate::actions::verify_link(dir, &managed).is_err() {
        item.meta.remove("Links to");
    }
    if !is_link && dir != managed && managed.is_dir() && folders_differ(dir, &managed) {
        item.issues.push(health::issue(
            "link-replaced",
            format!(
                "This folder replaced the skills CLI's link, so updates go to {} while Claude Code keeps loading this copy.",
                managed.display()
            ),
        )
        .with("folder", managed.display()));
    }
    item.installed_at = entry.installed_at.clone();
    item.updated_at = entry.updated_at.clone();
    item.origin = entry.source.clone();
    let repo = (entry.source_type.as_deref() == Some("github"))
        .then(|| entry.source.clone())
        .flatten();
    if let Some(r) = &repo {
        item.by_anthropic = anthropic_repo(r);
        item.repo_url = Some(github_url(r));
    } else if let Some(url) = &entry.source_url {
        item.repo_url = Some(url.trim_end_matches(".git").to_string());
    }
    if let Some(p) = &entry.plugin_name {
        item.meta.insert("Collection".into(), p.clone());
    }
    if let Some(p) = &entry.skill_path {
        item.meta.insert("Skill path".into(), p.clone());
    }
    if let Some(h) = &entry.skill_folder_hash {
        item.meta.insert("Folder hash".into(), h.clone());
        if item.version.is_none() {
            item.version = Some(format!("#{}", &h[..h.len().min(7)]));
        }
    }
    item.check = CheckInfo::SkillsCli {
        name: folder,
        repo,
        skill_path: entry.skill_path.clone().unwrap_or_else(|| "SKILL.md".into()),
        folder_hash: entry.skill_folder_hash.clone(),
    };
    item
}

fn project_skill(dir: &Path, project: &Path) -> Item {
    let folder = dir_name(dir);
    let mut item = base_item(dir, format!("project:{}:{folder}", project.display()), Source::Project);
    item.scope = Some("project".into());
    item.origin = Some(dir_name(project));
    item.meta.insert("Project".into(), project.display().to_string());
    item
}

#[cfg(test)]
mod tests {
    use super::*;

    const LOCK: &str = r#"{"version":3,"skills":{"hyperframes":{"source":"heygen-com/hyperframes","sourceType":"github",
        "sourceUrl":"https://github.com/heygen-com/hyperframes.git","skillPath":"skills/hyperframes/SKILL.md",
        "skillFolderHash":"3b627ccfa4a6278ffc096b0dae50988ecb7fcea1","pluginName":"core-skills",
        "installedAt":"2026-08-11T04:49:38.038Z","updatedAt":"2026-10-12T01:03:39.096Z"}},"dismissed":{}}"#;

    #[test]
    fn project_skills_include_ancestors_once_and_stop_at_worktree() {
        let temp = tempfile::tempdir().unwrap();
        let repo = temp.path().join("repo");
        let child = repo.join("pkg");
        for dir in [temp.path(), &repo, &child] {
            let skill = dir.join(".claude/skills/test");
            std::fs::create_dir_all(&skill).unwrap();
            std::fs::write(skill.join("SKILL.md"), "Test").unwrap();
        }
        std::fs::write(repo.join(".git"), "").unwrap();
        let mut warnings = vec![];
        let items = project_skills(
            &[child.display().to_string(), repo.display().to_string()],
            &mut warnings,
        );
        assert_eq!(items.len(), 2);
        assert!(warnings.is_empty());
        assert!(items.iter().all(|i| Path::new(&i.meta["Project"]).starts_with(&repo)));
    }

    #[test]
    fn synced_downloads_stay_managed_even_with_release_metadata() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("publisher/report");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("SKILL.md"), "Instructions").unwrap();
        std::fs::write(
            dir.join("skill-release.json"),
            r#"{"updateManifestUrl":"https://example.org"}"#,
        )
        .unwrap();
        let items = synced_skills(tmp.path());
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].source, Source::Synced);
        assert!(matches!(items[0].check, CheckInfo::None));
    }

    #[test]
    fn classifies_tracked_and_local_skills() {
        let tmp = tempfile::tempdir().unwrap();
        let lock_path = tmp.path().join("lock.json");
        std::fs::write(&lock_path, LOCK).unwrap();
        let lock = read_lock(&lock_path);

        let skills = tmp.path().join("skills");
        for name in ["hyperframes", "mine"] {
            std::fs::create_dir_all(skills.join(name)).unwrap();
            std::fs::write(
                skills.join(name).join("SKILL.md"),
                format!("---\nname: {name}\ndescription: d\n---\n"),
            )
            .unwrap();
        }
        std::fs::create_dir_all(skills.join("not-a-skill")).unwrap();

        let dirs = skill_dirs(&skills);
        assert_eq!(dirs.len(), 2);
        let tracked = user_skill(&dirs[0], &lock);
        assert_eq!(tracked.source, Source::SkillsCli);
        assert_eq!(tracked.version.as_deref(), Some("#3b627cc"));
        assert_eq!(
            tracked.repo_url.as_deref(),
            Some("https://github.com/heygen-com/hyperframes")
        );
        assert!(
            matches!(tracked.check, CheckInfo::SkillsCli { ref repo, .. } if repo.as_deref() == Some("heygen-com/hyperframes"))
        );
        let local = user_skill(&dirs[1], &lock);
        assert_eq!(local.source, Source::Local);
        // Made just now, so Clean Up won't call it unused yet (some Linux file systems keep no creation time).
        let today = crate::logs::utc(crate::model::now_ms());
        assert!(local.installed_at.as_ref().is_none_or(|at| at[..10] == today[..10]));
        if cfg!(any(windows, target_os = "macos")) {
            assert!(local.installed_at.is_some());
        }
    }

    #[test]
    fn a_locked_skill_without_its_folder_is_not_listed() {
        let tmp = tempfile::tempdir().unwrap();
        let lock_path = tmp.path().join("lock.json");
        std::fs::write(&lock_path, LOCK).unwrap();
        // hyperframes stays in the lockfile after `skills remove -a claude-code`, but Claude Code no longer loads it.
        let skills = tmp.path().join("skills");
        std::fs::create_dir_all(&skills).unwrap();
        assert!(user_skills(&skills, &read_lock(&lock_path)).is_empty());
    }
}
