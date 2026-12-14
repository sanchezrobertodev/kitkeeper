# Skill and plugin updates

[Kitkeeper](../README.md) · [Library guide](library.md) · [Review and recovery](reviewed-operations.md)

## How update checks work

| Source | Detected from | Up-to-date check | Update / uninstall |
|---|---|---|---|
| Marketplace plugin | `claude plugin list --json` + `~/.claude/plugins/installed_plugins.json` | Refreshes the catalogs that changed upstream (`git ls-remote` per marketplace, then `claude plugin marketplace update <name>`), then compares semver. If the plugin has no version, it compares the installed commit (git) or the plugin's files with the catalog copy | `claude plugin update/enable/disable/uninstall` |
| Org-synced plugin | same | Shown as **Managed** | enable/disable only |
| Built-in plugin (`name@builtin`) | same | Shown as **Built in**: it ships with Claude Code and updates with it | enable/disable only |
| `skills` CLI skill | `~/.agents/.skill-lock.json` | Compares the lockfile's folder hash with the folder's current git tree hash on GitHub (one API call per repo) | `npx skills@1.10.1 update <names> -g -y` for compatible batches. Uninstall directly removes a verified Claude link and preserves the shared skill and lock entry. |
| Local / project skill | `SKILL.md` folders | **Untracked**, unless the skill ships a `skill-release.json` update manifest | Uninstall moves the folder to the OS trash |

A check runs at launch when your check interval (daily or weekly) has passed, or something is new or couldn't be checked last time, then on that schedule, after updates, installs and reinstalls, and when you press **Check updates** or F5. The last check's results are saved, so a launch shows them right away.

GitHub's anonymous API limit is 60 requests/hour, which is usually enough. If you are signed in with `gh` (or `GITHUB_TOKEN`/`GH_TOKEN` is set), Kitkeeper uses that token.

Plugin changes apply after you restart Claude Code. The app shows a reminder when that's needed.

## What changed

When you open an item with an update, the details panel lists what changed since your version, and the **Update all** review sheet shows the same list for each item. Kitkeeper looks this up only when you open an item or the review sheet, never during the update check.

| Source | Where the list comes from |
|---|---|
| Marketplace plugin | `git log <installed commit>..HEAD -- <plugin folder>` in the local marketplace copy. Claude Code clones marketplaces shallowly, so when the installed commit isn't there and the marketplace is on GitHub, the same list comes from the GitHub API (two requests). If the plugin folder has a `CHANGELOG.md`, the releases newer than your version are shown too |
| Plugin pinned to a commit of its own GitHub repo | GitHub compare API, installed commit to latest |
| `skills` CLI skill | Commits that touched the skill's folder, newest first. Kitkeeper finds your version by comparing the folder's tree hash at each commit with `skillFolderHash` in the lockfile (up to 30 lookups); the newer commits are what's new |
| Skill with `skill-release.json` | The `changelog` or `changelogUrl` field (see below) |
| Org-synced plugin, local or project skill | Shown as "No changelog available". There's no upstream history to read |

Results are cached until the item's version changes, so reopening an item doesn't cost another request.

### Risk flags

The same lookup compares your version with the latest and flags four kinds of change. Hover or focus a flag to see the files and why it matters.

| Flag | Files |
|---|---|
| Hooks | `hooks/hooks.json`, any other `.json` file in a `hooks/` folder, and `hooks` in `plugin.json` with the files it names |
| MCP servers | `.mcp.json`, `.mcpb` and `.dxt` bundles, and `mcpServers` in `plugin.json` with the files it names |
| Scripts | shell, PowerShell, Python, JavaScript/TypeScript, Ruby, Perl, `.cmd`, `.bat`, `.exe`, and anything under `bin/` or `scripts/` |
| Allowed tools | a skill's `allowed-tools` front matter |

### Changelogs for `skill-release.json`

A skill that ships an update manifest can publish release notes in one of two optional fields, either in the remote manifest (`updateManifestUrl`) or in the local `skill-release.json`. The remote manifest wins when both have one.

```json
{
  "version": "1.4.0",
  "updateManifestUrl": "https://example.com/my-skill/release.json",
  "changelogUrl": "https://example.com/my-skill/CHANGELOG.md"
}
```

- `changelogUrl`: an `https` link to a markdown file.
- `changelog`: the markdown inline, as a string.

Use one heading per release with the version in it (`## 1.4.0`, `## [1.4.0] - 2026-10-01`, `## v1.4.0`). Kitkeeper shows the releases newer than the installed version, up to the latest. A changelog without version headings is shown whole.
