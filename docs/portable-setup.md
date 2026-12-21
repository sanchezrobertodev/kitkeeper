# Integrations and portable setup

## Browsing server configuration

Opening **Integrations** reads local configuration. Use **Type** to filter by local MCP programs, remote MCP endpoints, connectors or plugin servers. Only an explicit check or connector lookup runs a client command. These commands can launch local programs or contact services.

| Client | Sources | Operations |
| --- | --- | --- |
| Claude Code | User and local entries in `.claude.json`, `.mcp.json` for known folders, enabled plugin inventory | Test or remove a supported Claude entry in Claude Code. |
| Claude Desktop | Desktop settings, enabled Desktop plugins and shared Code configuration | Inspect entries and load the Claude Code account report. |
| Codex | User config under `CODEX_HOME` or `~/.codex`, selected projects' `.codex/config.toml` | Test enabled personal servers after confirmation. [Codex documentation](https://developers.openai.com/codex/mcp/) describes project trust requirements. |
| Cursor | User and selected projects' `.cursor/mcp.json` | Read `mcpServers` only. The [Cursor guide](https://cursor.com/docs/context/mcp) redirected to a different product. Coverage is based on file fixtures. |

A file entry is evidence of configuration. It does not establish trust, client support or connectivity. Missing, invalid and unreadable Codex or Cursor files yield no rows. The UI shows a hostname or recognized program, never raw server arguments, environment values, headers or CLI diagnostics.

## Account connectors

Select Claude Code, Claude Desktop or Codex in **Integrations** and choose **Load connectors**. Review the prompt and confirm. Use **Refresh connectors** to repeat the lookup. **All agents** combines the reports loaded in this session. Project folders filter server configuration while account connectors stay visible.

- **Claude Code and Claude Desktop** share the [Claude Code CLI report](https://code.claude.com/docs/en/mcp). Kitkeeper runs `claude mcp list` in your home folder. This can check other configured servers. Only entries marked `claude.ai` appear as connectors. **Test all Claude servers** also updates this report. Desktop may use a different account. Manage connections in Claude.
- **Codex** uses the [app server’s `app/list` method](https://developers.openai.com/codex/app-server/). Kitkeeper shows apps marked accessible, with disabled apps labeled separately. **Available** describes account access. It does not confirm that a request to the service will succeed.
- **Cursor (Beta)** supports local configuration only.

Kitkeeper keeps connector results in memory and excludes them from setup exports. If no connectors appear, check that the CLI is installed, signed in to the expected account and supports the listing command.

Both Integrations and Clean Up ask before testing all Claude servers. This also refreshes the Claude Code connector report. Desktop delivers its own connectors separately, so the results may differ even with the same sign-in. Disabled and rejected servers stay out of problem counts when the CLI reports their state. A server missing from the CLI output has no verified status.

Removing a remote server with Claude Code clears its local OAuth credentials and client registration. To request revocation at the provider where supported, use `claude mcp logout <name>` before removal. See [Claude MCP management](https://code.claude.com/docs/en/mcp).

## Moving a setup

1. In **Settings → Agents**, choose **Export JSON** and a new file. Keep a separate private backup of files you need to recover.
2. On the destination, add local project folders, enable the relevant scans and choose **Compare JSON**. Assign each project label to one local folder. Unassigned projects are skipped.
3. Review scan preferences separately. In the Claude Code view, review plugin changes. Only matching marketplace plugins with a known version, origin, scope and unique local match are eligible. Unsupported or mismatched entries require manual setup.
4. Reopen the file after completion. Matching states should require no further changes.

Version 1 includes a list of excluded agents and an inventory with agent, type, name, source, supported origin, version, portable scope, project label and observed switch state. Project numbers are local to the export. Names and repository identifiers may be private. Inspect the JSON before sharing it. Unrecognized names are omitted. Unsupported origins and versions become null.

The file excludes local IDs, machine paths, server configuration, transcripts, plugin data, descriptions and credentials. It cannot install missing files, pin releases, recover server settings or restore secrets. [Operation receipts and recovery copies](reviewed-operations.md) stay on the original machine.

## Timing

Run `cargo test --manifest-path src-tauri/Cargo.toml mcp_inventory_timing -- --ignored --nocapture`. On Windows in a debug build, reading 100 Claude entries took a median 0.84 ms. Reading those same entries plus 100 Codex and 100 Cursor entries took 2.80 ms. Each run used 11 samples. The test excludes client startup, UI and network time.
