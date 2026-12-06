// Checks the rules for what Clean Up, the Overview and the tray call unused (src/lib/insights.ts).
// Run with `node --experimental-strip-types scripts/insights-check.ts`; exits 1 on the first wrong answer.
import assert from "node:assert/strict";
import { isNew, isUnused, unusedSkill } from "../src/lib/insights.ts";

const now = Date.parse("2026-12-06T00:00:00Z");
const plugin = { id: "p", kind: "plugin", source: "marketplace", enabled: true, children: [], isMod: false, scope: "user", installedAt: "2026-10-01T00:00:00Z" } as any;
const usage = { p: { uses: 0, lastUsed: null, daily: [] }, s: { uses: 0, lastUsed: null, daily: [] }, u: { uses: 2, lastUsed: null, daily: [] } };

assert.equal(isUnused(plugin, usage, now), true, "an idle plugin installed 2 months ago is unused");
assert.equal(isUnused({ ...plugin, installedAt: "2026-12-01T00:00:00Z" }, usage, now), false, "a 5-day-old plugin isn't judged yet");
assert.equal(isUnused({ ...plugin, installedAt: null }, usage, now), true, "no install date: judged");
assert.equal(isNew({ ...plugin, installedAt: "garbage" }, now), false, "an unreadable date isn't new");
assert.equal(isUnused(plugin, null, now), false, "nothing is unused before uses are counted");
assert.equal(isUnused({ ...plugin, children: [{ kind: "hook" }] }, usage, now), false, "hooks leave no trace in transcripts");
assert.equal(isUnused({ ...plugin, source: "synced" }, usage, now), false, "org-managed plugins aren't yours to remove");
assert.equal(isUnused({ ...plugin, enabled: false }, usage, now), false, "a plugin that's off costs nothing");

const skill = { ...plugin, id: "s", kind: "skill", source: "skillsCli", enabled: null, scope: "global" };
assert.equal(unusedSkill(skill, usage), true, "an idle skill of your own is unused");
assert.equal(unusedSkill({ ...skill, id: "u" }, usage), false, "a used skill isn't");
assert.equal(unusedSkill({ ...skill, scope: "project" }, usage), false, "project skills don't load in every session");
assert.equal(unusedSkill({ ...skill, source: "synced" }, usage), false, "org-managed skills aren't yours to remove");
assert.equal(unusedSkill({ ...skill, status: "removed" }, usage), false, "removed skills have their own section");

console.log("Unused rules hold.");
