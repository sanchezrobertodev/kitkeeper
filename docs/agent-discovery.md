# Local skill discovery

The read-only inventory augments the existing Claude scan. Only the original Claude IDs reach the updater and usage index. Personal Codex overrides have separate queue IDs. Canonical folder paths identify installations on this machine. Renaming a directory can change that identity. A second path or a second agent never implies a second copy.

## What was checked

| Client | Evidence on Windows | Boundaries |
| --- | --- | --- |
| Claude Code 2.1.332 | Existing scanner and synthetic ID, job and update tests. Desktop-only plugins are separate. | Existing Claude plugin discovery still uses the CLI when available. |
| Codex CLI 0.175.0 | A disposable home and nested project were queried through the client's own `skills/list`. The repository and working directory skills appeared, the sibling was absent, the name-disabled entry reported disabled and the Codex home skill appeared. | The synthetic user `.agents` entry was absent in this isolated Windows probe. Its presence on disk is reported separately from actual client loading. |
| Cursor | Synthetic user, compatibility, nested project and missing-client tests. No local Cursor executable was available. | Treat all matches as candidates. No activation or version claims. |
| Installers | No installer is invoked by these adapters. | See [reviewed operations](reviewed-operations.md) for the separate write path. |

[Codex skill discovery](https://developers.openai.com/codex/skills/) covers user and repository `.agents/skills`, symlinks and `[[skills.config]]`. Kitkeeper reads the user configuration under `CODEX_HOME` or `~/.codex` and applies the last matching absolute file path or name. It also inspects that home's skills folder and the Unix admin directory when the CLI is detected. Trusted project overrides, bundled plugins and cloud state are outside the local scan.

The [Cursor skills guide](https://cursor.com/docs/context/skills) redirected to the Agents Window guide when checked. Kitkeeper checks `.cursor/skills` and `.agents/skills`, and labels `.claude/skills` and `.codex/skills` as compatibility paths. It searches selected folders and nested scopes, skipping hidden trees, common build outputs, dependencies and nested repositories. The limit is 4,096 directories per selected root and 12 levels inside a skill root. Inaccessible paths and invalid configuration appear under Settings. Scan exclusions do not remove files.

## Reproducing the benchmark

Run `cargo test --manifest-path src-tauri/Cargo.toml inventory_timing -- --ignored --nocapture`. The test uses the unchanged Claude user-skill reader and then the same reader plus the inventory on identical synthetic files. There are 100 Claude folders and 100 additional shared folders. The Windows debug build took a median of 36 ms and 131 ms respectively across 11 runs. These measurements exclude external CLI startup, large project trees and update checks.
