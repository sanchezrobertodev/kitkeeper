# Changelog

All notable changes to Kitkeeper (called Skillshelf before 0.6.0) are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

Each version's section is also its GitHub release notes and the "What's new" text the app shows before updating.

## [Unreleased]

### Added

- Drag Library headers or use Alt + ← / → to rearrange columns. The order is saved and can be reset in Columns. Switches for Claude Code plugins and eligible personal Codex skills default to the far right.
- All agent views support filters, with source and location columns, local status and explanations for unavailable data. Cursor is marked Beta.

- Clean Up and Overview rows show the colored icons for every agent sharing an item.

- Claude Desktop shows local Code skills and shared MCP configuration alongside its own plugins and servers. Overview now scrolls to the selected Library row.
- Overview and Clean Up show local diagnostics across agents. Discover restores the Claude Code marketplace under All agents and adds local skill suggestions and opt-in GitHub installs for Codex and Cursor.
- Test personal Codex MCP servers after confirmation. Browsing remains passive.

- The Library now shows clickable full-color agent logos, shared folders and disabled bindings in a sortable Agents column. Overview groups installations by client. The same logos appear in Settings, details, MCP and change reviews.

- Set up optional Codex and Cursor scans from the Library. Enable Codex personal skill switches, standalone Claude installs and Claude plugin changes from imports or profiles separately. The upgrade keeps existing settings, favorites, last runs and matching update results.

- Clean Up previews estimated Claude listing costs, unknown costs and capabilities lost before a change. Save local profiles with a budget and Keep exemptions, review a fresh scan and undo unchanged successful switches.

- The MCP page now lists Claude, Codex and Cursor configuration without connecting. Run a Claude connection test only when you choose to.
- Settings → Agents can export a portable JSON inventory, map projects and compare supported settings before restoring them.

- Review targets before applying changes and see recent results in Settings. Undo the most recent personal Codex skill toggle if the configuration is unchanged.
- Inspect single-file skills from public GitHub repositories in Discover. Skip a version or snooze updates for seven days.
- Browse local Codex and Cursor skills alongside Claude Code. Choose an agent and project, inspect shared folders and separate copies, and see which other agents a Claude update could affect.
- Update reviews show pending, flagged and unknown changes. Only completed checks without flags are preselected. Install reviews also ask before proceeding with flagged or unverified contents.
- Settings shows the dates covered by local usage history and lets you pause indexing, clear the index or rebuild it. Clean Up hides unused suggestions when history is limited or unavailable.
- Compare skill folders, including scripts and references, before removing a possible duplicate.

### Fixed

- Removing a verified Claude skill link preserves the shared folder and installer lock. Separate copies are protected from installer actions. Removing a skill that disappeared upstream saves a local archive first.

- Library actions follow visible results. Optional columns adapt to the available space, and narrow windows return to the same row after closing details.
- Manual updates and incomplete checks are visible separately from automatic updates. Plugins with inline hooks are protected from unused suggestions.

- **Discover shows that it's loading, and loads faster.** While Kitkeeper read your marketplaces, Discover showed an empty list with every count at 0. It now shows placeholder rows and a spinner meanwhile, and reads the plugins on several threads, about three times faster.

## [0.14.0] - 2026-12-12

### Added

- **A blue check marks what Anthropic makes,** in the Library, its side panel, Discover and the install review; hover it to read "Made by Anthropic". It shows on plugins built into Claude Code, skills from Anthropic's GitHub, and plugins that name Anthropic as their author when they're synced to you or come from a marketplace on Anthropic's GitHub. Partners' plugins in Anthropic's official marketplace don't get it.
- **Library: plugins the Claude desktop app adds are listed too.** The desktop app keeps its own plugin list on top of Claude Code's, and its Code sessions load both, so some plugins (code-simplifier, for one) were missing from Kitkeeper. They now show with the source Desktop app and the status Managed, with their contents and context cost. Kitkeeper can't update, remove or turn them off; do that in the desktop app.

### Changed

- **Library: plugins and skills have their own colours.** Plugin icons are violet and skill icons teal, everywhere they show, and the Plugins and Skills tabs carry the same icons. The selected tab is highlighted in your accent colour, like the Favorites chip, and Up to date shows a green check.
- **Library: plugins built into Claude Code say what they do.** They have no files of their own to read a description from, so Kitkeeper now asks Claude Code for it, instead of showing "No description".

### Fixed

- **Uninstalled skills no longer come back.** Uninstalling a skill installed with the skills CLI removes only Claude Code's link and keeps its shared copy for other agents, and Kitkeeper listed such skills again as "Link missing". It now lists only the skills Claude Code loads, so that warning is gone.

## [0.13.0] - 2026-12-11

### Changed

- **Overview: numbers first, charts below.** Updates, MCP servers, Skill health, Changed upstream and Unused sit in one row of small tiles; a tile that has something to act on opens it on click. Context per session and Most used sit below, so the whole page fits the default window. The Library tile is gone.
- **Overview: Unused counts skills too,** with the same rule as Clean Up and the Library, and splits the count into plugins and skills.
- **Overview: Updates and Changed upstream say "Checking…" until the first check is done,** instead of "None".
- **Overview: the 30-day trend is wider and has dates.** Hover a day, or focus the chart and use the arrow keys, to read its uses.
- **Overview: Context per session says how many skills load twice,** with **Show them** opening the Library filter.
- **Overview: Skill health names the skill and its problem in a short label** instead of a cut-off sentence. The Updates tile splits updates into skills and plugins and no longer repeats the toolbar's orange Review button.
- **Discover: look inside plugins before you install them.** For a plugin whose files are on GitHub, which is most of them, its review now reads them from there, so it shows what runs without asking, the context cost and the contents instead of "Contents unknown".
- **Discover: rows in columns.** Cost and what runs without asking line up in their own columns, the category gets a column on wide windows, and Install always fits, also at the smallest window. Install is a quieter button.
- **Discover: sort by context cost.** A Sort menu in the list header puts the lightest plugins first.
- **Discover: rows flag only what runs without asking.** Hooks, MCP servers and allowed tools; scripts, which usually run behind a permission prompt, show in the review as "Has scripts".
- **Discover: the review shows the facts first.** What runs without asking and the context cost come before a description cut to three lines, and the restart note sits next to the buttons.
- **Update checks take seconds instead of half a minute.** Only the marketplaces that changed upstream are refreshed, and skills are checked meanwhile. Skills deleted upstream are looked up all at once, and only once per launch.
- **Updates show as soon as Kitkeeper starts.** The last check's results are kept, and a launch checks again only once your check interval (daily or weekly) has passed, or when something was installed or changed since the last check, or couldn't be checked then.
- **Turning a plugin on or off, or uninstalling it, no longer starts an update check,** and an update or install started during a check waits only for its first seconds, not the whole check.
- **Updating many skills at once is faster.** Skills from the same repository are updated in one `skills update` run, which downloads the repository once instead of once per skill. Each skill keeps its own row in Activity; they finish together.
- **Scans and usage counts are faster.** A scan (at start, after each action, on Refresh) reads skills and plugins while `claude plugin list` runs, about 0.4 s less each time. Counting uses from your sessions reads them on several threads, several times faster the first time, and Settings no longer holds up the window while it looks for programs.
- **The window keeps up while updates run.** A line of output from an update or install no longer redraws the Library, Discover and Clean Up, and Discover redraws only the rows that change. Kitkeeper also loads less at start: the README viewer and the other languages load when first used.

### Fixed

- **No more "Actions are running" error after reopening the window during an update check.** The new window waits for that check and shows its results. If updates or installs are still running, a blue note says so, in your language.

## [0.12.0] - 2026-12-08

### Added

- **Library: skills that load twice.** A skill you installed yourself that a plugin you have on also ships gets an **Also in** tag on its row. Its details say both copies load and offer **Show the plugin** and **Uninstall this copy**. **More filters** gets a **Loads twice** option.

### Changed

- **Library: one orange thing per row.** An update shows as an **Update** button in the Status column, in place of the orange version, the chip and the download button. **Up to date** is quiet text, and a plugin that gives no version shows a dash instead of "unknown".
- **Library: an optional short list while details are open.** Turn on **Short list with details open** in **Settings › Appearance**, and with the details panel beside it the list keeps only the name and type, Status and the switch. Closing details brings your columns back. It's off by default.
- **Library: the Unused filter counts skills too,** with the same rule as Clean Up, so both show the same items.
- **Plugins that ship with Claude Code show as Built in,** instead of Unknown with a "not configured" error. They update with Claude Code, so their details keep the on/off switch and drop Update and Uninstall, and they no longer count as unused.
- **Library: compact rows.** Tick **Compact rows** in the list's **Columns** menu for 36px rows with the description as a tooltip, so about half again as many rows fit.
- **Clean Up: token amounts stand out.** Each item's estimated tokens per session sits in a chip at the start of its line, and a section's total stands out in its description, so the heavy ones are easy to spot.
- **Buttons and menu items no longer end in "…"** (Uninstall, Update, Remove server, Turn off the plugin). The confirm dialog still opens as before; "…" is now only on text for work in progress.

## [0.11.0] - 2026-12-06

### Added

- **Clean Up: unused skills.** Skills you installed yourself (not a plugin's) that weren't used in the last 30 days are listed with the tokens they cost every session, so you can uninstall the ones you don't need. Long lists show the 10 costliest first.
- **Clean Up: a summary on top.** One line says how many tokens you could free and how many sections need a look, with a button per section that jumps to it.

### Changed

- **Plugins and skills installed in the last 30 days are no longer called unused,** in Clean Up, the Overview, the tray and the Library's Unused filter. Clean Up says how many it left out.
- **Clean Up: skills removed upstream are grouped by repo and commit,** so a commit's message shows once. Pick skills or whole groups with checkboxes and uninstall them with one button.
- **Clean Up: sections with nothing to do fold into one line each,** and the plugins your organization manages into one line with their tokens and a **Show** button.

## [0.10.0] - 2026-12-06

### Added

- **A log.** Kitkeeper writes down what it checks, updates and installs, and what fails, and keeps the last 7 days. Open the **Log** tab in the new bottom panel to read it, show only warnings and errors, copy it for a bug report or open its folder. Your home folder shows as `~`.
- **A bottom panel** with two tabs, **Activity** (the actions running now, which used to be a separate card) and **Log**, as in VS Code. It floats over the screen, so it doesn't make the Library shorter. Drag its top edge to make it taller, or down to close it, or press Ctrl+J (⌘J on macOS). A red count on **Log** shows errors you haven't seen.
- **Discover: New and Hidden.** Plugins added to your marketplaces since you last opened Discover get a **New** label, and **New** in the filter column shows only them. Hide a plugin you're not interested in to keep it out of the list; **Hidden** shows them again.
- **MCP: what to do next, and how much each server is used.** A server that needs sign-in shows the command to sign in from a terminal, with a **Copy** button. Failed and other problem servers get **Check again**, which checks just that one in about a second instead of starting them all. Each server shows how often it was used in the last 30 days and when it was last used, now also for servers you added yourself (not for claude.ai connectors).
- **MCP: the list shows up at once.** The servers you added and those of your enabled plugins are listed as soon as you open the screen, marked **Checking**, with their uses. Each state fills in when the check finishes. claude.ai connectors appear then.
- **MCP: servers of every folder.** The list now has the servers you added in other project folders too, with their scope (user, local or project) and folder, and checks each one in its folder. A filter column like Discover's shows all servers or only the ones with problems, and narrows them by status, source and scope.
- **MCP: remove a server or turn off its plugin.** A row's **…** menu (or right-click) removes a server you added, with `claude mcp remove`. For a plugin's server it shows the plugin in the Library or turns it off. Remove and Turn off ask first.
- **Clean Up: MCP servers waiting for sign-in.** Servers of enabled plugins that need sign-in and weren't used in the last 30 days are listed with the sign-in command to copy, so you can sign in or turn their plugins off in one go.

### Changed

- On the MCP screen, the toolbar search now finds servers by name, plugin, host or folder, instead of jumping to the Library.
- The MCP screen is one list instead of a card per plugin. It keeps the last check's result, so the states show as soon as you open it while it checks again.
- The toolbar's **Check now** is now **Check updates**, so it isn't mistaken for **Check servers** on the MCP screen.
- Discover has a filter column like the Library's: pick one or more categories or marketplaces, each with how many plugins it has, biggest first. Each plugin takes one line, so far more fit on the screen, and its category shows as a chip with an icon, the same icon as in the filter column.
- Searching in Discover also finds plugins by their keywords, and lists the ones whose name matches first.

### Fixed

- A failed update of a copy that runs from its git clone said only that a command failed. It now says why, shows the last lines of the output under **Details** and writes them to the log. When a dev server or another program runs from the clone, the update stops before changing anything instead of leaving `node_modules` half deleted.

## [0.9.0] - 2026-12-05

### Added

- **Favorites.** Star a skill or plugin from its row, the details panel or the right-click menu. The **Favorites** button in the Library's filter bar shows only them (with the filters at the side, it's under **Show only**).
- The details panel shows SKILL.md and README.md the way GitHub does, with their images, videos, tables and code. Links open in your browser.
- Drag the left edge of the details panel to make it wider or narrower, or focus the edge and use the arrow keys. Kitkeeper remembers the width.
- **Settings → Appearance → Filters** puts the Library's filters in a bar above the list or in a column beside it.

### Changed

- The Library's filters are in a bar above the list. To keep them in the column at the side, pick **At the side** in **Settings → Appearance → Filters**.
- The checkboxes in the Library only show while something is selected. Ctrl-click (⌘-click on macOS) a row to select it, Shift-click to select a range, or pick **Select** in the right-click menu.
- Columns you pick always show. When they don't fit, the list scrolls sideways instead of hiding them as **No room**.

### Notes

- 0.8.0 was not released on its own, so this update also brings **Discover**: browse the plugins your marketplaces offer and review what each would run before installing it. See [0.8.0 in the changelog](https://github.com/sanchezrobertodev/kitkeeper/blob/master/CHANGELOG.md#080---2026-11-23).

## [0.8.0] - 2026-11-23

### Added

- **Discover** in the left rail lists the plugins your marketplaces offer that you haven't installed. Search them, or filter by marketplace or category. Before anything installs, a review shows what the plugin would run without asking (hooks, MCP servers, scripts, allowed tools), its context cost and its skills, commands and agents. Plugins whose files come from elsewhere say so, since their contents aren't known until they're installed.

## [0.7.0] - 2026-11-17

### Added

- An accent color in **Settings → Appearance**. Keep your theme's own, or pick violet (except on Workbench, which is already violet), blue, teal, green or pink. Updates keep their own color, and High contrast keeps its own colors.
- The app version at the bottom of the left rail. Click it to check for a new Kitkeeper. When one is found it shows **Update**, which opens what's new.
- New Library columns: **Type**, **Last used** and **Installed**. **Uses** now shows a 30-day graph beside the count.
- A **Columns** button at the right end of the Library header picks which columns show. A picked column that doesn't fit the window is marked **No room**.
- A **Most used** chart on the Overview: your 8 most used items over 30 days, with the total and the daily trend. **Context per session** is now a chart of the 8 heaviest items. Hover a bar for details, and click it to open the item.

### Changed

- **Updated** in the Library shows only when an item was last updated. The install date is in the new **Installed** column.

- Settings is split into sections: General, Appearance, Updates, Project folders and About. **Notify me about new updates** moved to **Updates**.
- Every update button is orange, including **Update to…** in the details panel, **Update** in the bar for selected items and **Update all** in the review sheet. Orange now only marks updates: **Up to date** chips and skill icons are grey, and notes in the details panel and missing tools in **Settings → About** are blue-grey.
- When an update is waiting, the details panel shows **What changed** above the description. Long descriptions show four lines, with **Show more** for the rest.
- Buttons say **Turn on** and **Turn off** everywhere, and the details panel's repo button is called **Open repo**.
- The Overview tiles' buttons all share one style.
- On macOS, shortcut hints show ⌘ instead of Ctrl.
- Dialogs have the same rounded corners as cards.

### Fixed

- On Windows, **Start Kitkeeper when you log in** (**Settings → General**) no longer shows as on after you turn it off. This happened when Skillshelf had been set to start for all users and the update to Kitkeeper ran without admin rights.
- Updating from Skillshelf on Windows no longer leaves a Skillshelf shortcut on the desktop or in the Start menu when Windows was still busy with it.
- Tabbing into the library list now shows its focus ring, and a focused menu item no longer shows a ring and a highlight at once.
- The search box shows one clear button instead of two.
- Download buttons and switches line up from row to row.
- In windows narrower than 1024px, screen readers still hear the check status ("Checking for updates…", "Checked 2m ago").
- While Kitkeeper scans or checks for updates, the toolbar says **Review updates** (greyed out) instead of **No updates**.
- Filter counts of 0 are easier to read.
- While Kitkeeper counts uses, it shows how far along it is as a percentage. Before, it showed a byte count and called it transcripts.

## [0.6.0] - 2026-11-16

### Changed

- Skillshelf is now **Kitkeeper**, with a new icon: a module dropping into its socket. Your settings, history and start-at-login choice carry over.
- On Windows, updating replaces Skillshelf with Kitkeeper. If you had pinned Skillshelf to the taskbar, pin Kitkeeper again. If you installed Skillshelf from the `.msi`, update in the app, because running the Kitkeeper `setup.exe` would leave Skillshelf installed next to it. After that update, if you use **Start Kitkeeper when you log in** (**Settings → General**), turn it off and on once.
- On macOS, updating in the app keeps the file name, so Finder and the Dock still say Skillshelf. To change that, quit the app, rename Skillshelf to Kitkeeper in Applications and open it again. If you download Kitkeeper instead, delete the old Skillshelf and pin Kitkeeper to the Dock again. Either way, if you use start at login, turn it off and on once.
- On Linux, the `.deb` and `.rpm` packages replace the Skillshelf package. If you had pinned Skillshelf to your dock or panel, pin Kitkeeper again. Updating the AppImage in the app keeps its file name. If you rename it, or download the Kitkeeper AppImage and delete the old one, turn start at login off and on once if you use it.

### Notes

- 0.5.0 was not released on its own, so this update also brings its changes: Brazilian Portuguese, German, French and Japanese, a bluer Indigo theme, 15 fixes and two security fixes. They're listed under [0.5.0 in the changelog](https://github.com/sanchezrobertodev/kitkeeper/blob/master/CHANGELOG.md#050---2026-11-02).
- If you run Skillshelf 0.4.0 or earlier from a git clone on Windows, this update still runs the old updater and can fail. If it does, quit Skillshelf, run `git pull --ff-only`, `npm ci` and `npm run tauri build -- --no-bundle` in the clone, then start `src-tauri/target/release/skillshelf.exe`.

## [0.5.0] - 2026-11-02

### Added

- Brazilian Portuguese, German, French and Japanese. If your computer uses one of them, Skillshelf now opens in it, unless you picked a language in **Settings → General → Language**. These are first translations, so corrections are welcome.

### Changed

- The Indigo theme is bluer, so it's easier to tell apart from the violet Workbench.

### Fixed

- Plugins that keep their skills, commands, agents or hooks outside the usual folders (named in their `plugin.json`) now show them and count those skills, commands and agents in their token cost. They get the **Mod** badge if they change Claude Code.
- A plugin installed in two projects now updates, turns on or off, and uninstalls in the project whose row you picked.
- Updating Skillshelf from a git clone on Windows no longer fails after the first update, and a working copy of the app stays in place while it builds.
- Stopping a job, or a job timing out, now also ends the programs it started.
- An update check and actions such as updates, uninstalls or turning plugins on or off no longer run at the same time. A check waits until the actions finish, and actions you start during a check wait for it to end.
- Uninstalling something during an update check no longer leaves it in the list.
- Clicking an action again while it waits no longer queues it twice.
- **Review updates** in the toolbar counts only updates Skillshelf can install.
- Versions such as `2.1` are now compared, so skills and plugins that use them show their updates.
- Skill changelogs use far fewer GitHub requests, so reviewing updates without a GitHub token runs out of requests much less often.
- Usage counts no longer count a resumed session's earlier uses again.
- Settings can no longer be lost when the app closes in the middle of saving them.
- Program output with characters that aren't UTF-8 no longer stops a job's log.
- An error shown for one item no longer stays on screen when you open another, and the review sheet starts fresh for a new set of updates.
- The usage graph names the right busiest day in time zones ahead of or behind UTC.

### Security

- A marketplace catalog could make the update check run a command on your computer through a crafted repository URL, ref or npm package name. Skillshelf now refuses those values.
- The update review could miss new or changed hooks and MCP servers. It now also flags any `.json` file in a plugin's `hooks` folder, the hook and MCP files its `plugin.json` names, and `.mcpb` and `.dxt` MCP bundles.

### Notes

- If you run Skillshelf from a git clone on Windows, the update to 0.5.0 still runs the old updater and can fail. If it does, quit Skillshelf, run `git pull --ff-only`, `npm ci` and `npm run tauri build -- --no-bundle` in the clone, then start `src-tauri/target/release/skillshelf.exe`.

## [0.4.0] - 2026-11-01

### Changed

- A new look for the default Workbench theme: violet with a violet-to-teal gradient on main buttons, a soft glow behind the window, and frosted cards. The other themes keep their flat style.
- The interface font is now Geist, and cards have rounder corners, in every theme.

## [0.3.0] - 2026-11-01

### Added

- **Settings** is now a screen of its own, with General, Appearance, Updates, Project folders and About sections. Changes apply right away.
- Spanish. Skillshelf follows your system language, or you can pick one in **Settings → General**. The tray menu and notifications use it too.
- Colour themes: Workbench (the current teal), Graphite, Indigo, Rose and High contrast, each in light and dark. Every theme's text meets WCAG contrast (7:1 for High contrast).
- Choose how often Skillshelf checks for updates: every day, every week, or only when you click **Check now**.
- Turn update notifications off.
- Start Skillshelf at login, hidden in the tray.
- Choose whether closing the window keeps Skillshelf in the tray or quits it.
- Links to the source code, issue tracker, changelog and license in **Settings → About**.
- CONTRIBUTING.md (including how to add a language or a theme), a security policy, a code of conduct, and issue and pull request templates.

### Changed

- Skill health messages and update risk flags are shown in your language.

## [0.2.0] - 2026-10-31

### Added

- In-app updates. Skillshelf checks GitHub Releases for a new version on launch, shows what's new, and installs it with **Install & restart**. Updates are signed and verified before they install. You can also check from **Settings → App updates**.
- This changelog.
- **What changed** for skills and plugins with an update: the item's release notes and the commits since your installed version, shown in its details.
- Skills that moved or were deleted upstream now show as **Moved upstream** or **Removed upstream** instead of Unknown.
- Skills installed with the `skills` CLI whose link in `~/.claude/skills` has gone missing now appear in the list. Before, they were hidden, even though Claude Code doesn't load them.
- A tray (menu bar) icon. Its menu lists pending updates, **Check now**, the estimated tokens per session and unused plugins. Closing the window hides Skillshelf to the tray so checks keep running; quit from the tray menu.
- Daily update checks while Skillshelf runs, and a notification for each new update, shown once. More than 3 new updates get one summary notification.
- An **Update** button and an **Enabled** switch on each row, and a right-click menu (or Shift+F10) with Update, Turn on/off, Open folder, Open repo and Uninstall. It acts on the whole selection when you right-click a selected row.
- **Stop** in Activity: cancels the running action and skips the queued ones. Batches show their progress, for example "3 of 9".
- The window title shows the estimated tokens every session starts with.
- **Overview**: pending updates, the estimated tokens per session with the five heaviest items, unused plugins, MCP server problems, skill health and skills that changed upstream. Each tile links to the screen or filtered list behind it.
- **Clean Up**: enabled plugins with no uses in 30 days (biggest first, turn off or uninstall in a batch), plugins with hooks, skills moved upstream (Reinstall) or removed upstream (with the commit that deleted them), and plugins your organization manages.
- **MCP Servers**: every server from `claude mcp list`, grouped by plugin, with its status and the reason when it fails. Only the host of each URL is shown. The check starts when you open the screen, because it starts every server.
- Usage: uses per skill and plugin in the last 30 days, counted on this computer from your Claude Code transcripts, which never leave it.
- Context cost: an estimate of the tokens each item adds to every session, with a breakdown per skill, command and agent.
- Skill health checks: missing or broken frontmatter, missing or too-long descriptions, missing or replaced `skills` CLI links, and duplicate names. Problems show as a badge in the list and in the details.
- A **Mod** badge on plugins that change Claude Code itself.
- The Library gets **Cost** and **Uses** columns (shown when the window is wide enough) and **Show only** filters: Unused, Has issues, Has hooks and Mods.
- The details panel adds the cost breakdown, a 30-day usage chart, a SKILL.md or README preview, the last action's output, and the commit your installed version matches.
- **Reinstall** for skills that moved upstream, in the details panel, the right-click menu and Clean Up.
- Updates for a copy built from its git clone. Skillshelf checks the clone's default branch on launch and once a day, and **Update & restart** runs `git pull`, `npm ci` and a release build, then reopens. It refuses, and says why, when the clone is on another branch, has commits origin doesn't, or has uncommitted changes. Installed copies keep using signed releases.

### Changed

- New look ("Workbench"): a navigation rail, a soft tinted window with the list and details on cards, teal for actions and orange only for updates. Light and dark themes both meet WCAG AA contrast.
- Updates now open a review first. Untick anything to skip it, see the commits since your version, and look for flags on changes that run without asking: new hooks, MCP servers, scripts or allowed tools. Hover or focus a flag to see the files.
- What changed for a `skills` CLI skill now starts from the exact version you have, found by matching the skill's files, instead of from its install date.
- Uninstalling a plugin keeps its saved data (settings, caches, downloads) unless you tick **Also delete saved data** in the confirmation. The option only appears when the plugin has data. Before, the data was always deleted.

### Fixed

- Dialogs now put focus on their main button instead of **Close**.
- A skill in a very large repo no longer shows as removed upstream when GitHub can't list the repo and the fallback lookup fails. It now says why it couldn't be checked.

### Notes

- Skillshelf 0.1.0 can't update itself, so install the next version by hand once. Updates after that are automatic.
- On Linux, only the AppImage updates itself. If you installed the `.deb` or `.rpm`, install the new package to update.

## [0.1.0] - 2026-10-17

First release of Skillshelf, a desktop app for the skills and plugins you've installed for Claude Code. It runs on Windows, macOS and Linux.

### Added

- One list for marketplace plugins, plugins your claude.ai organization syncs to you, skills installed with the `skills` CLI, hand-made skills in `~/.claude/skills`, and skills in project folders you add.
- Update checks against each item's upstream source: marketplace catalogs (semver, git commit or file comparison) and GitHub for `skills` CLI skills.
- Update one item, a selection, or everything with **Update all**.
- Filter, sort and search by type, status, source, marketplace/repo and on/off state.
- Enable/disable plugins, uninstall items (always with a confirmation), and open an item's folder or source repo.

[Unreleased]: https://github.com/sanchezrobertodev/kitkeeper/compare/v0.14.0...HEAD
[0.14.0]: https://github.com/sanchezrobertodev/kitkeeper/compare/v0.13.0...v0.14.0
[0.13.0]: https://github.com/sanchezrobertodev/kitkeeper/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/sanchezrobertodev/kitkeeper/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/sanchezrobertodev/kitkeeper/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/sanchezrobertodev/kitkeeper/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/sanchezrobertodev/kitkeeper/compare/e5afe13...v0.9.0
[0.8.0]: https://github.com/sanchezrobertodev/kitkeeper/compare/v0.7.0...e5afe13
[0.7.0]: https://github.com/sanchezrobertodev/kitkeeper/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/sanchezrobertodev/kitkeeper/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/sanchezrobertodev/kitkeeper/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/sanchezrobertodev/kitkeeper/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/sanchezrobertodev/kitkeeper/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/sanchezrobertodev/kitkeeper/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/sanchezrobertodev/kitkeeper/releases/tag/v0.1.0
