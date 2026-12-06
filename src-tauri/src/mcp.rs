//! MCP server health from `claude mcp list`, which has no JSON output, so its lines are parsed.
//! URLs are cut down to their host and commands to their program name here, before anything
//! reaches the UI, so tokens in paths, queries or arguments never leave this module.

use std::path::Path;
use std::sync::OnceLock;
use std::time::Duration;

use regex::Regex;
use serde::Serialize;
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
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpReport {
    pub servers: Vec<McpServer>,
    pub checked_at: u64,
}

/// The CLI connects to every server, so this takes as long as the slowest one.
pub async fn status() -> Result<McpReport, String> {
    let out = proc::run(
        "claude",
        &["mcp", "list"],
        Some(&paths::home()),
        Duration::from_secs(180),
    )
    .await?;
    let servers = parse(&out.stdout);
    if servers.is_empty() && !out.success() {
        return Err(format!("`claude mcp list` failed: {}", out.stderr.trim()));
    }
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
            }
        })
        .collect()
}

/// The servers added with `claude mcp add` that `status` will find: user scope, and local scope for
/// the home folder, where it runs. Read from `.claude.json` in milliseconds, so the screen can list
/// them before the check. Plugins' servers come from the scan; connectors and `.mcp.json` servers
/// show once checked.
pub fn configured() -> Vec<McpServer> {
    read_json(&paths::claude_json()).map_or_else(Vec::new, |c| from_config(&c, &paths::home()))
}

fn from_config(config: &Value, home: &Path) -> Vec<McpServer> {
    let norm = |p: &str| {
        let p = p.replace('\\', "/").trim_end_matches('/').to_string();
        if cfg!(windows) { p.to_lowercase() } else { p }
    };
    let home = norm(&home.to_string_lossy());
    let local = config
        .get("projects")
        .and_then(Value::as_object)
        .and_then(|p| p.iter().find(|(dir, _)| norm(dir) == home))
        .and_then(|(_, p)| p.get("mcpServers"));
    let mut out: Vec<McpServer> = Vec::new();
    // Local scope wins over user scope for the same name, as in `claude mcp list`.
    for (name, c) in [local, config.get("mcpServers")]
        .into_iter()
        .flatten()
        .filter_map(Value::as_object)
        .flatten()
    {
        if out.iter().any(|s| &s.name == name) {
            continue;
        }
        let text = |key: &str| c.get(key).and_then(Value::as_str);
        out.push(McpServer {
            plugin: None,
            claude_ai: false,
            name: name.clone(),
            target: text("url").or(text("command")).and_then(target),
            transport: text("type").filter(|t| *t != "stdio").map(str::to_uppercase),
            state: McpState::Checking,
            reason: None,
        });
    }
    out
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpCheck {
    pub state: McpState,
    pub reason: Option<String>,
}

/// Checks one server through `claude mcp get <name>`, about a second. `name` is the full name
/// `claude mcp list` shows (`plugin:<plugin>:<server>` for a plugin's).
pub async fn check(name: &str) -> Result<McpCheck, String> {
    if !server_name(name) {
        return Err(format!("Not an MCP server name: {name}"));
    }
    let out = proc::run(
        "claude",
        &["mcp", "get", name],
        Some(&paths::home()),
        Duration::from_secs(90),
    )
    .await?;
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
                "C:/Users/me/other": { "mcpServers": { "elsewhere": { "command": "x" } } }
            }
        });
        let home = if cfg!(windows) {
            "C:\\Users\\Me\\"
        } else {
            "C:/Users/me"
        };
        let s = from_config(&config, Path::new(home));
        let got: Vec<_> = s
            .iter()
            .map(|s| (s.name.as_str(), s.target.as_deref(), s.transport.as_deref()))
            .collect();
        assert_eq!(
            got,
            [
                ("blender", Some("uvx"), None),
                ("docs", Some("mcp.example.com"), Some("HTTP")),
                ("rea", Some("node"), None)
            ]
        );
        assert!(s.iter().all(|s| s.state == McpState::Checking && s.plugin.is_none()));
        let json = serde_json::to_string(&s).unwrap();
        for leak in ["secret", "rea.mjs", "/v1", "Program Files"] {
            assert!(!json.contains(leak), "{leak} leaked: {json}");
        }
        assert!(from_config(&serde_json::json!({}), Path::new(home)).is_empty());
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
