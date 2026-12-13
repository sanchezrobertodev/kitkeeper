//! Install / update / enable / disable / uninstall. Each action is a fixed argument list
//! for a known CLI; ids are validated before they reach a command line.

use std::path::PathBuf;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::model::{CheckInfo, Item, Kind, Source};
use crate::proc;

/// The `skills` CLI major version these flags were written against.
const SKILLS_CLI: &str = "skills@1.10.1";
const ACTION_TIMEOUT: Duration = Duration::from_secs(600);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Action {
    Update,
    Enable,
    Disable,
    Uninstall,
    /// Skills CLI: install again from where the skill lives now (moved upstream, or its link is gone).
    Reinstall,
    /// A plugin listed in a marketplace you've added (Discover), for your user.
    Install,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActionRequest {
    pub item_id: String,
    pub action: Action,
    /// sha256 of a marketplace-declared install command the user has reviewed and accepted.
    pub accept_command: Option<String>,
    /// Profiles must still match the state observed before review.
    pub expected_enabled: Option<bool>,
    /// Uninstall only: also delete the plugin's saved data. Kept unless the user ticked this.
    #[serde(default)]
    pub delete_data: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum JobState {
    Queued,
    Running,
    Log,
    Success,
    Failed,
    NeedsConfirmation,
    /// Stopped before it finished, or skipped because Stop was pressed while it waited.
    Cancelled,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Confirm {
    pub command: String,
    pub sha256: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JobEvent {
    pub job_id: u64,
    pub item_id: String,
    pub item_name: String,
    pub action: Action,
    pub state: JobState,
    pub line: Option<String>,
    pub message: Option<String>,
    pub confirm: Option<Confirm>,
}

/// The last finished job for an item, kept in `last-runs.json` so its output survives a restart.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LastRun {
    pub action: Action,
    pub state: JobState,
    pub message: Option<String>,
    /// The last `MAX_LOG_LINES` lines of output.
    pub lines: Vec<String>,
    pub finished_at: u64,
}

pub const MAX_LOG_LINES: usize = 200;

#[derive(Debug, PartialEq)]
pub enum Plan {
    Cli {
        program: &'static str,
        args: Vec<String>,
        cwd: Option<PathBuf>,
    },
    Trash(PathBuf),
    Codex {
        file: PathBuf,
        enabled: bool,
        undo: bool,
    },
    Standalone {
        destination: PathBuf,
        content: String,
    },
    Unlink {
        link: PathBuf,
        target: PathBuf,
    },
}

fn valid_plugin_id(s: &str) -> bool {
    s.contains('@') && s.chars().all(|c| c.is_ascii_alphanumeric() || "._-@".contains(c)) && !s.starts_with('-')
}

fn valid_repo(s: &str) -> bool {
    let mut parts = s.split('/');
    let ok = |p: Option<&str>| {
        p.is_some_and(|p| {
            !p.is_empty()
                && !p.starts_with(['-', '.'])
                && p.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c))
        })
    };
    ok(parts.next()) && ok(parts.next()) && parts.next().is_none()
}

fn valid_skill_name(s: &str) -> bool {
    !matches!(s, "" | "." | "..")
        && !s.starts_with('-')
        && s.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c))
}

/// The repo a skill update came from, when it can share one `skills update` run with the other
/// updates from there: the CLI fetches each repo once for all the names it's given.
pub fn shared_run<'a>(item: &'a Item, req: &ActionRequest) -> Option<&'a str> {
    match (&item.check, req.action) {
        (CheckInfo::SkillsCli { repo: Some(repo), .. }, Action::Update) => Some(repo),
        _ => None,
    }
}

/// One `skills update` for several skills (see `shared_run`).
pub fn plan_skill_updates<'a>(items: impl Iterator<Item = &'a Item>) -> Result<Plan, String> {
    let mut args = vec!["--yes".to_string(), SKILLS_CLI.into(), "update".into()];
    for item in items {
        let CheckInfo::SkillsCli { name, .. } = &item.check else {
            return Err("Missing skill install record".into());
        };
        if !valid_skill_name(name) {
            return Err(format!("Refusing unusual skill name `{name}`"));
        }
        args.push(name.clone());
    }
    args.extend(["-g".into(), "-y".into()]);
    Ok(Plan::Cli {
        program: "npx",
        args,
        cwd: None,
    })
}

pub fn plan(item: &Item, req: &ActionRequest) -> Result<Plan, String> {
    match (item.kind, item.source) {
        (Kind::Plugin, Source::Marketplace | Source::Synced) => plugin_plan(item, req),
        (Kind::Skill, Source::SkillsCli) => {
            let CheckInfo::SkillsCli { name, repo, .. } = &item.check else {
                return Err("Missing skill install record".into());
            };
            if !valid_skill_name(name) {
                return Err(format!("Refusing unusual skill name `{name}`"));
            }
            // Where it lives now if it moved, else where it was installed from.
            let from = item.upstream.as_ref().map(|u| &u.repo).or(repo.as_ref());
            let args: Vec<&str> = match req.action {
                Action::Update => vec!["--yes", SKILLS_CLI, "update", name, "-g", "-y"],
                // skills@1.10.1 remove -a claude-code can delete the shared folder and lock entry.
                Action::Uninstall => {
                    let link = crate::paths::user_skills_dir().join(name);
                    let target = crate::paths::agents_skills_dir().join(name);
                    if item.path.as_deref().map(std::path::Path::new) != Some(link.as_path()) {
                        return Err("Unrecognized Claude skill path".into());
                    }
                    verify_link(&link, &target)?;
                    return Ok(Plan::Unlink { link, target });
                }
                Action::Reinstall => {
                    let repo = from.ok_or("Only skills installed from GitHub can be reinstalled")?;
                    if !valid_repo(repo) {
                        return Err(format!("Refusing unusual repository `{repo}`"));
                    }
                    vec![
                        "--yes",
                        SKILLS_CLI,
                        "add",
                        repo,
                        "-s",
                        name,
                        "-g",
                        "-a",
                        "claude-code",
                        "-y",
                    ]
                }
                Action::Enable | Action::Disable => {
                    return Err("Skills can't be enabled or disabled individually".into());
                }
                Action::Install => return Err("Only plugins can be installed here".into()),
            };
            Ok(Plan::Cli {
                program: "npx",
                args: args.into_iter().map(String::from).collect(),
                cwd: None,
            })
        }
        (Kind::Skill, Source::Local | Source::Project) => match req.action {
            Action::Uninstall => {
                let path = PathBuf::from(item.path.as_deref().ok_or("Skill has no folder")?);
                if is_link(&path) {
                    return Err(
                        "This skill is a link to another folder; remove it with the tool that created it".into(),
                    );
                }
                if !path.join("SKILL.md").is_file() {
                    return Err("Folder no longer contains a SKILL.md".into());
                }
                Ok(Plan::Trash(path))
            }
            Action::Update | Action::Reinstall => {
                Err("No installer tracks this skill, so it can't be updated or reinstalled automatically".into())
            }
            Action::Enable | Action::Disable => Err("Skills can't be enabled or disabled individually".into()),
            Action::Install => Err("Only plugins can be installed here".into()),
        },
        _ => Err("Unsupported item".into()),
    }
}

fn plugin_plan(item: &Item, req: &ActionRequest) -> Result<Plan, String> {
    let CheckInfo::Plugin {
        plugin_id,
        marketplace,
        scope,
        project_path,
        ..
    } = &item.check
    else {
        return Err("Missing plugin install record".into());
    };
    if !valid_plugin_id(plugin_id) {
        return Err(format!("Refusing unusual plugin id `{plugin_id}`"));
    }
    let synced = item.source == Source::Synced;
    if synced && matches!(req.action, Action::Update | Action::Uninstall | Action::Install) {
        return Err("Managed by your claude.ai organization".into());
    }
    if marketplace == crate::scan::plugins::BUILT_IN && matches!(req.action, Action::Update | Action::Uninstall) {
        return Err("Ships with Claude Code; turn it off instead".into());
    }

    let verb = match req.action {
        Action::Reinstall => return Err("Plugins can't be reinstalled here; update or uninstall them instead".into()),
        Action::Update => "update",
        Action::Enable => "enable",
        Action::Disable => "disable",
        Action::Uninstall => "uninstall",
        Action::Install => "install",
    };
    let mut args = vec!["plugin".to_string(), verb.into(), plugin_id.clone(), "--json".into()];
    if matches!(scope.as_str(), "user" | "project" | "local") {
        args.extend(["-s".into(), scope.clone()]);
    }
    if matches!(req.action, Action::Update | Action::Install)
        && let Some(sha) = &req.accept_command
    {
        if sha.len() != 64 || !sha.chars().all(|c| c.is_ascii_hexdigit()) {
            return Err("Invalid command hash".into());
        }
        args.extend(["--accept-command".into(), sha.clone()]);
    }
    // The CLI deletes the data folder by default; an empty one can go, anything in it stays unless asked.
    if req.action == Action::Uninstall && item.data_bytes.is_some() && !req.delete_data {
        args.push("--keep-data".into());
    }
    let cwd = project_path
        .clone()
        .filter(|_| matches!(scope.as_str(), "project" | "local"));
    Ok(Plan::Cli {
        program: "claude",
        args,
        cwd,
    })
}

pub(crate) fn is_link(path: &std::path::Path) -> bool {
    let Ok(meta) = path.symlink_metadata() else {
        return false;
    };
    #[cfg(windows)]
    if std::os::windows::fs::MetadataExt::file_attributes(&meta) & 0x400 != 0 {
        return true;
    }
    meta.is_symlink()
}

pub(crate) fn verify_link(link: &std::path::Path, target: &std::path::Path) -> Result<(), String> {
    let bad = "Expected a Claude link to the shared skill. No files were removed.";
    if !is_link(link)
        || is_link(target)
        || !target.join("SKILL.md").is_file()
        || link.canonicalize().map_err(|_| bad)? != target.canonicalize().map_err(|_| bad)?
        || link.parent().and_then(|p| p.canonicalize().ok()) == target.parent().and_then(|p| p.canonicalize().ok())
    {
        return Err(bad.into());
    }
    Ok(())
}

fn unlink(link: &std::path::Path, target: &std::path::Path) -> Result<(), String> {
    verify_link(link, target)?;
    #[cfg(windows)]
    let result = std::fs::remove_dir(link);
    #[cfg(not(windows))]
    let result = std::fs::remove_file(link);
    result.map_err(|e| e.to_string())
}

pub enum Finished {
    Success(Option<String>),
    Failed(String),
    NeedsConfirmation(Confirm, Option<String>),
}

pub async fn execute(plan: Plan, mut on_line: impl FnMut(&str)) -> Finished {
    match plan {
        Plan::Codex { .. } | Plan::Standalone { .. } => {
            Finished::Failed("A reviewed local operation is required".into())
        }
        Plan::Unlink { link, target } => match unlink(&link, &target) {
            Ok(()) => Finished::Success(Some(
                "Unlinked from Claude Code. The shared folder and lock entry were kept.".into(),
            )),
            Err(e) => Finished::Failed(e),
        },
        Plan::Trash(path) => match trash::delete(&path) {
            Ok(()) => Finished::Success(Some(format!("Moved {} to the trash", path.display()))),
            Err(e) => Finished::Failed(format!("Could not move to trash: {e}")),
        },
        Plan::Cli { program, args, cwd } => {
            let out = match proc::run_streaming(program, &args, cwd.as_deref(), ACTION_TIMEOUT, |l| {
                if !l.trim().is_empty() {
                    on_line(l)
                }
            })
            .await
            {
                Ok(o) => o,
                Err(e) => return Finished::Failed(e),
            };
            interpret(out.code, &out.stdout, &out.stderr)
        }
    }
}

/// Reads the result of a CLI run, including `--json` result lines from `claude plugin`.
pub fn interpret(code: Option<i32>, stdout: &str, stderr: &str) -> Finished {
    let json: Option<Value> = stdout
        .lines()
        .rev()
        .find_map(|l| serde_json::from_str::<Value>(l.trim()).ok().filter(Value::is_object));
    let message = json
        .as_ref()
        .and_then(|j| {
            ["message", "error", "status"]
                .iter()
                .find_map(|k| j.get(*k).and_then(Value::as_str))
        })
        .map(str::to_string);

    if let Some(shown) = json.as_ref().and_then(|j| j.get("shownCommand"))
        && code != Some(0)
        && let Some(sha) = shown.get("sha256").and_then(Value::as_str)
    {
        let command = ["command", "text", "display"]
            .iter()
            .find_map(|k| shown.get(*k).and_then(Value::as_str).map(str::to_string))
            .unwrap_or_else(|| serde_json::to_string_pretty(shown).unwrap_or_default());
        return Finished::NeedsConfirmation(
            Confirm {
                command,
                sha256: sha.to_string(),
            },
            message,
        );
    }

    let last = |s: &str| {
        s.lines()
            .rev()
            .map(str::trim)
            .find(|l| !l.is_empty())
            .map(str::to_string)
    };
    if code == Some(0) {
        Finished::Success(message.or_else(|| last(stdout)))
    } else {
        Finished::Failed(
            message
                .or_else(|| last(stderr))
                .or_else(|| last(stdout))
                .unwrap_or_else(|| format!("Exited with code {}", code.map_or("?".into(), |c| c.to_string()))),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn plugin(scope: &str, source: Source) -> Item {
        let mut item = Item::new("plugin:x@m:user".into(), Kind::Plugin, source, "x".into());
        item.check = CheckInfo::Plugin {
            plugin_id: "x@m".into(),
            marketplace: "m".into(),
            name: "x".into(),
            installed_version: None,
            git_sha: None,
            install_path: None,
            scope: scope.into(),
            project_path: None,
        };
        item
    }

    fn req(action: Action) -> ActionRequest {
        ActionRequest {
            item_id: String::new(),
            action,
            accept_command: None,
            expected_enabled: None,
            delete_data: false,
        }
    }

    #[test]
    fn uninstall_keeps_saved_data_unless_asked() {
        let uninstall = |data: Option<u64>, delete_data: bool| {
            let mut item = plugin("user", Source::Marketplace);
            item.data_bytes = data;
            let r = ActionRequest {
                delete_data,
                ..req(Action::Uninstall)
            };
            let Plan::Cli { args, .. } = plan(&item, &r).unwrap() else {
                panic!()
            };
            args.contains(&"--keep-data".to_string())
        };
        assert!(uninstall(Some(0), false), "an empty file still counts as data");
        assert!(uninstall(Some(2048), false));
        assert!(!uninstall(Some(2048), true));
        assert!(!uninstall(None, false), "an empty folder isn't worth asking about");
    }

    #[test]
    fn plugin_update_args() {
        let Plan::Cli { program, args, .. } = plan(&plugin("user", Source::Marketplace), &req(Action::Update)).unwrap()
        else {
            panic!()
        };
        assert_eq!(program, "claude");
        assert_eq!(args, ["plugin", "update", "x@m", "--json", "-s", "user"]);
    }

    #[test]
    fn plugin_install_args() {
        let r = ActionRequest {
            accept_command: Some("a".repeat(64)),
            ..req(Action::Install)
        };
        let Plan::Cli { args, .. } = plan(&plugin("user", Source::Marketplace), &r).unwrap() else {
            panic!()
        };
        let accept = format!("--accept-command {}", "a".repeat(64));
        assert_eq!(args.join(" "), format!("plugin install x@m --json -s user {accept}"));
    }

    #[test]
    fn synced_plugins_cannot_be_updated() {
        assert!(plan(&plugin("synced", Source::Synced), &req(Action::Update)).is_err());
        assert!(plan(&plugin("synced", Source::Synced), &req(Action::Disable)).is_ok());
    }

    #[test]
    fn built_in_plugins_can_only_be_turned_on_and_off() {
        let mut item = plugin("user", Source::Marketplace);
        if let CheckInfo::Plugin {
            plugin_id, marketplace, ..
        } = &mut item.check
        {
            *plugin_id = "cc-plugin-privacy@builtin".into();
            *marketplace = "builtin".into();
        }
        assert!(plan(&item, &req(Action::Update)).is_err());
        assert!(plan(&item, &req(Action::Uninstall)).is_err());
        assert!(plan(&item, &req(Action::Disable)).is_ok());
    }

    #[test]
    fn rejects_bad_ids_and_hashes() {
        let mut item = plugin("user", Source::Marketplace);
        if let CheckInfo::Plugin { plugin_id, .. } = &mut item.check {
            *plugin_id = "x@m & calc".into();
        }
        assert!(plan(&item, &req(Action::Update)).is_err());
        let r = ActionRequest {
            accept_command: Some("nothex".into()),
            ..req(Action::Update)
        };
        assert!(plan(&plugin("user", Source::Marketplace), &r).is_err());
    }

    #[cfg(windows)]
    async fn make_junction(target: &std::path::Path, link: &std::path::Path) {
        let output = crate::proc::run(
            "node",
            &[
                "-e",
                "require('fs').symlinkSync(process.argv[1],process.argv[2],'junction')",
                target.to_str().unwrap(),
                link.to_str().unwrap(),
            ],
            None,
            std::time::Duration::from_secs(10),
        )
        .await
        .unwrap();
        assert!(output.success(), "{}", output.stderr);
    }

    #[tokio::test]
    async fn hidden_codex_reference_protects_local_claude_folder() {
        use crate::{agents, paths::AgentRoots, settings::Settings};
        let temp = tempfile::tempdir().unwrap();
        let home = temp.path();
        let roots = AgentRoots {
            home: home.into(),
            codex: home.join(".codex"),
            claude: home.join(".claude"),
            cli: [false; 3],
        };
        let target = roots.claude.join("skills/docs");
        let link = home.join(".agents/skills/alias");
        let other = roots.codex.join("skills/private");
        for dir in [&target, &other] {
            std::fs::create_dir_all(dir).unwrap();
            std::fs::write(dir.join("SKILL.md"), "local").unwrap();
        }
        std::fs::create_dir_all(link.parent().unwrap()).unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(&target, &link).unwrap();
        #[cfg(windows)]
        make_junction(&target, &link).await;

        let mut item = Item::new("skill:docs".into(), Kind::Skill, Source::Local, "docs".into());
        item.path = Some(target.display().to_string());
        let items = [item];
        let prefs = Settings::default();
        let visible = agents::scan(&roots, &prefs, &items);
        assert_eq!(visible.installations[0].bindings.len(), 1);
        let impact = agents::for_claude_change(&roots, &prefs, &items);
        assert_eq!(impact.installations.len(), 1);
        assert!(!impact.installations[0].claude_only());
        let bindings = &impact.installations[0].bindings;
        assert_eq!(bindings.len(), 2);
        assert_eq!(bindings[1].agent, agents::Agent::Codex);
        assert!(target.join("SKILL.md").is_file());
    }

    #[tokio::test]
    async fn skills_cli_uninstall_only_unlinks_claude() {
        let mut item = Item::new("skill:a".into(), Kind::Skill, Source::SkillsCli, "a".into());
        item.check = CheckInfo::SkillsCli {
            name: "a".into(),
            repo: None,
            skill_path: "SKILL.md".into(),
            folder_hash: None,
        };
        assert!(plan(&item, &req(Action::Uninstall)).is_err());
        let temp = tempfile::tempdir().unwrap();
        let link = temp.path().join("claude/a");
        let target = temp.path().join("agents/a");
        std::fs::create_dir_all(link.parent().unwrap()).unwrap();
        std::fs::create_dir_all(&target).unwrap();
        std::fs::write(target.join("SKILL.md"), "shared").unwrap();
        assert!(unlink(&target, &target).is_err());
        #[cfg(unix)]
        std::os::unix::fs::symlink(&target, &link).unwrap();
        #[cfg(windows)]
        make_junction(&target, &link).await;
        let other = temp.path().join("other");
        std::fs::create_dir(&other).unwrap();
        std::fs::write(other.join("SKILL.md"), "untouched").unwrap();
        verify_link(&link, &target).unwrap();
        let before = crate::operations::stamp(&link).unwrap();
        unlink(&link, &target).unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(&other, &link).unwrap();
        #[cfg(windows)]
        make_junction(&other, &link).await;
        assert_ne!(before, crate::operations::stamp(&link).unwrap());
        assert!(unlink(&link, &target).is_err());
        assert_eq!(std::fs::read_to_string(link.join("SKILL.md")).unwrap(), "untouched");
        let target = other;
        unlink(&link, &target).unwrap();
        assert!(link.symlink_metadata().is_err());
        assert!(target.join("SKILL.md").is_file());
    }

    #[test]
    fn skill_updates_from_one_repo_share_a_run() {
        let skill = |name: &str, repo: Option<&str>| {
            let mut item = Item::new(format!("skill:{name}"), Kind::Skill, Source::SkillsCli, name.into());
            item.check = CheckInfo::SkillsCli {
                name: name.into(),
                repo: repo.map(Into::into),
                skill_path: format!("skills/{name}/SKILL.md"),
                folder_hash: None,
            };
            item
        };
        let (a, b) = (skill("a", Some("o/r")), skill("b", Some("o/r")));
        assert_eq!(shared_run(&a, &req(Action::Update)), Some("o/r"));
        assert_eq!(shared_run(&a, &req(Action::Uninstall)), None);
        assert_eq!(shared_run(&skill("c", None), &req(Action::Update)), None);
        let Plan::Cli { args, .. } = plan_skill_updates([&a, &b].into_iter()).unwrap() else {
            panic!()
        };
        assert_eq!(args.join(" "), "--yes skills@1.10.1 update a b -g -y");
        assert!(plan_skill_updates([&skill("-x", Some("o/r"))].into_iter()).is_err());
    }

    #[test]
    fn reinstall_uses_where_the_skill_moved() {
        let mut item = Item::new("skill:a".into(), Kind::Skill, Source::SkillsCli, "a".into());
        item.check = CheckInfo::SkillsCli {
            name: "a".into(),
            repo: Some("old/repo".into()),
            skill_path: "skills/a/SKILL.md".into(),
            folder_hash: None,
        };
        let args = |item: &Item| match plan(item, &req(Action::Reinstall)) {
            Ok(Plan::Cli { args, .. }) => Ok(args.join(" ")),
            Ok(_) => panic!(),
            Err(e) => Err(e),
        };
        assert_eq!(
            args(&item).unwrap(),
            "--yes skills@1.10.1 add old/repo -s a -g -a claude-code -y"
        );
        item.upstream = Some(crate::model::Upstream {
            repo: "new-owner/repo".into(),
            folder: Some("skills/a".into()),
            commit: None,
        });
        assert!(args(&item).unwrap().contains(" add new-owner/repo "));
        item.upstream.as_mut().unwrap().repo = "-x/repo".into();
        assert!(args(&item).is_err());
        assert!(plan(&plugin("user", Source::Marketplace), &req(Action::Reinstall)).is_err());
    }

    #[test]
    fn local_skill_uninstall_trashes_only_real_skill_folders() {
        let dir = tempfile::tempdir().unwrap();
        let uninstall = |path: &std::path::Path| {
            let mut item = Item::new("skill:a".into(), Kind::Skill, Source::Local, "a".into());
            item.path = Some(path.display().to_string());
            plan(&item, &req(Action::Uninstall))
        };
        let real = dir.path().join("real");
        std::fs::create_dir(&real).unwrap();
        std::fs::write(real.join("SKILL.md"), "---\nname: a\n---\n").unwrap();
        assert_eq!(uninstall(&real), Ok(Plan::Trash(real.clone())));

        let empty = dir.path().join("empty");
        std::fs::create_dir(&empty).unwrap();
        assert!(uninstall(&empty).is_err(), "no SKILL.md");

        let link = dir.path().join("link");
        #[cfg(unix)]
        std::os::unix::fs::symlink(&real, &link).unwrap();
        // Without admin rights or Developer Mode, Windows can't make one.
        #[cfg(windows)]
        if std::os::windows::fs::symlink_dir(&real, &link).is_err() {
            return;
        }
        assert!(uninstall(&link).is_err(), "a linked folder stays where it is");
    }

    #[test]
    fn interprets_results() {
        assert!(
            matches!(interpret(Some(0), "{\"message\":\"Updated\"}\n", ""), Finished::Success(Some(m)) if m == "Updated")
        );
        assert!(matches!(interpret(Some(1), "", "boom\n"), Finished::Failed(m) if m == "boom"));
        let needs = interpret(
            Some(1),
            "{\"shownCommand\":{\"sha256\":\"ab\",\"command\":\"curl x\"}}",
            "",
        );
        assert!(matches!(needs, Finished::NeedsConfirmation(c, _) if c.command == "curl x"));
    }
}
