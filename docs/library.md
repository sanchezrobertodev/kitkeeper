# Using the Library

[Kitkeeper](../README.md) · [Agent support](compatibility.md) · [Update reviews](update-checks.md)

## Agents and projects

Start with **Overview** for pending updates, usage and estimated context costs. Select an item to go to its Library row. **Discover** lists plugins from configured marketplaces and lets you inspect standalone skills from GitHub.

Drag a Library header to move its column, or focus it and press **Alt + ←** or **Alt + →**. Kitkeeper remembers the order across agent views. **Columns → Reset column order** restores the default layout and keeps your visibility settings.

The on/off switch appears on the far right by default for Claude Code plugins and eligible personal Codex skills. Codex switches require **Settings → Agents → Codex personal skill switches**. Review the proposed change before applying it.

Use the top or side filters in any agent view. Outside Claude Code, Status reflects local files and configuration. Source and Location show where skills came from and which project they belong to. The Columns menu explains unavailable dates, Claude Code metrics and columns hidden for space.

Click a color logo in the Library's **Agents** column to switch clients within the selected project. Hover for scope and availability. A chain marks a shared folder. Click the column heading to sort or use **Columns** to hide it. Overview counts a shared installation once per client.

The app bundles the Claude Code, Claude Desktop and Codex marks from [Lobe Icons](https://github.com/lobehub/lobe-icons) ([MIT](../public/lobe-icons-LICENSE.txt)) and the shaded cube from [Cursor's brand kit](https://cursor.com/brand).

Use **Settings → Agents** to include or exclude local scanners. Add working directories under **Project folders**. In the Library, select a client and a project to see global skills plus relevant project additions. **Shared** groups paths that resolve to the same folder across agents. **Different copies** finds separate folders with the same skill name, even when their contents happen to match.

- Claude Code keeps its existing controls. Claude Desktop includes its plugins and skills shared with local Code sessions. Use **Available to** to inspect skill paths. The Codex view offers reviewed personal skill overrides and one-step Undo. Project bindings, **All agents**, Cursor and Desktop have read-only Library views.
- Review the affected clients, revisions and paths before applying changes. **Settings** shows local operation history. **Discover → Skill from GitHub** can inspect and install a standalone Markdown skill into a personal Claude, Codex or Cursor folder with a separate opt-in for each agent. See [supported operations and recovery](reviewed-operations.md).
- **Found on disk** is evidence of a local file. The client may still ignore it because of trust, settings or version differences. Browsing inventory starts no MCP servers. See the [discovery notes and checks](agent-discovery.md).
- Usage and context estimates are specific to Claude Code. Other Overview and Clean Up views show local findings such as same-name copies, incomplete metadata and disabled entries.

## Appearance and shortcuts

In **Settings → Appearance**, choose a language, theme, and filter placement. Use **Columns** in the Library to hide fields or switch to compact rows. Use **Settings** to configure notifications, launch at login, and whether closing the window leaves Kitkeeper in the tray.

![Library in light mode with a saved favorite](screenshot-light.png)

## Skill checks and listing estimates

- **Claude Code** uses the folder name when the skill omits `name` and can use the first nonempty Markdown line when it omits `description`. Kitkeeper checks the combined length of `description` and `when_to_use` against the personal `skillListingMaxDescChars` setting or the default of 1,536 characters. A long entry may be shortened. [Claude Code skill behavior](https://code.claude.com/docs/en/skills)
- **Codex** needs a nonempty `name` and `description` in the YAML front matter. A shared folder can pass Claude’s checks and still need attention in Codex. Restart Codex after changing a personal skill switch or undoing a change. [Codex skills](https://developers.openai.com/codex/skills/)
- **Estimated listing size** approximates tokens from local skill, command and agent names and descriptions at roughly four characters per token. Claude can shorten entries or omit descriptions to fit a session’s budget. This estimate excludes MCP tools and hooks. Actual context use and savings vary.
- **Usage** counts skill, command, agent and plugin MCP calls in your session transcripts (`~/.claude/projects/**/*.jsonl`). The first count reads them all in the background; after that, only what was added since. The counts are cached in the app data folder. The code that reads them makes no network requests: your transcripts never leave your PC.
- **History coverage** appears in Settings. Activity-based suggestions require a transcript at least 29 days old, some activity in the last 30 days and no read errors. Pausing or clearing indexing leaves transcripts intact. Indexing resumes on the next scan unless paused.
- **Possible duplicates** finds possible matches by name and description. In the skill details, choose **Compare files** to check the full contents of both folders, including scripts and references. The shortcut to uninstall a matching copy appears only after a successful comparison and still asks for confirmation.
- **No observed use** means no recorded calls in the available Claude Code history for the last 30 days. Other sessions and other clients may use these items. Kitkeeper excludes known shared skill folders, synced downloads, recent installs and plugins with hooks from these suggestions. Check which agents use a folder before removing it.

## Uninstalling

Every uninstall asks first. Claude Code keeps a folder for each plugin, `~/.claude/plugins/data/<plugin>`, for its settings, caches and downloads. When that folder has files, the confirmation shows its size and asks whether to delete it too (unticked by default). Skills installed with the `skills` CLI are unlinked from Claude Code only, and local skills go to the OS trash.

Sometimes a marketplace declares its own install command for an update. When that happens, Kitkeeper shows you the exact command and its hash and runs it only if you approve. It never passes `-y` blindly.
