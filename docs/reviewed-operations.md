# Reviewed operations

Kitkeeper resolves the selected IDs on disk before review. The queue accepts the resulting ticket once. It checks the paths, skill contents, known bindings and relevant configuration again under the action lock. A changed target requires another review. The installer can still fetch a newer upstream version during execution. Kitkeeper checks the resulting skills lock revision against the reviewed hash when available. Automatic downgrades are unavailable.

| Target | Supported changes | Recovery |
| --- | --- | --- |
| Personal Codex skill | Append a path override in the user's config.toml. Project and admin entries stay read-only. | Undo the last edit while the file and backup match the receipt. An external edit invalidates Undo. |
| Verified Claude link to a shared installer skill | Update or reinstall with the pinned CLI. Unlink only the Claude directory entry directly. Standalone copies and unexpected targets are blocked. | The shared folder and installer record survive unlinking. Removal of a skill marked removed upstream requires a verified archive. |
| Standalone Claude skill | Inspect a public GitHub repository and create a new personal folder with the reviewed SKILL.md. | Existing names are refused. Local, unshared skill folders can be moved to trash. |
| Standalone [Codex](https://developers.openai.com/codex/skills/) or [Cursor](https://cursor.com/docs/context/skills) skill | Enable each target separately under Settings → Agents. Select that agent in Discover and inspect a skill from GitHub. | Creates a new folder in `~/.agents/skills` (Codex, shared with compatible clients) or `~/.cursor/skills` (Cursor). Review the destination and content. No automatic Undo. |
| Claude marketplace plugin | Review the scoped installer action. Additional command approval is still required where applicable. | No automatic rollback. Deleting saved plugin data requires an explicit selection. |

Discover checks a repository containing only SKILL.md or up to 16 simple subfolders under `skills/` at one commit. Each skill must have a name, description and a single UTF-8 file up to 64 KiB. Review the entire text before trusting it. Installed text is a local copy without automatic updates. API limits and private repositories can prevent discovery.

## Local files

Kitkeeper stores the last 500 journal entries in `operations.json` under its application data folder. Settings shows the latest 30. A restart checks unfinished operations for evidence such as an updated lock entry or a removed link. Unconfirmed work is marked cancelled and never rerun automatically. Check the client before retrying. Version skips and seven-day snoozes are local preferences.

The same app data folder can contain `skill-archives/`, `codex-receipt.json` and `codex-before.toml`. Keep these private. A configuration backup may contain credentials. Archives contain skill files including scripts and references. To recover a removed skill manually, compare the archive path shown in history with the installation and copy it to an unused folder after inspection. Restoring an archive does not recreate installer metadata.

## Installer verification on Windows

Run `node scripts/check-installer.mjs <absolute-path-to-skills-CLI-entry>` with a disposable installation of `skills@1.10.1`. The script creates a separate home and project per case and prints the location. Use a synthetic skill only. It performs real CLI removals inside those fixtures.

- A Claude-targeted remove after a multi-agent add deleted the shared skill and its lock entry in both global and project tests. A pre-existing junction also failed to protect the shared folder. Kitkeeper therefore never delegates unlinking to this command.
- A local-source update left the fixture in place. The probe did not exercise a live remote revision change. Batch tests cover different lock outcomes on success, failure and cancellation.
- Codex CLI 0.175.0 reported the personal test skill disabled after a path override and kept the repository skill enabled. Disk candidates do not prove activation. See [discovery evidence](agent-discovery.md) for environment limits.
