// Checks the rules for what Clean Up, the Library, the Overview and the tray call unused, and which skills load twice (src/lib/insights.ts).
// Run with `node --experimental-strip-types scripts/insights-check.ts`; exits 1 on the first wrong answer.
import assert from "node:assert/strict";
import { alsoIn, isNew, isUnused, loadsTwice, unusedItem, unusedSkill } from "../src/lib/insights.ts";

const now = Date.parse("2026-12-06T00:00:00Z");
const plugin = { id: "p", kind: "plugin", source: "marketplace", enabled: true, children: [], isMod: false, scope: "user", installedAt: "2026-10-01T00:00:00Z", meta: {}, issues: [] } as any;
const usage = { p: { uses: 0, lastUsed: null, daily: [] }, s: { uses: 0, lastUsed: null, daily: [] }, u: { uses: 2, lastUsed: null, daily: [] } };

assert.equal(isUnused(plugin, usage, now), true, "an idle plugin installed 2 months ago is unused");
assert.equal(isUnused({ ...plugin, installedAt: "2026-12-01T00:00:00Z" }, usage, now), false, "a 5-day-old plugin isn't judged yet");
assert.equal(isUnused({ ...plugin, installedAt: null }, usage, now), true, "no install date: judged");
assert.equal(isNew({ ...plugin, installedAt: "garbage" }, now), false, "an unreadable date isn't new");
assert.equal(isUnused(plugin, null, now), false, "nothing is unused before uses are counted");
assert.equal(isUnused({ ...plugin, children: [{ kind: "hook" }] }, usage, now), false, "hooks leave no trace in transcripts");
assert.equal(isUnused({ ...plugin, source: "synced" }, usage, now), false, "org-managed plugins aren't yours to remove");
assert.equal(isUnused({ ...plugin, enabled: false }, usage, now), false, "a plugin that's off costs nothing");
assert.equal(isUnused({ ...plugin, status: "builtIn" }, usage, now), false, "plugins that ship with Claude Code aren't yours to remove");

const skill = { ...plugin, id: "s", kind: "skill", source: "skillsCli", enabled: null, scope: "global" };
assert.equal(unusedSkill(skill, usage), true, "an idle skill of your own is unused");
assert.equal(unusedSkill({ ...skill, installation: { bindings: [{ agent: "claude" }, { agent: "codex" }] } }, usage), false,
  "Claude history cannot establish inactivity in another agent sharing the folder");
assert.equal(unusedSkill({ ...skill, source: "synced" }, usage), false, "Claude manages synced downloads");
assert.equal(unusedSkill({ ...skill, id: "u" }, usage), false, "a used skill isn't");
assert.equal(unusedSkill({ ...skill, scope: "project" }, usage), false, "project skills don't load in every session");
assert.equal(unusedSkill({ ...skill, source: "synced" }, usage), false, "org-managed skills aren't yours to remove");
assert.equal(unusedSkill({ ...skill, status: "removed" }, usage), false, "removed skills have their own section");

// The Library's Unused filter follows Clean Up: plugins and skills, once installed long enough to judge.
assert.equal(unusedItem(plugin, usage, now), true, "an idle plugin is unused in the Library too");
assert.equal(unusedItem(skill, usage, now), true, "so is an idle skill of your own");
assert.equal(unusedItem({ ...skill, installedAt: "2026-12-01T00:00:00Z" }, usage, now), false, "a 5-day-old skill isn't judged yet");

// A skill of your own that an enabled plugin also ships loads twice.
const design = { ...skill, id: "d", name: "design", description: "Comprehensive design skill: brand identity, tokens and UI styling. v2" };
const kit = { ...plugin, id: "k", name: "kit", children: [{ kind: "skill", name: "design", description: "Comprehensive design skill: brand identity, tokens and UI styling." }] };
assert.deepEqual(alsoIn(design, [design, kit]), [kit], "the plugin that ships the same skill, in another version, is found");
const other = { ...kit, children: [{ kind: "skill", name: "design", description: "Audit, document, or extend your design system." }] };
assert.deepEqual(alsoIn(design, [design, other]), [], "a different skill that only shares the name isn't");
assert.deepEqual(alsoIn({ ...design, description: null }, [design, kit]), [], "no description to compare isn't a match");
assert.deepEqual(alsoIn(design, [design, { ...kit, enabled: false }]), [], "a plugin that's off doesn't load it");
assert.deepEqual(alsoIn(design, [design, { ...kit, children: [{ kind: "command", name: "design" }] }]), [], "only skills count");
assert.deepEqual(alsoIn(kit, [design, kit]), [], "plugins themselves aren't tagged");
const inA = { ...design, meta: { Project: "C:/a" } };
assert.deepEqual(alsoIn(inA, [inA, { ...kit, meta: { Project: "C:/b" } }]), [], "installs in two different projects never share a session");
assert.deepEqual(alsoIn(inA, [inA, { ...kit, meta: { Project: "C:/a" } }]).length, 1, "both in one project do");
assert.deepEqual(alsoIn(inA, [inA, kit]).length, 1, "and a plugin on everywhere loads in that project too");
assert.deepEqual([...loadsTwice([design, kit]).keys()], ["d"], "the map holds only skills that load twice");

console.log("Unused and loads-twice rules hold.");
