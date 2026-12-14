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

## Context cost and usage

- **Context cost** estimates the tokens an item adds to every session: the names and descriptions of its skills, commands and agents, which Claude Code always sends. It counts about 4 characters per token, so treat it as a rough guide. MCP tool definitions and hook output can't be known without running them, so they aren't counted. The total is in the window title.
- **Usage** counts skill, command, agent and plugin MCP calls in your session transcripts (`~/.claude/projects/**/*.jsonl`). The first count reads them all in the background; after that, only what was added since. The counts are cached in the app data folder. The code that reads them makes no network requests: your transcripts never leave your PC.
- **History coverage** is shown in Settings. Unused suggestions require a transcript dated at least 29 days ago, some activity within the 30-day window and no read errors. You can pause indexing, clear the local index or rebuild it. Clearing leaves transcripts intact. Indexing resumes on the next scan unless paused.
- **Possible duplicates** finds possible matches by name and description. In the skill details, choose **Compare files** to check the full contents of both folders, including scripts and references. The shortcut to uninstall a matching copy appears only after a successful comparison and still asks for confirmation.
- **Unused** means a plugin that is on and had no uses in 30 days, or (in Clean Up and the Library's Unused filter) a skill you installed yourself that loads in every session and had none. Anything installed less than 30 days ago isn't judged yet; for a skill you made yourself, that's its folder's creation date. Plugins with hooks (mods included), org-managed plugins and built-in plugins never count as unused: hooks don't show up in transcripts, and the other two can't be uninstalled.

## Uninstalling

Every uninstall asks first. Claude Code keeps a folder for each plugin, `~/.claude/plugins/data/<plugin>`, for its settings, caches and downloads. When that folder has files, the confirmation shows its size and asks whether to delete it too (unticked by default). Skills installed with the `skills` CLI are unlinked from Claude Code only, and local skills go to the OS trash.

Sometimes a marketplace declares its own install command for an update. When that happens, Kitkeeper shows you the exact command and its hash and runs it only if you approve. It never passes `-y` blindly.
