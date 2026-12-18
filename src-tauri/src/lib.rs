mod actions;
mod agents;
mod catalog;
mod codex_edit;
mod compare;
mod cost;
mod health;
mod logs;
mod mcp;
mod model;
mod operations;
mod paths;
mod proc;
mod scan;
mod selfupdate;
mod settings;
mod standalone;
mod tray;
mod updates;
mod usage;

use std::collections::HashMap;
use std::io::Read;
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
#[cfg(target_os = "macos")]
use tauri::RunEvent;
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use tauri_plugin_autostart::ManagerExt as _;
use tauri_plugin_opener::OpenerExt;

use actions::{ActionRequest, Finished, JobEvent, JobState, LastRun};
use logs::Area;
use model::{CheckResult, Item, Kind, ScanResult, Status, Verdict, now_ms};
use settings::Settings;

struct AppState {
    operations: operations::Book,
    items: Mutex<Vec<Item>>,
    settings: Mutex<Settings>,
    settings_file: PathBuf,
    /// Serializes actions: the CLIs share lock files.
    action_lock: tokio::sync::Mutex<()>,
    /// Held for a whole update check, so a second request (from a reloaded window) waits for it.
    check_lock: tokio::sync::Mutex<()>,
    /// One usage index run at a time: they share the cache file.
    usage_lock: tokio::sync::Mutex<()>,
    next_job: AtomicU64,
    last_runs: Mutex<HashMap<String, LastRun>>,
    last_runs_file: PathBuf,
    /// Bumped by Stop: jobs queued under an older value are cancelled.
    cancel: tokio::sync::watch::Sender<u64>,
    /// When the last update check finished (ms), also in an earlier run; 0 before the first.
    last_check: AtomicU64,
    /// That check's verdicts, which rescans keep (scan::keep_verdicts).
    verdicts: Mutex<Vec<Verdict>>,
    verdicts_file: PathBuf,
    /// The last check's warnings, for a window that waited for that check.
    last_warnings: Mutex<Vec<String>>,
    /// Updates already announced, so each gets one notification.
    announced_file: PathBuf,
    /// The tray and notification texts the UI last sent, in its language.
    tray_text: Mutex<HashMap<String, String>>,
}

impl AppState {
    fn item(&self, id: &str) -> Result<Item, String> {
        self.items
            .lock()
            .unwrap()
            .iter()
            .find(|i| i.id == id)
            .cloned()
            .ok_or_else(|| format!("Unknown item `{id}`. Rescan and try again."))
    }

    fn remember_runs(&self, finished: impl IntoIterator<Item = (String, LastRun)>) {
        let mut runs = self.last_runs.lock().unwrap();
        runs.extend(finished);
        if let Ok(json) = serde_json::to_vec(&*runs) {
            let _ = settings::write_atomic(&self.last_runs_file, &json);
        }
    }
}

#[tauri::command]
async fn scan(state: State<'_, AppState>) -> Result<ScanResult, String> {
    let settings = state.settings.lock().unwrap().clone();
    let mut result = scan::scan_all(&settings).await;
    // Every refresh scans again: log only warnings that weren't there last time.
    {
        static LAST: Mutex<Vec<String>> = Mutex::new(Vec::new());
        let mut last = LAST.lock().unwrap();
        for w in result.warnings.iter().filter(|w| !last.contains(w)) {
            logs::warn(Area::Scan, w);
        }
        last.clone_from(&result.warnings);
    }
    scan::keep_verdicts(&state.verdicts.lock().unwrap(), &mut result.items);
    result.checked_at = Some(state.last_check.load(Ordering::Relaxed)).filter(|&t| t > 0);
    *state.items.lock().unwrap() = result.items.clone();
    Ok(result)
}

/// The last check, saved so the next launch shows its verdicts at once.
#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavedCheck {
    #[serde(default)]
    format: u8,
    checked_at: u64,
    verdicts: Vec<Verdict>,
}

fn load_history(check: &std::path::Path, runs: &std::path::Path) -> (SavedCheck, HashMap<String, LastRun>) {
    // Unversioned 0.14 checks use the same Claude IDs. Rebuild unknown derived formats.
    let saved = scan::read_json(check)
        .and_then(|v| serde_json::from_value::<SavedCheck>(v).ok())
        .filter(|s| s.format <= 1)
        .unwrap_or_default();
    let last = scan::read_json(runs)
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default();
    (saved, last)
}

#[test]
fn preserve_legacy_installer_identity() {
    let config: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    assert_eq!(config["identifier"], "dev.sanchezroberto.skillshelf");
    let windows = &config["bundle"]["windows"];
    assert_eq!(windows["wix"]["upgradeCode"], "303d0147-1c3b-583e-9da6-5ae00b9e3282");
    assert_eq!(windows["nsis"]["installerHooks"], "./windows/hooks.nsh");
}

#[test]
fn upgrade_014_preserves_settings_runs_and_matching_pending_updates() {
    let dir = tempfile::tempdir().unwrap();
    let config = dir.path().join("settings.json");
    let runs = dir.path().join("last-runs.json");
    let check = dir.path().join("last-check.json");
    std::fs::write(&config,r#"{"projects":["test-project"],"autoCheck":false,"checkInterval":"weekly","closeToTray":false,"notifications":false}"#).unwrap();
    std::fs::write(
        &runs,
        r#"{"skill:docs":{"action":"update","state":"success","lines":["test"],"finishedAt":20}}"#,
    )
    .unwrap();
    std::fs::write(&check,r#"{"checkedAt":21,"verdicts":[{"id":"skill:docs","version":"1.0","status":"updateAvailable","latest":"2.0"}]}"#).unwrap();
    let settings = Settings::load(&config);
    assert!(!settings.auto_check && !settings.notifications && !settings.close_to_tray && !settings.codex_writes);
    assert_eq!(settings.projects, ["test-project"]);
    assert_eq!(settings.check_interval, settings::CheckInterval::Weekly);
    let (old, last) = load_history(&check, &runs);
    assert_eq!(last["skill:docs"].state, JobState::Success);
    let mut item = Item::new(
        "skill:docs".into(),
        Kind::Skill,
        model::Source::SkillsCli,
        "docs".into(),
    );
    item.version = Some("1.0".into());
    let mut ambiguous = [item.clone(), item.clone()];
    scan::keep_verdicts(&old.verdicts, &mut ambiguous);
    assert!(ambiguous.iter().all(|i| i.status == Status::Unchecked));
    let duplicate = [old.verdicts[0].clone(), old.verdicts[0].clone()];
    scan::keep_verdicts(&duplicate, std::slice::from_mut(&mut item));
    assert_eq!(item.status, Status::Unchecked);
    let mut changed = item.clone();
    changed.version = Some("1.1".into());
    scan::keep_verdicts(&old.verdicts, std::slice::from_mut(&mut item));
    assert_eq!(item.status, Status::UpdateAvailable);
    scan::keep_verdicts(&old.verdicts, std::slice::from_mut(&mut changed));
    assert_eq!(changed.status, Status::Unchecked);
    std::fs::write(&check, r#"{"format":99,"checkedAt":21,"verdicts":[]}"#).unwrap();
    let (reset, last) = load_history(&check, &runs);
    assert_eq!(reset.checked_at, 0);
    assert_eq!(last.len(), 1);
}

/// check_updates' error while updates or installs hold the action lock.
const ACTIONS_RUNNING: &str = "actions-running";

#[tauri::command]
async fn check_updates(app: AppHandle, state: State<'_, AppState>) -> Result<CheckResult, String> {
    // A check already running (started before the window reloaded): wait for it and return what it found.
    let Ok(_check) = state.check_lock.try_lock() else {
        let _ = state.check_lock.lock().await;
        return Ok(CheckResult {
            items: state.items.lock().unwrap().clone(),
            warnings: state.last_warnings.lock().unwrap().clone(),
            checked_at: state.last_check.load(Ordering::Relaxed),
        });
    };
    // Refreshing the marketplaces pulls the clones `claude plugin update` installs from, so it holds the
    // action lock; check_all lets go once they're refreshed, and jobs run during the rest. No waiting
    // behind the queue: this check would use the items scanned before it, and the UI checks anyway
    // once the queue is done. The UI shows its own text for this code.
    let guard = state.action_lock.try_lock().map_err(|_| ACTIONS_RUNNING.to_string())?;
    let items = state.items.lock().unwrap().clone();
    let started = Instant::now();
    let result = updates::check_all(items, guard).await;
    let updates = result
        .items
        .iter()
        .filter(|i| i.status == Status::UpdateAvailable)
        .count();
    logs::info(
        Area::Check,
        format!(
            "Checked {} items in {:.1} s: {updates} with updates",
            result.items.len(),
            started.elapsed().as_secs_f64()
        ),
    );
    for w in &result.warnings {
        logs::warn(Area::Check, w);
    }
    *state.items.lock().unwrap() = result.items.clone();
    *state.last_warnings.lock().unwrap() = result.warnings.clone();
    state.last_check.store(result.checked_at, Ordering::Relaxed);
    let verdicts: Vec<Verdict> = result.items.iter().map(Verdict::of).collect();
    // Failed checks aren't saved: the next launch sees those items as unchecked and checks again.
    let saved = SavedCheck {
        format: 1,
        checked_at: result.checked_at,
        verdicts: verdicts.iter().filter(|v| v.status != Status::Error).cloned().collect(),
    };
    // Best effort: without the file the next launch shows no verdicts until it checks.
    if let Ok(json) = serde_json::to_vec(&saved) {
        let _ = settings::write_atomic(&state.verdicts_file, &json);
    }
    *state.verdicts.lock().unwrap() = verdicts;
    let text = state.tray_text.lock().unwrap().clone();
    let notify = state.settings.lock().unwrap().notifications;
    tray::announce(&app, &result.items, &state.announced_file, &text, notify);
    Ok(result)
}

/// When Kitkeeper runs from its git clone: how far behind origin's default branch it is. `None`
/// for installed copies, which use the release updater.
#[tauri::command]
async fn clone_status() -> Result<Option<selfupdate::CloneStatus>, String> {
    match selfupdate::clone_dir() {
        Some(dir) => selfupdate::status(&dir).await.map(Some),
        None => Ok(None),
    }
}

/// Pulls, rebuilds and starts the new build, then quits. Output arrives as `clone-update-log` events.
#[tauri::command]
async fn clone_update(app: AppHandle) -> Result<(), String> {
    let dir = selfupdate::clone_dir().ok_or("Kitkeeper isn't running from a git clone")?;
    logs::info(Area::AppUpdate, format!("Updating from the clone in {}", dir.display()));
    // Commands go to the log as they run; the output only when a step fails (a build prints hundreds of lines).
    let mut tail = Vec::new();
    let result = selfupdate::update(&dir, |l| {
        let _ = app.emit("clone-update-log", l);
        if l.starts_with("$ ") {
            logs::info(Area::AppUpdate, l);
            tail.clear();
        } else {
            tail.push(l.to_string());
            tail.drain(..tail.len().saturating_sub(TAIL));
        }
    })
    .await;
    let built = result.inspect_err(|e| {
        for l in &tail {
            logs::info(Area::AppUpdate, l);
        }
        logs::error(Area::AppUpdate, e);
    })?;
    if let Err(e) = std::process::Command::new(&built).spawn() {
        let e = format!("The update was built, but the new version didn't start: {e}");
        logs::error(Area::AppUpdate, &e);
        return Err(e);
    }
    logs::info(Area::AppUpdate, "Built the update; starting it");
    app.exit(0);
    Ok(())
}

/// Output lines logged before a failure.
const TAIL: usize = 20;

/// The last 7 days of the log, newest first.
#[tauri::command]
async fn recent_logs() -> Vec<logs::Entry> {
    tauri::async_runtime::spawn_blocking(logs::recent)
        .await
        .unwrap_or_default()
}

#[tauri::command]
fn open_log_dir(app: AppHandle) -> Result<(), String> {
    let dir = logs::dir().ok_or("The log isn't open")?;
    app.opener()
        .open_path(dir.display().to_string(), None::<&str>)
        .map_err(|e| e.to_string())
}

/// For what only the UI sees, such as the release updater.
#[tauri::command]
fn write_log(level: logs::Level, area: Area, message: String) {
    logs::write(level, area, &message);
}

/// Cancels the running job and skips every job queued so far.
#[tauri::command]
fn stop_actions(state: State<'_, AppState>) {
    state.cancel.send_modify(|g| *g += 1);
}

/// The UI's summary for the tray menu and the window title.
#[tauri::command]
fn update_tray(app: AppHandle, state: State<'_, AppState>, summary: tray::TrayState) -> Result<(), String> {
    state.tray_text.lock().unwrap().clone_from(&summary.text);
    tray::update(&app, &summary).map_err(|e| e.to_string())
}

/// Starts Kitkeeper hidden in the tray at login, or stops doing so.
#[tauri::command]
fn set_autostart(app: AppHandle, on: bool) -> Result<(), String> {
    let launcher = app.autolaunch();
    if on { launcher.enable() } else { launcher.disable() }.map_err(|e| e.to_string())
}

#[tauri::command]
async fn preview_actions(app: AppHandle, requests: Vec<ActionRequest>) -> Result<operations::Preview, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let live = operations::Live::read(&state);
        let changes = requests
            .into_iter()
            .map(|req| live.resolve(&state, &req).map(|(_, _, row)| (req, row)))
            .collect::<Result<Vec<_>, _>>()?;
        state.operations.issue(changes)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn undo_target(state: State<'_, AppState>) -> Option<String> {
    codex_edit::undo_target(
        &state.operations.data,
        &paths::AgentRoots::local().codex.join("config.toml"),
    )
}

#[tauri::command]
fn operation_history(state: State<'_, AppState>) -> Vec<operations::Entry> {
    state.operations.history()
}

#[tauri::command]
async fn standalone_skills(state: State<'_, AppState>, url: String) -> Result<Vec<standalone::Candidate>, String> {
    let found = standalone::list(&url).await?;
    *state.operations.candidates.lock().unwrap() = found.iter().map(|c| (c.id.clone(), c.clone())).collect();
    Ok(found)
}

/// Queues the jobs; they report through `job` events. Skill updates from one repo share one run
/// (`actions::shared_run`), and each still has its own job.
#[tauri::command]
async fn run_actions(app: AppHandle, state: State<'_, AppState>, plan_id: u64) -> Result<HashMap<String, u64>, String> {
    let mut submitted = HashMap::new();
    let mut batches: Vec<Vec<(ActionRequest, Item, operations::Row)>> = Vec::new();
    for (req, row) in state.operations.take(plan_id)? {
        let item = state
            .item(&req.item_id)
            .unwrap_or_else(|_| Item::new(req.item_id.clone(), Kind::Skill, model::Source::Local, row.name.clone()));
        let repo = actions::shared_run(&item, &req).map(str::to_string);
        let joins = batches.iter_mut().find(|b| {
            repo.is_some()
                && row.scope == b[0].2.scope
                && row.clients == b[0].2.clients
                && actions::shared_run(&b[0].1, &b[0].0) == repo.as_deref()
        });
        match joins {
            Some(batch) => batch.push((req, item, row)),
            None => batches.push(vec![(req, item, row)]),
        }
    }
    for batch in batches {
        let rows = batch.iter().map(|(_, _, r)| r.clone()).collect();
        let jobs = batch
            .into_iter()
            .map(|(req, item, _)| {
                let event = JobEvent {
                    job_id: state.next_job.fetch_add(1, Ordering::Relaxed),
                    item_id: item.id.clone(),
                    item_name: item.name.clone(),
                    action: req.action,
                    state: JobState::Queued,
                    line: None,
                    message: None,
                    confirm: None,
                };
                submitted.insert(event.item_id.clone(), event.job_id);
                let _ = app.emit("job", &event);
                (event, req, item)
            })
            .collect();
        let generation = *state.cancel.borrow();
        tauri::async_runtime::spawn(run_jobs(app.clone(), jobs, rows, generation));
    }
    Ok(submitted)
}

/// Runs one job, or skill updates that share a run: every line and the result go to each of them.
async fn run_jobs(
    app: AppHandle,
    jobs: Vec<(JobEvent, ActionRequest, Item)>,
    rows: Vec<operations::Row>,
    generation: u64,
) {
    let state = app.state::<AppState>();
    let _guard = state.action_lock.lock().await;
    let mut stop = state.cancel.subscribe();
    let plan = (|| {
        let live = operations::Live::read(&state);
        let mut plans = jobs
            .iter()
            .zip(&rows)
            .map(|((_, req, _), row)| live.verify(&state, req, row))
            .collect::<Result<Vec<_>, _>>()?;
        let plan = if plans.len() == 1 {
            plans.pop().unwrap()
        } else {
            actions::plan_skill_updates(jobs.iter().map(|(.., item)| item))?
        };
        state.operations.record(&rows, JobState::Running)?;
        if *stop.borrow() == generation {
            for row in &rows {
                row.archive()?;
            }
            if rows.iter().any(|r| r.archive.is_some()) {
                let fresh = operations::Live::read(&state);
                for ((_, req, _), row) in jobs.iter().zip(&rows) {
                    fresh.verify(&state, req, row)?;
                }
            }
        }
        Ok::<_, String>(plan)
    })();
    let area = Area::from(jobs[0].0.action);
    let name = jobs
        .iter()
        .map(|(e, ..)| e.item_name.as_str())
        .collect::<Vec<_>>()
        .join(", ");
    let emit = |state: JobState, line: Option<String>, message: Option<String>, confirm: Option<actions::Confirm>| {
        for (event, ..) in &jobs {
            let _ = app.emit(
                "job",
                JobEvent {
                    state,
                    line: line.clone(),
                    message: message.clone(),
                    confirm: confirm.clone(),
                    ..event.clone()
                },
            );
        }
    };
    let mut lines = Vec::new();
    let launched = plan.is_ok() && *stop.borrow() == generation;
    let finished = match plan {
        _ if *stop.borrow() != generation => None,
        Ok(plan) => {
            logs::info(
                area,
                match &plan {
                    actions::Plan::Cli { program, args, .. } => {
                        format!("{name}: $ {program} {}", args.join(" "))
                    }
                    actions::Plan::Codex { .. } | actions::Plan::Standalone { .. } => {
                        format!("{name}: applying reviewed local change")
                    }
                    actions::Plan::Unlink { .. } => format!("{name}: unlink from Claude Code"),
                    actions::Plan::Trash(path) => format!("{name}: moving {} to the trash", path.display()),
                },
            );
            emit(JobState::Running, None, None, None);
            let local = match &plan {
                actions::Plan::Codex { file, enabled, undo } => Some(codex_edit::apply(
                    &state.operations.data,
                    &paths::AgentRoots::local().codex.join("config.toml"),
                    file,
                    *enabled,
                    *undo,
                    &rows[0].config,
                )),
                actions::Plan::Standalone { destination, content } => Some(standalone::install(destination, content)),
                _ => None,
            };
            if let Some(result) = local {
                Some(match result {
                    Ok(()) => Finished::Success(None),
                    Err(e) => Finished::Failed(e),
                })
            } else {
                let run = actions::execute(plan, |l| {
                    lines.push(l.to_string());
                    emit(JobState::Log, Some(l.to_string()), None, None)
                });
                tokio::select! {
                    f = run => Some(f),
                    _ = stop.wait_for(|g| *g != generation) => None,
                }
            }
        }
        Err(e) => Some(Finished::Failed(e)),
    };
    let (job_state, message, confirm) = match finished {
        Some(Finished::Success(m)) => (JobState::Success, m, None),
        Some(Finished::Failed(m)) => (JobState::Failed, Some(m), None),
        Some(Finished::NeedsConfirmation(c, m)) => (JobState::NeedsConfirmation, m, Some(c)),
        None => (JobState::Cancelled, Some("Stopped".to_string()), None),
    };
    let said = message.as_deref().unwrap_or("done");
    match job_state {
        JobState::Failed => {
            for l in &lines[lines.len().saturating_sub(TAIL)..] {
                logs::info(area, format!("{name}: {l}"));
            }
            logs::error(area, format!("{name}: {said}"));
        }
        JobState::Success => logs::info(area, format!("{name}: {said}")),
        _ => logs::warn(area, format!("{name}: {said}")),
    }
    lines.drain(..lines.len().saturating_sub(actions::MAX_LOG_LINES));
    let finished_at = now_ms();
    let mut finished_runs = vec![];
    let mut events = vec![];
    for ((event, ..), row) in jobs.iter().zip(&rows) {
        let (outcome, note) = if launched {
            row.outcome(&paths::skill_lock_file(), job_state)
        } else {
            (job_state, None)
        };
        let detail = note.or_else(|| message.clone());
        finished_runs.push((
            event.item_id.clone(),
            LastRun {
                action: event.action,
                state: outcome,
                message: detail.clone(),
                lines: lines.clone(),
                finished_at,
            },
        ));
        if let Err(e) = state.operations.record(std::slice::from_ref(row), outcome) {
            logs::warn(area, format!("Cannot save job outcome: {e}"));
        }
        events.push(JobEvent {
            state: outcome,
            line: None,
            message: detail,
            confirm: confirm.clone(),
            ..event.clone()
        });
    }
    state.remember_runs(finished_runs);
    state.operations.release(&rows);
    for event in events {
        let _ = app.emit("job", event);
    }
}

#[tauri::command]
fn open_item_folder(app: AppHandle, state: State<'_, AppState>, item_id: String) -> Result<(), String> {
    let item = state.item(&item_id)?;
    let path = item.path.ok_or("This item has no folder")?;
    app.opener().open_path(path, None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_item_repo(app: AppHandle, state: State<'_, AppState>, item_id: String) -> Result<(), String> {
    let item = state.item(&item_id)?;
    let url = item.repo_url.ok_or("This item has no source repository")?;
    if !url.starts_with("https://") {
        return Err("Only https links can be opened".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

/// Opens one of Kitkeeper's own pages on GitHub. The UI names the page; the URLs are fixed here.
#[tauri::command]
fn open_project_page(app: AppHandle, page: String) -> Result<(), String> {
    const REPO: &str = "https://github.com/sanchezrobertodev/kitkeeper";
    let path = match page.as_str() {
        "repo" => "",
        "issues" => "/issues/new/choose",
        "changelog" => "/blob/master/CHANGELOG.md",
        "license" => "/blob/master/LICENSE",
        "translate" => "/blob/master/CONTRIBUTING.md#translations",
        _ => return Err(format!("Unknown page `{page}`")),
    };
    app.opener()
        .open_url(format!("{REPO}{path}"), None::<&str>)
        .map_err(|e| e.to_string())
}

/// What changed between the installed and the latest version. Fetched when the user opens an item.
#[tauri::command]
async fn item_changelog(state: State<'_, AppState>, item_id: String) -> Result<updates::changelog::Changelog, String> {
    let item = state.item(&item_id)?;
    updates::changelog::for_item(&item).await
}

#[tauri::command]
fn open_changelog_link(app: AppHandle, state: State<'_, AppState>, item_id: String, url: String) -> Result<(), String> {
    // The commit that deleted a skill upstream comes from the update check, not a changelog.
    let removed_in = state
        .item(&item_id)
        .ok()
        .and_then(|i| i.upstream?.commit?.url)
        .is_some_and(|u| u == url);
    if !url.starts_with("https://") || !(removed_in || updates::changelog::is_known_link(&item_id, &url)) {
        return Err("Only links from this item's changelog can be opened".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Readme {
    file: String,
    /// The folder it's in, for relative images and videos.
    dir: String,
    /// Markdown, without the front matter block.
    text: String,
    truncated: bool,
}

/// SKILL.md for skills, README.md for plugins, from the item's own folder. At most 200 KB.
/// Lets the webview load files from that folder (the asset protocol), so the README's own images show.
#[tauri::command]
fn item_readme(app: AppHandle, state: State<'_, AppState>, item_id: String) -> Result<Option<Readme>, String> {
    let readme = read_readme(&state, &item_id)?;
    if let Some(r) = &readme {
        app.asset_protocol_scope()
            .allow_directory(&r.dir, true)
            .map_err(|e| e.to_string())?;
    }
    Ok(readme)
}

/// Opens a link from the item's README in the browser: https only, and only one the README contains.
#[tauri::command]
fn open_readme_link(app: AppHandle, state: State<'_, AppState>, item_id: String, url: String) -> Result<(), String> {
    let known = read_readme(&state, &item_id)?.is_some_and(|r| readme_has_link(&r.text, &url));
    if !url.starts_with("https://") || !known {
        return Err("Only links from this item's README can be opened".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

/// Whether the Markdown contains the link the webview rendered. Both sides are compared unescaped:
/// the webview sees `&` where the README wrote `&amp;`, and `%C3%BC` where it wrote `ü`.
fn readme_has_link(text: &str, url: &str) -> bool {
    // shortcut: only the & entities are decoded; other entities in a link URL would still be refused.
    let plain = |s: &str| {
        let s = s.replace("&amp;", "&").replace("&#38;", "&").replace("&#x26;", "&");
        percent_encoding::percent_decode_str(&s)
            .decode_utf8_lossy()
            .into_owned()
    };
    plain(text).contains(&plain(url))
}

#[cfg(test)]
#[test]
fn readme_links_match_unescaped() {
    let text = r#"<a href="https://example.com/search?a=1&amp;b=2">Search</a> and [docs](https://example.com/über)"#;
    assert!(readme_has_link(text, "https://example.com/search?a=1&b=2"));
    assert!(readme_has_link(text, "https://example.com/%C3%BCber"));
    assert!(!readme_has_link(text, "https://evil.example/"));
}

fn read_readme(state: &AppState, item_id: &str) -> Result<Option<Readme>, String> {
    const MAX: usize = 200 * 1024;
    let item = state.item(item_id)?;
    let Some(dir) = item.path.map(PathBuf::from) else {
        return Ok(None);
    };
    let names: &[&str] = match item.kind {
        Kind::Skill => &["SKILL.md"],
        Kind::Plugin => &["README.md", "readme.md", "Readme.md"],
    };
    let Some(path) = names.iter().map(|n| dir.join(n)).find(|p| p.is_file()) else {
        return Ok(None);
    };
    let mut bytes = Vec::new();
    std::fs::File::open(&path)
        .and_then(|f| f.take(MAX as u64 + 1).read_to_end(&mut bytes))
        .map_err(|e| format!("Could not read {}: {e}", path.display()))?;
    let truncated = bytes.len() > MAX;
    bytes.truncate(MAX);
    let text = String::from_utf8_lossy(&bytes);
    Ok(Some(Readme {
        file: path.file_name().unwrap_or_default().to_string_lossy().into_owned(),
        dir: dir.to_string_lossy().into_owned(),
        text: scan::without_front_matter(&text).to_string(),
        truncated,
    }))
}

/// The last finished job's output per item, kept across restarts.
#[tauri::command]
fn last_runs(state: State<'_, AppState>) -> HashMap<String, LastRun> {
    state.last_runs.lock().unwrap().clone()
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UsageProgress {
    read: u64,
    total: u64,
}

#[tauri::command]
async fn compare_skill(state: State<'_, AppState>, item_id: String, plugin_id: String) -> Result<Option<bool>, String> {
    let skill = state.item(&item_id)?;
    let plugin = state.item(&plugin_id)?;
    if skill.kind != Kind::Skill || plugin.kind != Kind::Plugin || plugin.enabled == Some(false) {
        return Ok(None);
    }
    tauri::async_runtime::spawn_blocking(move || {
        let copy = scan::plugins::skill_folder(&PathBuf::from(plugin.path?), &skill.name)?;
        compare::identical(&PathBuf::from(skill.path?), &copy)
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn clear_usage(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let _guard = state.usage_lock.lock().await;
    let cache = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("usage-index.json");
    match std::fs::remove_file(cache) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

/// Counts uses from the local transcripts (only what was appended since the last run).
/// Emits `usage-progress` while it reads.
#[tauri::command]
async fn usage(app: AppHandle, state: State<'_, AppState>) -> Result<usage::UsageReport, String> {
    let _guard = state.usage_lock.lock().await;
    if state.settings.lock().unwrap().pause_usage {
        return Err("Usage indexing paused".into());
    }
    let items = state.items.lock().unwrap().clone();
    let cache = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("usage-index.json");
    let started = Instant::now();
    let report = tauri::async_runtime::spawn_blocking(move || {
        usage::report(&items, &cache, |read, total| {
            let _ = app.emit("usage-progress", UsageProgress { read, total });
        })
    })
    .await
    .map_err(|e| e.to_string())
    .flatten();
    match &report {
        // Most runs read only what was appended since the last; a slow one is worth a line.
        Ok(r) if started.elapsed() >= Duration::from_secs(5) => logs::info(
            Area::Usage,
            format!(
                "Read {} session files in {:.1} s",
                r.files,
                started.elapsed().as_secs_f64()
            ),
        ),
        Ok(_) => {}
        Err(e) => logs::error(Area::Usage, e),
    }
    report
}

/// The plugins your marketplaces list, from their catalogs on disk.
#[tauri::command]
async fn catalog() -> Result<Vec<catalog::Entry>, String> {
    tauri::async_runtime::spawn_blocking(catalog::list)
        .await
        .map_err(|e| e.to_string())
}

/// What a listed plugin whose files are on GitHub ships, read from GitHub for its review.
#[tauri::command]
async fn catalog_contents(id: String) -> Result<catalog::Contents, String> {
    catalog::look_up(&id).await
}

/// Opens a listed plugin's homepage or repository.
#[tauri::command]
fn open_catalog_page(app: AppHandle, id: String) -> Result<(), String> {
    app.opener()
        .open_url(catalog::page_for(&id)?, None::<&str>)
        .map_err(|e| e.to_string())
}

/// Connects to every MCP server through `claude mcp list` (as slow as the slowest server).
#[tauri::command]
async fn mcp_status() -> Result<mcp::McpReport, String> {
    mcp::status().await
}

#[tauri::command]
async fn codex_mcp_status(state: State<'_, AppState>) -> Result<Vec<mcp::McpServer>, ()> {
    if state
        .settings
        .lock()
        .unwrap()
        .excluded_agents
        .contains(&agents::Agent::Codex)
    {
        return Err(());
    }
    mcp::check_codex().await.ok_or(())
}

/// Only called after the user approves discovery for a specific account.
#[tauri::command]
async fn list_connectors(state: State<'_, AppState>, agent: agents::Agent) -> Result<Vec<mcp::McpServer>, ()> {
    if state.settings.lock().unwrap().excluded_agents.contains(&agent) {
        return Err(());
    }
    mcp::connectors(agent).await.ok_or(())
}

/// Read configuration without starting servers or client processes.
#[tauri::command]
async fn mcp_configured(state: State<'_, AppState>) -> Result<Vec<mcp::McpServer>, String> {
    let settings = state.settings.lock().unwrap().clone();
    tauri::async_runtime::spawn_blocking(move || mcp::configured(&settings))
        .await
        .map_err(|e| e.to_string())
}

/// Checks one MCP server through `claude mcp get` (about a second); one you added, in its folder.
#[tauri::command]
async fn mcp_check(
    name: String,
    scope: Option<mcp::McpScope>,
    folder: Option<String>,
) -> Result<mcp::McpCheck, String> {
    mcp::check(&name, scope, folder.as_deref()).await
}

/// Removes a server you added, with `claude mcp remove` in its folder.
#[tauri::command]
async fn mcp_remove(name: String, scope: mcp::McpScope, folder: Option<String>) -> Result<(), String> {
    let r = mcp::remove(&name, scope, folder.as_deref()).await;
    let place = folder.as_deref().map_or(String::new(), |f| format!(" in {f}"));
    match &r {
        Ok(()) => logs::info(
            logs::Area::Mcp,
            format!("Removed MCP server {name} ({} scope{place})", scope.flag()),
        ),
        Err(e) => logs::error(logs::Area::Mcp, format!("Couldn't remove MCP server {name}: {e}")),
    }
    r
}

/// The renderer never chooses a write path. Require a new JSON file from the native picker.
#[tauri::command]
async fn export_setup(app: AppHandle, contents: String) -> Result<bool, String> {
    use std::io::Write;
    use tauri_plugin_dialog::DialogExt;
    if contents.len() > 2_000_000
        || !serde_json::from_str::<serde_json::Value>(&contents)
            .is_ok_and(|v| v["format"] == "kitkeeper" && v["version"] == 1)
    {
        return Err("Invalid setup".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let Some(file) = app
            .dialog()
            .file()
            .add_filter("JSON", &["json"])
            .set_file_name("kitkeeper.json")
            .blocking_save_file()
        else {
            return Ok(false);
        };
        let path = file.into_path().map_err(|_| "Choose a local file")?;
        if path.extension().is_none_or(|s| !s.eq_ignore_ascii_case("json")) {
            return Err("Choose a new .json file".into());
        }
        let mut f = std::fs::File::create_new(path).map_err(|e| e.to_string())?;
        f.write_all(contents.as_bytes())
            .and_then(|_| f.sync_all())
            .map_err(|e| e.to_string())?;
        Ok(true)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn get_settings(state: State<'_, AppState>) -> Settings {
    state.settings.lock().unwrap().clone()
}

#[tauri::command]
fn save_settings(state: State<'_, AppState>, settings: Settings) -> Result<(), String> {
    settings.save(&state.settings_file)?;
    *state.settings.lock().unwrap() = settings;
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Environment {
    claude_dir: String,
    claude: Option<String>,
    npx: Option<String>,
    git: Option<String>,
    gh: Option<String>,
    os: &'static str,
    version: &'static str,
    tray: bool,
    autostart: bool,
}

// Off the main thread: finding four programs on PATH can take a moment, and it would freeze the window.
#[tauri::command(async)]
fn environment(app: AppHandle) -> Environment {
    let find = |p: &str| proc::resolve(p).map(|p| p.display().to_string());
    Environment {
        claude_dir: paths::claude_dir().display().to_string(),
        claude: find("claude"),
        npx: find("npx"),
        git: find("git"),
        gh: find("gh"),
        os: std::env::consts::OS,
        version: env!("CARGO_PKG_VERSION"),
        tray: tray::has_tray(&app),
        autostart: autostart_on(&app),
    }
}

/// Whether the login item is on, as the Settings toggle shows it.
fn autostart_on(app: &AppHandle) -> bool {
    #[cfg(windows)]
    if login_item::only_stale() {
        return false;
    }
    app.autolaunch().is_enabled().unwrap_or(false)
}

/// Skillshelf, turned on with an admin token, kept its login item in HKLM. Without one, Kitkeeper's installer can't
/// repoint it: it writes a working item in HKCU instead and leaves the HKLM one on the deleted Skillshelf exe, which
/// `disable` can't remove either. auto-launch counts any item as on, so the toggle stayed on after turning it off.
#[cfg(windows)]
mod login_item {
    use std::path::Path;
    use windows_registry::{CURRENT_USER, Key, LOCAL_MACHINE};

    /// True when the only login item is in HKLM and the exe it starts is gone, so nothing starts at login.
    pub fn only_stale() -> bool {
        let read = |root: &Key| {
            root.open(r"Software\Microsoft\Windows\CurrentVersion\Run")
                .and_then(|k| k.get_string(super::LOGIN_ITEM))
                .ok()
        };
        stale(
            read(CURRENT_USER).as_deref(),
            read(LOCAL_MACHINE).as_deref(),
            Path::exists,
        )
    }

    fn stale(hkcu: Option<&str>, hklm: Option<&str>, exists: impl Fn(&Path) -> bool) -> bool {
        hkcu.is_none() && hklm.is_some_and(|v| !exists(Path::new(target(v))))
    }

    /// The exe a Run value starts. auto-launch writes `<exe> --hidden`, unquoted.
    fn target(value: &str) -> &str {
        let v = value.trim();
        v.strip_suffix(super::HIDDEN).unwrap_or(v).trim_end().trim_matches('"')
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn reads_the_exe_from_a_run_value() {
            assert_eq!(
                target(r"C:\My Apps\Skillshelf\skillshelf.exe --hidden"),
                r"C:\My Apps\Skillshelf\skillshelf.exe"
            );
            assert_eq!(target(r#""C:\x\skillshelf.exe" --hidden"#), r"C:\x\skillshelf.exe");
            assert_eq!(target(r"C:\x\skillshelf.exe"), r"C:\x\skillshelf.exe");
        }

        #[test]
        fn only_an_hklm_item_on_a_missing_exe_is_stale() {
            let gone = |_: &Path| false;
            let there = |_: &Path| true;
            let old = Some(r"C:\Program Files\Skillshelf\skillshelf.exe --hidden");
            assert!(stale(None, old, gone));
            assert!(!stale(None, old, there));
            assert!(!stale(
                Some(r"C:\Users\x\AppData\Local\Kitkeeper\skillshelf.exe --hidden"),
                old,
                gone
            ));
            assert!(!stale(None, None, gone));
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // GUI apps on macOS/Linux don't inherit the login shell's PATH (where claude/npx live).
    #[cfg(not(windows))]
    let _ = fix_path_env::fix();

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_notification::init())
        // Kitkeeper was Skillshelf before 0.6.0. The login item keeps the old name (the default is the product name),
        // so the one users already have still shows in the toggle and keeps an "off" set in the system's settings.
        // The builder's macOS default is a LaunchAgent, as before.
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .app_name(LOGIN_ITEM)
                .args([HIDDEN])
                .build(),
        )
        // With a tray icon, closing the window hides it so scheduled checks keep running, unless
        // the user chose to quit instead. Quit from the tray.
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event
                && tray::has_tray(window.app_handle())
                && window.state::<AppState>().settings.lock().unwrap().close_to_tray
            {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .setup(|app| {
            let settings_file = app.path().app_config_dir()?.join("settings.json");
            let data_dir = app.path().app_data_dir()?;
            let _ = std::fs::create_dir_all(&data_dir);
            let last_runs_file = data_dir.join("last-runs.json");
            let announced_file = data_dir.join("announced.json");
            let verdicts_file = data_dir.join("last-check.json");
            let (saved, last_runs) = load_history(&verdicts_file, &last_runs_file);
            app.manage(AppState {
                operations: operations::Book::new(&data_dir),
                items: Mutex::new(Vec::new()),
                settings: Mutex::new(Settings::load(&settings_file)),
                settings_file,
                action_lock: tokio::sync::Mutex::new(()),
                check_lock: tokio::sync::Mutex::new(()),
                usage_lock: tokio::sync::Mutex::new(()),
                next_job: AtomicU64::new(1),
                last_runs: Mutex::new(last_runs),
                last_runs_file,
                cancel: tokio::sync::watch::channel(0).0,
                last_check: AtomicU64::new(saved.checked_at),
                verdicts: Mutex::new(saved.verdicts),
                verdicts_file,
                last_warnings: Mutex::new(Vec::new()),
                announced_file,
                tray_text: Mutex::new(HashMap::new()),
            });
            logs::init(app.handle().clone(), app.path().app_log_dir()?);
            let from_clone = selfupdate::clone_dir().is_some();
            logs::info(
                Area::App,
                format!(
                    "Version {} started on {}{}",
                    env!("CARGO_PKG_VERSION"),
                    match std::env::consts::OS {
                        "windows" => "Windows",
                        "macos" => "macOS",
                        "linux" => "Linux",
                        os => os,
                    },
                    if from_clone { ", from its git clone" } else { "" }
                ),
            );
            if from_clone {
                selfupdate::remove_old_binary();
            }
            if let Err(e) = tray::create(app.handle()) {
                eprintln!("No tray icon ({e}); closing the window will quit.");
            }
            // Started at login: stay in the tray. Without one there'd be no way to open the window.
            if !(std::env::args().any(|a| a == HIDDEN) && tray::has_tray(app.handle())) {
                tray::show_main(app.handle());
            }
            scheduled_checks(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            scan,
            check_updates,
            preview_actions,
            standalone_skills,
            operation_history,
            undo_target,
            run_actions,
            open_item_folder,
            open_item_repo,
            open_project_page,
            item_changelog,
            open_changelog_link,
            mcp_status,
            mcp_configured,
            codex_mcp_status,
            list_connectors,
            mcp_check,
            mcp_remove,
            catalog,
            catalog_contents,
            open_catalog_page,
            usage,
            clear_usage,
            compare_skill,
            item_readme,
            open_readme_link,
            last_runs,
            stop_actions,
            clone_status,
            clone_update,
            recent_logs,
            open_log_dir,
            write_log,
            update_tray,
            set_autostart,
            export_setup,
            get_settings,
            save_settings,
            environment
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|_app, _event| {
            // macOS: clicking the Dock icon brings the hidden window back.
            #[cfg(target_os = "macos")]
            if let RunEvent::Reopen { .. } = _event {
                tray::show_main(_app);
            }
        });
}

/// Passed by the login item, which starts Kitkeeper in the tray.
const HIDDEN: &str = "--hidden";

/// The login item's name, from before the rename (see the autostart plugin in `run`).
const LOGIN_ITEM: &str = "Skillshelf";

/// Asks the UI to rescan and check once the chosen interval has passed since the last check.
/// Hourly ticks, compared with the wall clock, so a sleeping laptop catches up when it wakes. The
/// first is an hour after launch: the UI decides at launch itself.
fn scheduled_checks(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let hour = Duration::from_secs(60 * 60);
        let mut tick = tokio::time::interval_at(tokio::time::Instant::now() + hour, hour);
        loop {
            tick.tick().await;
            let state = app.state::<AppState>();
            let last = state.last_check.load(Ordering::Relaxed);
            let (auto, every) = {
                let s = state.settings.lock().unwrap();
                (s.auto_check, s.check_interval.ms())
            };
            if auto && now_ms().saturating_sub(last) >= every {
                let _ = app.emit("scheduled-check", ());
            }
        }
    });
}

#[cfg(test)]
mod smoke {
    /// Scans and checks this machine's real install. Run with `cargo test real_machine -- --ignored --nocapture`.
    #[tokio::test]
    #[ignore]
    async fn real_machine() {
        let scanned = crate::scan::scan_all(&crate::settings::Settings::default()).await;
        println!("warnings: {:?}", scanned.warnings);
        let checked = crate::updates::check_all(scanned.items, ()).await;
        println!("check warnings: {:?}", checked.warnings);
        for i in &checked.items {
            println!(
                "{:?} {:?} {:<40} {:<16} -> {:<16} {:?} {}",
                i.kind,
                i.source,
                i.name,
                i.version.clone().unwrap_or_default(),
                i.latest.clone().unwrap_or_default(),
                i.status,
                i.status_detail.clone().unwrap_or_default()
            );
        }
        println!("total {}", checked.items.len());
        // Snapshot for the browser-only dev mock (src/dev/), with the home folder replaced by `~`.
        if let Ok(out) = std::env::var("SKILLSHELF_DUMP") {
            let home = crate::paths::home().display().to_string();
            let json = serde_json::to_string_pretty(&checked).unwrap();
            let json = json.replace(&home.replace('\\', "\\\\"), "~").replace(&home, "~");
            std::fs::write(out, json).unwrap();
        }
    }
}
