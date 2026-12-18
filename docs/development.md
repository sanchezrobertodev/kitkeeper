# Build and release Kitkeeper

[Kitkeeper](../README.md) · [Contributing](../CONTRIBUTING.md) · [Installation](installation.md)

## Develop

Install Node 22+, stable Rust and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your OS.

```bash
npm install
npm run tauri dev      # native window with the real backend
npm run dev            # browser only, uses a mock backend (src/dev/mock.ts)
npm run typecheck
npm test               # cargo test (parsers, version logic, git comparisons)
```

Before pushing, run `make check`. See [the contribution checklist](../CONTRIBUTING.md#before-you-open-a-pull-request) for tests and formatting.

### Local test data

`npm run dev` in a plain browser reads `src/dev/snapshot.json` when it exists (git-ignored). This file can include private paths and project data. Keep it out of commits and public recordings. To create it from your own install, run the following command.

```bash
cd src-tauri && SKILLSHELF_DUMP=../src/dev/snapshot.json cargo test real_machine -- --ignored
```

## Build installers

```bash
npm run tauri build
```

Installers appear in `src-tauri/target/release/bundle/`. Windows produces MSI and NSIS installers, macOS produces an app bundle and DMG, and Linux produces AppImage, DEB and RPM packages. Each OS builds its own installers. The GitHub Actions workflow in `.github/workflows/release.yml` builds all three.

The build also signs the updater bundles, so it needs the updater's private key:

```bash
TAURI_SIGNING_PRIVATE_KEY=~/.tauri/skillshelf.key npm run tauri build
```

Without the key, build without the updater bundles:

```bash
npm run tauri build -- --config src-tauri/tauri.no-updater.conf.json
```

### Release

1. Move the `Unreleased` notes in [CHANGELOG.md](../CHANGELOG.md) under a new `## [x.y.z] - date` heading.
2. Set the same version in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`. Update the root package entries in both lockfiles.
3. Push a `vx.y.z` tag. CI creates a draft release with that CHANGELOG section as its notes, plus the installers, the signed updater bundles and `latest.json`. It fails if the section is missing or the tag doesn't match the app version (`node scripts/changelog-section.mjs vx.y.z` runs the same check locally).
4. Publish the draft. Installed apps see the update once it's the latest release.

CI signs with the `TAURI_SIGNING_PRIVATE_KEY` repository secret. The matching public key is in `tauri.conf.json`. If the private key is lost, installed apps can't verify new updates, and every user has to reinstall by hand.

## Layout

```
src-tauri/src/
  scan/        offline discovery of plugins and skills
  updates/     update checks, what changed, risk flags
  actions.rs   install, update, enable, disable, uninstall (fixed argument lists, validated ids)
  catalog.rs   plugins your marketplaces list (Discover), with contents and risk flags for local ones
  cost.rs      context cost estimate
  usage.rs     uses counted from local transcripts (no network)
  health.rs    skill health checks
  mcp.rs       MCP inventory, account connector discovery and explicit Claude and Codex checks
  tray.rs      tray menu and notifications
  selfupdate.rs  updating a copy that runs from its git clone
  proc.rs      runs CLIs without a shell or console window
src/
  components/  rail, Overview, Library (list, filters, details panel), Discover, Clean Up, Integrations, review sheet, queue, dialogs
  i18n/        UI text, one JSON file per language (also used for the tray and notifications)
  store.ts     app state (zustand)
design-system/ design tokens and rules (ui-ux-pro-max)
```
