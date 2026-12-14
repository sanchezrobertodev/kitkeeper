# Kitkeeper 1.0 compatibility and upgrades

## Choose what to scan

Open **Settings → Agents**. Claude Code starts enabled for fresh installs and 0.14.0 upgrades. Codex and Cursor start off. Detection checks for local installations and folders, even when the corresponding inventory is off. Turn a scanner on to inspect its inventory. Before changing a Claude skill, Kitkeeper checks for links from other clients even if their inventories are hidden. This check skips excluded clients' configuration and unrelated skill contents. A path on disk does not prove that a client loaded the skill.

Optional changes have separate switches, all initially off. Turning off a scanner in Settings clears its optional permissions without uninstalling anything. To stop new changes while investigating a problem, leave scanning enabled and turn off the relevant permission. Existing Claude actions still use their own review flow. Check operation history and rescan before retrying interrupted work. Revoking access does not reverse completed changes.

| Client and evidence | Inventory and diagnostics | Changes |
| --- | --- | --- |
| Claude Code 2.1.332 on Windows, synthetic scanner and queue tests | Skills, plugins, usage, estimated context, project scope, MCP listing and explicit tests | Existing reviewed actions. Separate opt-ins for standalone Markdown installs and plugin switches from profiles and imports |
| Claude Desktop, fixture coverage only | Desktop plugins, local Code session skills, Desktop and shared Code MCP configuration | Read-only |
| Codex CLI 0.175.0, isolated Windows client probe | Skill folders, disabled rules and project ancestors. Local MCP configuration and explicit tests of personal servers | Opt in separately to standalone installs and reviewed personal path overrides with guarded Undo. Project and system skills stay read-only |
| Cursor (Beta), filesystem fixtures only | Candidate skill folders and MCP configuration. Client loading and version unverified | Opt-in standalone installs only |
| skills CLI 1.10.1, disposable shared-link test | Installer lock and linked Claude skill folders | Reviewed update and reinstall. Removing a Claude binding unlinks only that verified entry |

The isolated Codex probe found nested and ancestor project skills but missed the synthetic user `.agents` skill. See [discovery evidence](agent-discovery.md). The CLI removal experiment deleted shared data, so Kitkeeper handles the Claude unlink directly. See [operation limits and recovery](reviewed-operations.md), [import scope](portable-setup.md) and [profile Undo](profiles.md). An inventory export cannot replace a backup of skill files or client configuration.

## Scope and connection tests

The Claude scanner detects Desktop through a plugin list or `claude_desktop_config.json`. Kitkeeper reads the most recently modified matching file of each type. [Local Code sessions](https://code.claude.com/docs/en/desktop) use Claude Code skill paths. Chat, Cowork, cloud connectors and remote sessions can differ. Shared skills count once under All agents. Desktop configuration stays read-only.

Selecting **Test Codex servers** and confirming launches the installed CLI in a temporary working folder. The [Codex app server](https://developers.openai.com/codex/app-server/) can start enabled programs and make network requests, including for plugins. Kitkeeper requests server status without invoking tools. Only unambiguous personal config entries get results. Project entries, disabled servers and plugin-provided servers are excluded from results. Missing status is unknown. The check stops after 45 seconds or 16 MiB of protocol output. An older CLI may need updating.

Clean Up lists disk findings for the selected scope. Separate folders with matching skill names are worth reviewing, even when their contents or project scopes differ. A disabled entry can be intentional. Usage-based suggestions remain specific to Claude Code.

## What survives an upgrade

The bundle identifier remains `dev.sanchezroberto.skillshelf`. Keep the existing WiX upgrade code and NSIS migration hook. The browser retains `skillshelf.prefs.v1` with the saved appearance and favorite IDs. Missing fields in `settings.json` receive defaults without replacing project folders or changing the existing check schedule.

| 0.14.0 record | Lookup after upgrade |
| --- | --- |
| Personal Claude skill | `skill:{folder}` |
| Project Claude skill | `project:{path}:{folder}` |
| Claude plugin | `plugin:{plugin_id}:{scope}` with `:{project_path}` when present |

IDs stay unchanged. Favorites and last runs retain their original keys. No name-based transfer to another client or copy occurs. A renamed or moved folder can lose its association. `last-runs.json` is independent of the update cache. Unversioned `last-check.json` entries and format 1 entries apply only to unique ID matches with the same version and update timestamp. Unknown formats are discarded on load. The usage index rebuilds on a format mismatch (current version 4).

## Release checks

On Windows 11 (build 26100), both the EXE and MSI passed clean installs and upgrades from 0.14.0 in offline Windows Sandbox sessions. Each test opened the 1.0.0 Library with one registered installation. Upgrades retained the project folder, check schedule, notification settings and tray preference. The sandbox had a stale WebView2 registration, so the tests selected the installed runtime explicitly.

The 1.0.0 updater signatures were verified for all six packages. This check is separate from platform code signing.

### Remaining checks

The browser suite uses synthetic inventory and blocks external requests during the upgrade scenario. Native tests load saved 0.14.0 data in temporary folders, guard installer identity and exercise filesystem and recovery behavior. The following checks remain unverified for 1.0. Cursor remains in Beta. Windows and macOS installers do not have platform code signing.

- [ ] Test fresh installs and upgrades from 0.14.0 on macOS and Linux. Check favorites, last runs and pending updates on all three platforms.
- [ ] With the installed app, check absent clients, denied folders, linked folders, interrupted batches and restart recovery. Verify each supported Undo against a backup and an externally edited file.
- [ ] Record a real Cursor version and compare discovered skills with client loading. Repeat the Codex user-folder probe in a standard home before broadening support claims.
- [ ] Verify a remote update and an explicit MCP connection in a disposable environment with controlled services.
- [ ] Check Windows code signing and macOS signing and notarization when available.
