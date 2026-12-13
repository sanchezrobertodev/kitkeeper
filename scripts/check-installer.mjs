// Run with Node and the absolute path to a pinned skills CLI entry point.
// Each run creates a separate home. Agent and project paths never refer to the invoking user.
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, symlinkSync, lstatSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";

const cli = resolve(process.argv[2]);
const temp = mkdtempSync(join(tmpdir(), "kk-"));
console.log("Disposable test root", temp);
const source = join(temp, "source");
const name = "kk-sample";
mkdirSync(join(source, name), { recursive: true });
writeFileSync(join(source, name, "SKILL.md"), "---\nname: kk-sample\ndescription: Synthetic CLI check\n---\nVersion A\n");

for (const scope of ["global", "project", "junction"]) {
  const home = join(temp, scope);
  const cwd = join(home, "work");
  mkdirSync(cwd, { recursive: true });
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) =>
    ["SYSTEMROOT", "PATH", "WINDIR", "COMSPEC", "PATHEXT", "TMP", "TEMP"].includes(k.toUpperCase())));
  Object.assign(env, {
    HOME: home, USERPROFILE: home, LOCALAPPDATA: home, APPDATA: home,
    CODEX_HOME: join(home, ".codex"), CLAUDE_CONFIG_DIR: join(home, ".claude"),
    XDG_CONFIG_HOME: join(home, ".config"), DISABLE_TELEMETRY: "1", DO_NOT_TRACK: "1",
    GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0", NO_COLOR: "1",
  });
  const run = (...args) => spawnSync(process.execPath, args, { cwd, env, encoding: "utf8", timeout: 20000 });
  assert.equal(run("-p", "require('node:os').homedir()").stdout.trim(), home);
  const flags = scope !== "project" ? ["-g", "-y"] : ["-y"];
  const inspect = (dir) => readdirSync(dir).flatMap((key) => {
    const p = join(dir, key);
    const stat = lstatSync(p);
    if (stat.isDirectory() && !stat.isSymbolicLink()) return inspect(p);
    const path = p.slice(home.length + 1);
    if (key.endsWith("lock.json")) return [path + "=" + Object.keys(JSON.parse(readFileSync(p, "utf8")).skills)];
    return [path + (stat.isSymbolicLink() ? " (link)" : "")];
  });
  for (const args of [
    ["add", source, "-s", name, "-a", ...(scope === "junction" ? [] : ["claude-code"]), "codex", "cursor"],
    ["update", name],
    ["remove", name, "-a", "claude-code"],
    ["remove", name, "-a", "cursor"],
    ["remove", name, "-a", "codex"],
  ]) {
    const result = run(cli, ...args, ...flags);
    if (args[0] === "add" && scope === "junction") {
      mkdirSync(join(home, ".claude/skills"), { recursive: true });
      symlinkSync(join(home, ".agents/skills", name), join(home, ".claude/skills", name), "junction");
    }
    console.log(scope, args[0], args.at(-1), result.status, inspect(home));
    if (result.status !== 0) console.log(result.stderr.slice(-300), result.stdout.slice(-240));
  }
}
