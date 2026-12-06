//! MCP server health from `claude mcp list`, which has no JSON output, so its lines are parsed.
//! URLs are cut down to their host and commands to their program name here, before anything
//! reaches the UI, so tokens in paths, queries or arguments never leave this module.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::Duration;

use futures::StreamExt;
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::model::now_ms;
use crate::scan::read_json;
use crate::{paths, proc};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum McpState {
    Connected,
    NeedsAuth,
    Failed,
    NotConfigured,
    Pending,
    Unknown,
    /// Read from the config, not checked yet.
    Checking,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServer {
    /// The plugin that ships it (`plugin:<plugin>:<server>`).
    pub plugin: Option<String>,
    /// A connector from claude.ai (`claude.ai <name>`).
    pub claude_ai: bool,
    pub name: String,
    /// The URL's host, or the command's program name.
    pub target: Option<String>,
    /// HTTP | SSE; `None` for local commands.
    pub transport: Option<String>,
    pub state: McpState,
    pub reason: Option<String>,
    /// Where a server you added is configured; `None` for plugins' servers and connectors.
    pub scope: Option<McpScope>,
    /// The folder a local or project server belongs to, with the home folder written as `~`.
    pub folder: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum McpScope {
    User,
    Local,
    Project,
}

impl McpScope {
    /// The value of `claude mcp remove -s`.
    pub fn flag(self) -> &'static str {
        match self {
            McpScope::User => "user",
            McpScope::Local => "local",
            McpScope::Project => "project",
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpReport {
    pub servers: Vec<McpServer>,
    pub checked_at: u64,
}

/// The CLI connects to every server, so this takes as long as the slowest one. `claude mcp list`
/// runs in the home folder; servers that belong to other folders are checked in their folder.
pub async fn status() -> Result<McpReport, String> {
    let own = own();
    let home = paths::home();
    let elsewhere: Vec<Own> = own.iter().filter(|o| !o.in_home).cloned().collect();
    let (out, checked) = futures::join!(
        proc::run("claude", &["mcp", "list"], Some(&home), Duration::from_secs(180)),
        // Each starts a `claude`, so four at a time.
        futures::stream::iter(elsewhere)
            .map(|o| async move {
                let r = check_in(&o.server.name, &o.dir).await;
                (o, r)
            })
            .buffered(4)
            .collect::<Vec<_>>()
    );
    let out = out?;
    let mut servers = parse(&out.stdout);
    if servers.is_empty() && !out.success() {
        return Err(format!("`claude mcp list` failed: {}", out.stderr.trim()));
    }
    for s in servers.iter_mut().filter(|s| s.plugin.is_none() && !s.claude_ai) {
        if let Some(o) = own.iter().find(|o| o.in_home && o.server.name == s.name) {
            s.scope = o.server.scope;
            s.folder = o.server.folder.clone();
        }
    }
    servers.extend(checked.into_iter().map(|(o, r)| {
        let c = r.unwrap_or_else(|e| McpCheck {
            state: McpState::Unknown,
            reason: Some(e),
        });
        McpServer {
            state: c.state,
            reason: c.reason,
            ..o.server
        }
    }));
    // A server removed while the check ran (from the screen or a terminal) is gone, though the check saw it.
    let now = self::own();
    servers.retain(|s| {
        s.scope.is_none()
            || now
                .iter()
                .any(|o| o.server.name == s.name && o.server.scope == s.scope && o.server.folder == s.folder)
    });
    Ok(McpReport {
        servers,
        checked_at: now_ms(),
    })
}

/// `<name>: <target> [(TRANSPORT)] - <icon> <status>[ — <reason>]`, one server per line.
pub fn parse(out: &str) -> Vec<McpServer> {
    static LINE: OnceLock<Regex> = OnceLock::new();
    let line = LINE.get_or_init(|| {
        Regex::new(r"^(?P<name>.+?): (?P<target>.*?)(?: \((?P<transport>[A-Za-z]+)\))? - \S+ (?P<status>.+)$").unwrap()
    });
    out.lines()
        .filter_map(|l| line.captures(l.trim_end()))
        .map(|c| {
            let full = &c["name"];
            let (plugin, claude_ai, name) = match full.strip_prefix("plugin:").and_then(|r| r.split_once(':')) {
                Some((p, s)) => (Some(p.to_string()), false, s.to_string()),
                None => match full.strip_prefix("claude.ai ") {
                    Some(s) => (None, true, s.to_string()),
                    None => (None, false, full.to_string()),
                },
            };
            let McpCheck { state, reason } = status_of(&c["status"]);
            McpServer {
                plugin,
                claude_ai,
                name,
                target: target(c["target"].trim()),
                transport: c.name("transport").map(|t| t.as_str().to_uppercase()),
                reason,
                state,
                scope: None,
                folder: None,
            }
        })
        .collect()
}

/// The servers added with `claude mcp add` or a `.mcp.json`, unchecked. Read from the config in
/// milliseconds, so the screen can list them before the check. Plugins' servers come from the scan;
/// connectors show once checked.
pub fn configured() -> Vec<McpServer> {
    own().into_iter().map(|o| o.server).collect()
}

/// A server from your config, and the folder `claude` has to run in to see it.
#[derive(Debug, Clone)]
struct Own {
    server: McpServer,
    dir: PathBuf,
    /// `claude mcp list` sees it from the home folder.
    in_home: bool,
}

/// Claude Code keeps a folder's entry after the folder is deleted; nothing can start or remove its servers.
fn own() -> Vec<Own> {
    read_json(&paths::claude_json()).map_or_else(Vec::new, |c| {
        from_config(&c, &paths::home(), |dir| read_json(&dir.join(".mcp.json")))
            .into_iter()
            .filter(|o| o.dir.is_dir())
            .collect()
    })
}

/// User scope, and each folder's local servers and `.mcp.json`. Claude Code keys a folder by the
/// path it was started in, letter case included, so `claude` has to run in that exact spelling.
fn from_config(config: &Value, home: &Path, mcp_json: impl Fn(&Path) -> Option<Value>) -> Vec<Own> {
    let slashes = |p: &str| p.replace('\\', "/").trim_end_matches('/').to_string();
    let home_key = slashes(&home.to_string_lossy());
    // Case-sensitive like the keys, so `c:/Users/me` and `C:/Users/me` stay two rows with two names.
    let shown = |key: &str| {
        if key == home_key {
            "~".to_string()
        } else if key.starts_with(&format!("{home_key}/")) {
            format!("~{}", &key[home_key.len()..])
        } else {
            key.to_string()
        }
    };
    let servers = |v: Option<&Value>| -> Vec<(String, Value)> {
        v.and_then(|v| v.get("mcpServers"))
            .and_then(Value::as_object)
            .map(|m| m.iter().map(|(n, c)| (n.clone(), c.clone())).collect())
            .unwrap_or_default()
    };
    let mut out: Vec<Own> = Vec::new();
    let mut push = |name: String, c: &Value, scope: McpScope, key: &str| {
        let in_home = key == home_key;
        // In the home folder local, project and user scope share names; the first wins, as in `claude mcp list`.
        if in_home && out.iter().any(|o| o.in_home && o.server.name == name) {
            return;
        }
        // A folder can have several keys (`C:/x`, `C:\x`, `c:/x`). Local scope goes by the key, so only the
        // slashes are the same place; a `.mcp.json` is one file whatever the case on Windows.
        let place = |k: &str| {
            if scope == McpScope::Project && cfg!(windows) {
                k.to_lowercase()
            } else {
                k.to_string()
            }
        };
        if out.iter().any(|o| {
            o.server.name == name
                && o.server.scope == Some(scope)
                && place(&slashes(&o.dir.to_string_lossy())) == place(key)
        }) {
            return;
        }
        let text = |k: &str| c.get(k).and_then(Value::as_str);
        out.push(Own {
            server: McpServer {
                plugin: None,
                claude_ai: false,
                name,
                target: text("url").or(text("command")).and_then(target),
                transport: text("type").filter(|t| *t != "stdio").map(str::to_uppercase),
                state: McpState::Checking,
                reason: None,
                scope: Some(scope),
                folder: (scope != McpScope::User).then(|| shown(key)),
            },
            dir: PathBuf::from(if cfg!(windows) {
                key.replace('/', "\\")
            } else {
                key.to_string()
            }),
            in_home,
        });
    };
    // A `.mcp.json` server runs once approved, and Claude Code keeps that per spelling of the folder.
    // Of several spellings the home folder's goes first (`claude mcp list` checks it), then one that approved it.
    let mut shared = Vec::new();
    for (key, p) in config.get("projects").and_then(Value::as_object).into_iter().flatten() {
        let key = slashes(key);
        for (name, c) in servers(Some(p)) {
            push(name, &c, McpScope::Local, &key);
        }
        let all = p.get("enableAllProjectMcpServers").and_then(Value::as_bool) == Some(true);
        let enabled = p.get("enabledMcpjsonServers").and_then(Value::as_array);
        for (name, c) in servers(mcp_json(&PathBuf::from(&key)).as_ref()) {
            let approved = all || enabled.is_some_and(|a| a.iter().any(|v| v.as_str() == Some(name.as_str())));
            shared.push((key != home_key, !approved, name, c, key.clone()));
        }
    }
    shared.sort_by_key(|s| (s.0, s.1));
    for (_, _, name, c, key) in shared {
        push(name, &c, McpScope::Project, &key);
    }
    for (name, c) in servers(Some(config)) {
        push(name, &c, McpScope::User, &home_key);
    }
    out
}

fn find_own(name: &str, scope: McpScope, folder: Option<&str>) -> Result<Own, String> {
    own()
        .into_iter()
        .find(|o| o.server.name == name && o.server.scope == Some(scope) && o.server.folder.as_deref() == folder)
        .ok_or_else(|| format!("{name} is no longer in your Claude Code config."))
}

/// Removes a server you added with `claude mcp remove`, in the folder it belongs to. It's looked up
/// in the config again, so the UI can't send the command anywhere else.
pub async fn remove(name: &str, scope: McpScope, folder: Option<&str>) -> Result<(), String> {
    if !server_name(name) {
        return Err(format!("Not an MCP server name: {name}"));
    }
    let o = find_own(name, scope, folder)?;
    let out = proc::run(
        "claude",
        &["mcp", "remove", name, "-s", scope.flag()],
        Some(&o.dir),
        Duration::from_secs(60),
    )
    .await?;
    if out.success() {
        return Ok(());
    }
    let text = if out.stderr.trim().is_empty() {
        &out.stdout
    } else {
        &out.stderr
    };
    Err(hosts_only(
        text.lines()
            .find(|l| !l.trim().is_empty())
            .unwrap_or("`claude mcp remove` failed")
            .trim(),
    ))
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpCheck {
    pub state: McpState,
    pub reason: Option<String>,
}

/// Checks one server through `claude mcp get <name>`, about a second. `name` is the full name
/// `claude mcp list` shows (`plugin:<plugin>:<server>` for a plugin's); a server you added is
/// checked in its folder.
pub async fn check(name: &str, scope: Option<McpScope>, folder: Option<&str>) -> Result<McpCheck, String> {
    let dir = match scope {
        Some(scope) => find_own(name, scope, folder)?.dir,
        None => paths::home(),
    };
    check_in(name, &dir).await
}

async fn check_in(name: &str, dir: &Path) -> Result<McpCheck, String> {
    if !server_name(name) {
        return Err(format!("Not an MCP server name: {name}"));
    }
    let out = proc::run("claude", &["mcp", "get", name], Some(dir), Duration::from_secs(90)).await?;
    parse_get(&out.stdout).ok_or_else(|| {
        let text = if out.stdout.trim().is_empty() {
            &out.stderr
        } else {
            &out.stdout
        };
        hosts_only(
            text.lines()
                .find(|l| !l.trim().is_empty())
                .unwrap_or("`claude mcp get` failed")
                .trim(),
        )
    })
}

/// The name goes to a command line (through cmd.exe when `claude` is a .cmd shim), so only the
/// characters server names use, and never an option.
fn server_name(name: &str) -> bool {
    !name.is_empty() && !name.starts_with('-') && name.chars().all(|c| c.is_alphanumeric() || " .:_-".contains(c))
}

/// The `Status: <icon> <status>` line of `claude mcp get`, and its `Issue:` line, where `get` puts
/// the failure detail that `list` appends to the status.
pub fn parse_get(out: &str) -> Option<McpCheck> {
    let field = |name: &str| out.lines().find_map(|l| l.trim().strip_prefix(name)).map(str::trim);
    let rest = field("Status:")?;
    let mut check = status_of(rest.split_once(' ').map_or(rest, |(_, s)| s));
    if check.reason.is_none() {
        check.reason = field("Issue:").filter(|s| !s.is_empty()).map(hosts_only);
    }
    Some(check)
}

/// `Connected`, `Failed to connect — <reason>`…; URLs in the reason are cut to their host.
fn status_of(text: &str) -> McpCheck {
    let (status, reason) = match text.split_once(" — ") {
        Some((s, r)) => (s, Some(hosts_only(r))),
        None => (text, None),
    };
    let lower = status.to_lowercase();
    let state = if lower.starts_with("connected") {
        McpState::Connected
    } else if lower.contains("auth") {
        McpState::NeedsAuth
    } else if lower.starts_with("failed") {
        McpState::Failed
    } else if lower.contains("not configured") {
        McpState::NotConfigured
    } else if lower.contains("pending") || lower.contains("approv") {
        McpState::Pending
    } else {
        McpState::Unknown
    };
    McpCheck {
        reason: if state == McpState::Unknown {
            Some(hosts_only(status))
        } else {
            reason
        },
        state,
    }
}

fn host(url: &str) -> Option<String> {
    reqwest::Url::parse(url).ok()?.host_str().map(str::to_string)
}

/// A URL becomes its host; a command becomes its program name, without its path or arguments.
fn target(t: &str) -> Option<String> {
    if t.is_empty() {
        return None;
    }
    if t.starts_with("http://") || t.starts_with("https://") {
        return host(t);
    }
    // `C:\Program Files\nodejs\node.exe script.mjs`: the program ends at `.exe`, not at the first space.
    let lower = t.to_ascii_lowercase();
    let program = match lower.find(".exe") {
        Some(i) => &t[..i],
        None => t.split_whitespace().next().unwrap_or(t),
    };
    program.rsplit(['\\', '/']).next().map(str::to_string)
}

fn hosts_only(text: &str) -> String {
    static URL: OnceLock<Regex> = OnceLock::new();
    let url = URL.get_or_init(|| Regex::new(r"https?://[^\s]+").unwrap());
    url.replace_all(text, |c: &regex::Captures| {
        host(&c[0]).unwrap_or_else(|| "a URL".into())
    })
    .into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Real `claude mcp list` output, with the URL paths shortened and one token added to check redaction.
    const OUTPUT: &str = "Checking MCP server health…

claude.ai Claude Docs: https://api.anthropic.com/mcp/docs?token=secret - ✔ Connected
plugin:runpod:runpod: https://mcp.getrunpod.io/ (HTTP) - ✔ Connected
plugin:pm-skills:atlassian: https://mcp.atlassian.com/v1/sse (SSE) - ! Needs authentication
plugin:pdf-viewer:pdf: npx -y @modelcontextprotocol/server-pdf --stdio - ✔ Connected
plugin:design:google calendar:  (HTTP) - - Not configured
plugin:vgv-ai-flutter-plugin:very-good-cli: very_good mcp - ✘ Failed to connect — CONNECTION_CLOSED: Connection closed
plugin:data:definite: https://api.definite.app/mcp (HTTP) - ✘ Failed to connect — MCP endpoint not found at https://api.definite.app./mcp/v1. Check the URL in your MCP config.
rea: C:\\Program Files\\nodejs\\node.exe C:\\Users\\me\\rea.mjs mcp - ✔ Connected
blender: uvx blender-mcp - ⏸ Pending approval
";

    #[test]
    fn parses_real_mcp_list_lines() {
        let s = parse(OUTPUT);
        assert_eq!(s.len(), 9);

        assert!(s[0].claude_ai && s[0].plugin.is_none());
        assert_eq!(
            (s[0].name.as_str(), s[0].target.as_deref()),
            ("Claude Docs", Some("api.anthropic.com"))
        );
        assert_eq!(s[0].state, McpState::Connected);

        assert_eq!(s[1].plugin.as_deref(), Some("runpod"));
        assert_eq!(s[1].transport.as_deref(), Some("HTTP"));
        assert_eq!(s[2].state, McpState::NeedsAuth);
        assert_eq!(s[3].target.as_deref(), Some("npx"));

        assert_eq!(s[4].name, "google calendar");
        assert_eq!((s[4].target.as_deref(), s[4].state), (None, McpState::NotConfigured));

        assert_eq!(s[5].state, McpState::Failed);
        assert_eq!(s[5].reason.as_deref(), Some("CONNECTION_CLOSED: Connection closed"));
        assert_eq!(
            s[6].reason.as_deref(),
            Some("MCP endpoint not found at api.definite.app. Check the URL in your MCP config.")
        );

        assert_eq!((s[7].plugin.as_deref(), s[7].name.as_str()), (None, "rea"));
        assert_eq!(s[7].target.as_deref(), Some("node"));
        assert_eq!(s[8].state, McpState::Pending);
    }

    #[test]
    fn parses_one_server_from_mcp_get() {
        // Real `claude mcp get` output, URL path and token made up.
        let out = "plugin:runpod:runpod:\n  Scope: Dynamic config (from command line)\n  Status: ! Needs authentication\n  Type: http\n  URL: https://mcp.runpod.io/x?token=secret\n";
        assert_eq!(
            parse_get(out),
            Some(McpCheck {
                state: McpState::NeedsAuth,
                reason: None
            })
        );
        let failed = "x:\n  Status: ✘ Failed to connect — Not found at https://api.definite.app/mcp?k=secret\n";
        assert_eq!(
            parse_get(failed),
            Some(McpCheck {
                state: McpState::Failed,
                reason: Some("Not found at api.definite.app".into())
            })
        );
        // The documented form: the detail on its own `Issue:` line.
        let issue = "x:\n  Status: ✘ Failed to connect\n  Type: http\n  URL: https://api.definite.app/mcp?k=secret\n  Issue: HTTP 404 from https://api.definite.app/mcp?k=secret\n";
        assert_eq!(
            parse_get(issue),
            Some(McpCheck {
                state: McpState::Failed,
                reason: Some("HTTP 404 from api.definite.app".into())
            })
        );
        assert_eq!(parse_get("No MCP server named \"x\". Configured servers: rea"), None);
    }

    #[test]
    fn lists_configured_servers_before_the_check() {
        let config = serde_json::json!({
            "mcpServers": {
                "rea": { "command": "C:\\Program Files\\nodejs\\node.exe", "args": ["C:\\Users\\me\\rea.mjs"], "env": { "KEY": "secret" } },
                "docs": { "type": "http", "url": "https://mcp.example.com/v1?token=secret", "headers": { "Authorization": "secret" } },
                "blender": { "type": "stdio", "command": "npx" }
            },
            "projects": {
                "C:/Users/me": { "mcpServers": { "blender": { "type": "stdio", "command": "uvx", "args": ["blender-mcp"] } } },
                "C:/Users/me/app": { "mcpServers": { "notes": { "command": "node" } } },
                "c:/Work": {}
            }
        });
        let home = if cfg!(windows) {
            "C:\\Users\\me\\"
        } else {
            "C:/Users/me"
        };
        // `.mcp.json` files: one in the home folder, one in c:/Work.
        let mcp_json = |dir: &Path| match dir.to_string_lossy().as_ref() {
            "C:/Users/me" => Some(serde_json::json!({ "mcpServers": { "lint": { "command": "npx" } } })),
            "c:/Work" => Some(
                serde_json::json!({ "mcpServers": { "tracker": { "type": "sse", "url": "https://t.example.com/sse?k=secret" } } }),
            ),
            _ => None,
        };
        let own = from_config(&config, Path::new(home), mcp_json);
        let got: Vec<_> = own
            .iter()
            .map(|o| {
                let s = &o.server;
                (
                    s.name.as_str(),
                    s.scope,
                    s.folder.as_deref(),
                    o.in_home,
                    s.target.as_deref(),
                    s.transport.as_deref(),
                )
            })
            .collect();
        use McpScope::*;
        assert_eq!(
            got,
            [
                // The home folder's local blender hides the user-scope one, as `claude mcp list` does.
                ("blender", Some(Local), Some("~"), true, Some("uvx"), None),
                ("notes", Some(Local), Some("~/app"), false, Some("node"), None),
                ("lint", Some(Project), Some("~"), true, Some("npx"), None),
                (
                    "tracker",
                    Some(Project),
                    Some("c:/Work"),
                    false,
                    Some("t.example.com"),
                    Some("SSE")
                ),
                ("docs", Some(User), None, true, Some("mcp.example.com"), Some("HTTP")),
                ("rea", Some(User), None, true, Some("node"), None),
            ]
        );
        // `claude` runs in the folder spelled exactly as the key, lower-case drive letter included.
        let sep = |p: &str| {
            if cfg!(windows) {
                p.replace('/', "\\")
            } else {
                p.to_string()
            }
        };
        assert_eq!(own[3].dir, PathBuf::from(sep("c:/Work")));
        assert_eq!(own[1].dir, PathBuf::from(sep("C:/Users/me/app")));
        assert!(
            own.iter()
                .all(|o| o.server.state == McpState::Checking && o.server.plugin.is_none())
        );
        let json = serde_json::to_string(&own.iter().map(|o| &o.server).collect::<Vec<_>>()).unwrap();
        for leak in ["secret", "rea.mjs", "/v1", "/sse", "Program Files"] {
            assert!(!json.contains(leak), "{leak} leaked: {json}");
        }
        assert!(from_config(&serde_json::json!({}), Path::new(home), |_| None).is_empty());
    }

    #[test]
    fn one_row_per_place() {
        // Old and new spellings of one folder: backslashes, and the drive letter's case.
        let config = serde_json::json!({ "projects": {
            "C:/Work": { "mcpServers": { "notes": { "command": "node" } } },
            "C:\\Work": { "mcpServers": { "notes": { "command": "node" } } },
            "c:/Work": { "enabledMcpjsonServers": ["graft"] }
        }});
        let graft = |_: &Path| Some(serde_json::json!({ "mcpServers": { "graft": { "command": "npx" } } }));
        let own = from_config(&config, Path::new("C:/Users/me"), graft);
        let rows: Vec<_> = own
            .iter()
            .map(|o| (o.server.name.as_str(), o.server.scope, o.server.folder.as_deref()))
            .collect();
        use McpScope::*;
        // The spelling that approved graft is the one checked.
        let mut want = vec![
            ("notes", Some(Local), Some("C:/Work")),
            ("graft", Some(Project), Some("c:/Work")),
        ];
        // A `.mcp.json` is one file whatever the case on Windows, not elsewhere.
        if !cfg!(windows) {
            want.push(("graft", Some(Project), Some("C:/Work")));
        }
        assert_eq!(rows, want);

        // Local servers go by the exact key, so two spellings are two places, and keep two names.
        let config = serde_json::json!({ "projects": {
            "C:/Users/me/app": { "mcpServers": { "notes": { "command": "node" } } },
            "c:/Users/me/app": { "mcpServers": { "notes": { "command": "node" } } }
        }});
        let own = from_config(&config, Path::new("C:/Users/me"), |_| None);
        let folders: Vec<_> = own.iter().map(|o| o.server.folder.as_deref()).collect();
        assert_eq!(folders, [Some("~/app"), Some("c:/Users/me/app")]);
    }

    #[test]
    fn only_server_names_reach_the_command_line() {
        for ok in [
            "rea",
            "plugin:runpod:runpod",
            "claude.ai Claude Docs",
            "unity-editor-mcp",
        ] {
            assert!(server_name(ok), "{ok}");
        }
        for bad in ["rea & calc", "-h", "a\"b", "x|y", "%PATH%", ""] {
            assert!(!server_name(bad), "{bad}");
        }
    }

    #[test]
    fn nothing_but_hosts_reaches_the_ui() {
        let json = serde_json::to_string(&parse(OUTPUT)).unwrap();
        for leak in ["token=secret", "/mcp", "rea.mjs", "Users", "/v1"] {
            assert!(!json.contains(leak), "{leak} leaked: {json}");
        }
    }
}
