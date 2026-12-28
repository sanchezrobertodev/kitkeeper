<p align="center">
  <img src="app-icon.svg" width="80" alt="">
</p>

<h1 align="center">Kitkeeper</h1>

<p align="center">
  Manage Claude Code and Codex skills in one desktop app. See what’s shared before you change it.
</p>

<p align="center">
  <strong><a href="https://github.com/sanchezrobertodev/kitkeeper/releases/latest">Download Kitkeeper</a></strong>
  &nbsp; · &nbsp; <a href="docs/installation.md">Installation guide</a>
  &nbsp; · &nbsp; <a href="CHANGELOG.md">What’s new</a>
</p>

<p align="center">
  <a href="https://github.com/user-attachments/assets/881df4c2-cf0c-4b88-8a4a-dc80cdcb42df">
    <picture>
      <source media="(prefers-reduced-motion: reduce)" srcset="docs/screenshot-dark.png">
      <img src="docs/kitkeeper-tour.webp" width="960" alt="Kitkeeper follows a shared skill from Claude Code to Codex, then flags an update that changes hooks.">
    </picture>
  </a>
  <br>
  <a href="https://github.com/user-attachments/assets/881df4c2-cf0c-4b88-8a4a-dc80cdcb42df">Watch the 26-second tour with sound</a>
</p>

## Get started

1. Choose the installer for **Windows** (EXE or MSI), **macOS** (universal DMG), or **Linux** (AppImage, DEB, or RPM).
2. Open **Settings → Agents**. Claude Code is on by default. Turn on Codex or Cursor if you use them. Use **Settings → Project folders** to include skills from your repositories.
3. Find a skill in **Library**. A chain icon marks a shared folder. Click an agent’s logo to switch views without losing your project filter.

Windows and macOS may show a warning because the installers lack platform code signing.

## Everyday tasks

- **Review updates.** Read release notes and inspect changes to hooks, scripts, and MCP servers. Flagged or unverified updates wait for your approval.
- **Clean up skills.** Compare duplicate folders file by file. Use Claude Code’s local usage history and estimated context costs to decide what to keep.
- **Inspect integrations.** Browse MCP servers locally, then [load Claude or Codex connectors](docs/portable-setup.md#account-connectors) when you choose.
- **Save a project setup.** Preview the effect of switching plugins, save a [profile](docs/profiles.md), or [move settings between machines](docs/portable-setup.md).

## Agent support

| Agent | What Kitkeeper can do |
| --- | --- |
| Claude Code | Manage skills and plugins, review updates, and track usage. |
| Claude Desktop | Show local plugins, shared Claude Code skills, and MCP configuration in a read-only view. |
| Codex | Inspect project skills, test personal MCP servers, and opt in to personal skill installs and switches. |
| Cursor **Beta** | Inspect local skills and MCP configuration. Standalone installs are opt-in. Tested with sample folders only. |

See [compatibility and upgrades](docs/compatibility.md) for tested versions and limitations.

## Resources

[Library guide](docs/library.md) · [Update checks](docs/update-checks.md) · [Undo and recovery](docs/reviewed-operations.md) · [Build from source](docs/development.md)

[Contributing](CONTRIBUTING.md) · [Report a bug](https://github.com/sanchezrobertodev/kitkeeper/issues/new/choose) · [Security](SECURITY.md) · [MIT license](LICENSE)
