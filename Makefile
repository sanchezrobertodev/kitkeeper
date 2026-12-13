# Local stand-in for the `test` job in .github/workflows/release.yml.
# Recipes are plain commands so they run under sh (macOS/Linux, Git Bash) and cmd.exe.

CARGO_MANIFEST := --manifest-path src-tauri/Cargo.toml

.PHONY: check test-ui install typecheck contrast i18n test lint fmt fmt-check dev build

## check: everything CI runs before bundling, plus clippy and rustfmt
check: typecheck contrast i18n fmt-check lint test test-ui

install:
	npm ci

## typecheck: tsc plus the production frontend build, as CI runs it
typecheck:
	npm run build

## contrast: every theme's text colours meet WCAG contrast
contrast:
	node scripts/contrast.mjs

## i18n: every language file has en.json's keys and {placeholders}
i18n:
	node scripts/i18n.mjs

## test: the unused rules in src/lib/insights.ts, then the Rust tests
test:
	node --experimental-strip-types --no-warnings scripts/insights-check.ts
	cargo test $(CARGO_MANIFEST)

test-ui:
	npm run test:ui

lint:
	cargo clippy $(CARGO_MANIFEST) --all-targets -- -D warnings

fmt:
	cargo fmt $(CARGO_MANIFEST)

fmt-check:
	cargo fmt $(CARGO_MANIFEST) -- --check

dev:
	npm run tauri dev

## build: installers for the current OS (see README)
build:
	npm run tauri build
