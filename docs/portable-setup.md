# MCP and portable setup

## Browsing server configuration

Opening MCP reads configuration. It does not run a client command, contact an endpoint or start a server. Only explicit Claude tests can launch configured programs. Choose a single server in Claude Code or use **Test all Claude servers** with all projects selected. Checks use the existing Claude CLI. Connectors that only the CLI can discover appear after a full check. Results stay in memory for this session.

| Client | Sources | Operations |
| --- | --- | --- |
| Claude Code | User and local entries in `.claude.json`, `.mcp.json` for known folders, enabled plugin inventory | Test or remove a supported Claude entry in Claude Code. |
| Codex | User config under `CODEX_HOME` or `~/.codex`, selected projects' `.codex/config.toml` | Read `mcp_servers` only. [Codex documentation](https://developers.openai.com/codex/mcp/) describes project trust requirements. |
| Cursor | User and selected projects' `.cursor/mcp.json` | Read `mcpServers` only. The [Cursor guide](https://cursor.com/docs/context/mcp) redirected to a different product. Coverage is based on file fixtures. |

A file entry is evidence of configuration. It does not establish trust, client support or connectivity. Missing, invalid and unreadable Codex or Cursor files yield no rows. The UI shows a hostname or recognized program, never raw server arguments, environment values, headers or CLI diagnostics.

## Moving a setup

1. In **Settings → Agents**, choose **Export JSON** and a new file. Keep a separate private backup of files you need to recover.
2. On the destination, add local project folders, enable the relevant scans and choose **Compare JSON**. Assign each project label to one local folder. Unassigned projects are skipped.
3. Review scan preferences separately. In the Claude Code view, review plugin changes. Only matching marketplace plugins with a known version, origin, scope and unique local match are eligible. Unsupported or mismatched entries require manual setup.
4. Reopen the file after completion. Matching states should require no further changes.

Version 1 includes a list of excluded agents and an inventory with agent, type, name, source, supported origin, version, portable scope, project label and observed switch state. Project numbers are local to the export. Names and repository identifiers may be private. Inspect the JSON before sharing it. Unrecognized names are omitted. Unsupported origins and versions become null.

The file excludes local IDs, machine paths, server configuration, transcripts, plugin data, descriptions and credentials. It cannot install missing files, pin releases, recover server settings or restore secrets. [Operation receipts and recovery copies](reviewed-operations.md) stay on the original machine.

## Timing

Run `cargo test --manifest-path src-tauri/Cargo.toml mcp_inventory_timing -- --ignored --nocapture`. On Windows in a debug build, reading 100 Claude entries took a median 0.84 ms. Reading those same entries plus 100 Codex and 100 Cursor entries took 2.80 ms. Each run used 11 samples. The test excludes client startup, UI and network time.
