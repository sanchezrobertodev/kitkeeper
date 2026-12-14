# Installing and updating Kitkeeper

[Kitkeeper](../README.md) · [Compatibility and upgrades](compatibility.md) · [Build from source](development.md)

## Install

Download the installer for your OS from [Releases](https://github.com/sanchezrobertodev/kitkeeper/releases/latest):

| OS | File |
|---|---|
| Windows | `Kitkeeper_<version>_x64-setup.exe` (or the `.msi`) |
| macOS (Apple silicon and Intel) | `Kitkeeper_<version>_universal.dmg` |
| Linux | `.AppImage`, `.deb` or `.rpm` |

Windows and macOS installers lack platform code signing. Download only from the official releases page and verify the source before proceeding.

- **Windows** requires the Microsoft Edge WebView2 Runtime. If Kitkeeper reports that the runtime is missing, install or repair it before launching again.
- **macOS** uses a universal build for Apple silicon and Intel. Drag Kitkeeper to Applications. If Gatekeeper blocks the app, review the warning in **System Settings → Privacy & Security**.
- **Linux** users can make the AppImage executable with `chmod +x Kitkeeper_*.AppImage` or install a DEB or RPM with the system package manager.

## App updates

Kitkeeper updates itself with the [Tauri updater](https://v2.tauri.app/plugin/updater/). On launch it checks the latest GitHub release (`latest.json`). If there is a newer version, a banner shows the version and what's new, and **Install & restart** downloads it, verifies its signature and restarts into the new version. **Settings → App updates** has a **Check for updates** button.

- **Linux**: only the AppImage updates itself. If you installed the `.deb` or `.rpm`, download and install the new package.
- **0.1.0** shipped without the updater, so install the next version by hand once. Later versions update themselves.

What's new comes from [CHANGELOG.md](../CHANGELOG.md).

### Running from a clone

A copy you built yourself and run from the clone (`src-tauri/target/…`) updates from git instead. It checks origin's default branch on launch and once a day. **Update & restart** runs `git pull --ff-only`, `npm ci` and `npm run tauri build -- --no-bundle`, then starts the new build and quits. It refuses, and says why in **Settings → App updates**, when the clone is on another branch, has commits origin doesn't, or has uncommitted changes, so your own work is never touched.

## Tools for managing skills and plugins

- `claude` (Claude Code CLI) on `PATH`, needed for plugins
- `node`/`npx`, needed to update skills installed with the `skills` CLI
- `git`, used for plugin version comparison and for updating a copy that runs from its clone
- `gh` (optional), provides authenticated GitHub access when signed in

The environment section in **Settings** shows which of these were found.
