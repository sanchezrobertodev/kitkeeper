//! Kitkeeper's own log: what it checked, updated and installed, and what failed. One JSON line per
//! entry in a file per day (UTC) in the app's log folder, kept for 7 days. The home folder is
//! written as `~`, so the files can go into a bug report as they are.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use crate::actions::Action;
use crate::model::now_ms;

const DAYS: u64 = 7;
const DAY_MS: u64 = 86_400_000;
const PREFIX: &str = "kitkeeper-";
// shortcut: the panel shows at most this many entries; past it, the files in the folder have the rest.
const SHOWN: usize = 2000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Level {
    Info,
    Warn,
    Error,
}

/// What an entry is about. Jobs use their action.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Area {
    App,
    AppUpdate,
    Scan,
    Check,
    Usage,
    Update,
    Enable,
    Disable,
    Uninstall,
    Reinstall,
    Install,
    Mcp,
}

impl From<Action> for Area {
    fn from(a: Action) -> Self {
        match a {
            Action::Update => Area::Update,
            Action::Enable => Area::Enable,
            Action::Disable => Area::Disable,
            Action::Uninstall => Area::Uninstall,
            Action::Reinstall => Area::Reinstall,
            Action::Install => Area::Install,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Entry {
    /// UTC, `YYYY-MM-DDTHH:MM:SS.mmmZ`.
    pub time: String,
    pub level: Level,
    pub area: Area,
    pub message: String,
}

struct Log {
    app: AppHandle,
    dir: PathBuf,
    home: String,
    /// The file being written. One writer at a time, so lines never interleave.
    day: Mutex<String>,
}

static LOG: OnceLock<Log> = OnceLock::new();

/// Opens the log in `dir`. Entries also go to the UI as `log` events.
pub fn init(app: AppHandle, dir: PathBuf) {
    let _ = std::fs::create_dir_all(&dir);
    let home = crate::paths::home().display().to_string();
    let _ = LOG.set(Log {
        app,
        dir,
        home,
        day: Mutex::new(String::new()),
    });
}

pub fn dir() -> Option<&'static Path> {
    LOG.get().map(|l| l.dir.as_path())
}

pub fn info(area: Area, message: impl AsRef<str>) {
    write(Level::Info, area, message.as_ref());
}

pub fn warn(area: Area, message: impl AsRef<str>) {
    write(Level::Warn, area, message.as_ref());
}

pub fn error(area: Area, message: impl AsRef<str>) {
    write(Level::Error, area, message.as_ref());
}

pub fn write(level: Level, area: Area, message: &str) {
    let Some(log) = LOG.get() else { return };
    let now = now_ms();
    let entry = Entry {
        time: utc(now),
        level,
        area,
        message: clean(message, &log.home),
    };
    if let Ok(line) = serde_json::to_string(&entry) {
        append(&log.dir, &mut log.day.lock().unwrap(), now, &line);
    }
    let _ = log.app.emit("log", &entry);
}

/// Adds `line` to the file for `now`. The first line of a run and of each new day first removes
/// files older than 7 days, so a Kitkeeper left running in the tray still keeps only a week.
fn append(dir: &Path, day: &mut String, now: u64, line: &str) {
    let name = file_name(&utc(now));
    if *day != name {
        prune(dir, now);
        *day = name;
    }
    if let Ok(mut f) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(dir.join(&*day))
    {
        let _ = f.write_all(format!("{line}\n").as_bytes());
    }
}

/// The last 7 days, newest first.
pub fn recent() -> Vec<Entry> {
    LOG.get().map_or_else(Vec::new, |l| read(&l.dir, now_ms()))
}

fn read(dir: &Path, now: u64) -> Vec<Entry> {
    let oldest = file_name(&utc(now.saturating_sub((DAYS - 1) * DAY_MS)));
    let mut files: Vec<PathBuf> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            name.starts_with(PREFIX) && name >= oldest
        })
        .map(|e| e.path())
        .collect();
    files.sort();
    files
        .iter()
        .rev()
        .flat_map(|f| {
            let text = std::fs::read_to_string(f).unwrap_or_default();
            let mut day: Vec<Entry> = text.lines().filter_map(|l| serde_json::from_str(l).ok()).collect();
            day.reverse();
            day
        })
        .take(SHOWN)
        .collect()
}

fn prune(dir: &Path, now: u64) {
    let oldest = file_name(&utc(now.saturating_sub((DAYS - 1) * DAY_MS)));
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        if name.starts_with(PREFIX) && name < oldest {
            let _ = std::fs::remove_file(e.path());
        }
    }
}

/// `kitkeeper-YYYY-MM-DD.log` for a `utc` time.
fn file_name(time: &str) -> String {
    format!("{PREFIX}{}.log", &time[..10])
}

/// One line, with the home folder as `~` (both slash styles: git prints `C:/Users/...`).
fn clean(message: &str, home: &str) -> String {
    let one_line = message.trim().replace("\r\n", " ").replace(['\r', '\n'], " ");
    if home.len() < 2 {
        return one_line;
    }
    one_line.replace(home, "~").replace(&home.replace('\\', "/"), "~")
}

/// Milliseconds since 1970 as `YYYY-MM-DDTHH:MM:SS.mmmZ` (Howard Hinnant's days-to-civil).
pub(crate) fn utc(ms: u64) -> String {
    let (days, rem) = ((ms / DAY_MS) as i64, ms % DAY_MS);
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}.{:03}Z",
        rem / 3_600_000,
        rem / 60_000 % 60,
        rem / 1000 % 60,
        rem % 1000
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_utc_times() {
        assert_eq!(utc(0), "1970-01-01T00:00:00.000Z");
        assert_eq!(utc(951_782_400_000), "2000-02-29T00:00:00.000Z");
        assert_eq!(utc(1_733_389_398_777), "2024-12-05T09:03:18.777Z");
        assert_eq!(file_name("2024-12-05T09:03:18.777Z"), "kitkeeper-2024-12-05.log");
    }

    #[test]
    fn writes_home_as_tilde_on_one_line() {
        let home = r"C:\Users\pat";
        assert_eq!(
            clean("failed in C:\\Users\\pat\\.claude\nand C:/Users/pat/x\r\n", home),
            "failed in ~\\.claude and ~/x"
        );
    }

    #[test]
    fn reads_the_last_7_days_newest_first_and_prunes_older_files() {
        let tmp = tempfile::tempdir().unwrap();
        let line = |time: &str, message: &str| {
            serde_json::to_string(&Entry {
                time: time.into(),
                level: Level::Info,
                area: Area::App,
                message: message.into(),
            })
            .unwrap()
        };
        let now = 1_733_389_398_777; // 2024-12-05
        let today = format!(
            "{}\n{}\nnot json\n",
            line("2024-12-05T08:00:00.000Z", "a"),
            line("2024-12-05T09:00:00.000Z", "b")
        );
        std::fs::write(tmp.path().join("kitkeeper-2024-12-05.log"), today).unwrap();
        std::fs::write(
            tmp.path().join("kitkeeper-2024-11-29.log"),
            line("2024-11-29T10:00:00.000Z", "c") + "\n",
        )
        .unwrap();
        std::fs::write(
            tmp.path().join("kitkeeper-2024-11-28.log"),
            line("2024-11-28T10:00:00.000Z", "old") + "\n",
        )
        .unwrap();
        std::fs::write(tmp.path().join("other.txt"), "x").unwrap();

        let got: Vec<String> = read(tmp.path(), now).into_iter().map(|e| e.message).collect();
        assert_eq!(got, ["b", "a", "c"]);
        prune(tmp.path(), now);
        assert!(!tmp.path().join("kitkeeper-2024-11-28.log").exists());
        assert!(tmp.path().join("kitkeeper-2024-11-29.log").exists());
        assert!(tmp.path().join("other.txt").exists());
    }

    #[test]
    fn a_run_past_a_week_still_prunes_on_the_new_day() {
        let tmp = tempfile::tempdir().unwrap();
        let mut day = String::new();
        let now = 1_733_389_398_777; // 2024-12-05
        append(tmp.path(), &mut day, now, "a");
        append(tmp.path(), &mut day, now + 1000, "b");
        let first = tmp.path().join("kitkeeper-2024-12-05.log");
        assert_eq!(std::fs::read_to_string(&first).unwrap(), "a\nb\n");

        append(tmp.path(), &mut day, now + DAYS * DAY_MS, "c"); // 2024-12-12, same run
        assert!(!first.exists());
        let last = tmp.path().join("kitkeeper-2024-12-12.log");
        assert_eq!(std::fs::read_to_string(last).unwrap(), "c\n");
    }
}
