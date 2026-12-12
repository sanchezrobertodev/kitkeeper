import type { Item, Usage } from "../types";

/** Something else installs and updates these: the claude.ai organization or the Claude desktop app. */
export const managedElsewhere = (i: Item) => i.source === "synced" || i.source === "desktop";

/** On, and not tied to one project, so it loads in every session. */
export const loadsEverywhere = (i: Item) => i.enabled !== false && i.scope !== "project" && i.scope !== "local";

/** Estimated tokens every session starts with, from everything that's on. */
export function sessionTokens(items: Item[]): number {
  return items.filter(loadsEverywhere).reduce((n, i) => n + (i.cost?.total ?? 0), 0);
}

/** Hooks work without showing up in transcripts. */
export const hasHooks = (i: Item) => i.children.some((c) => c.kind === "hook");

const MONTH = 30 * 86_400_000;

/** Installed in the last 30 days, so no uses yet says nothing. */
export const isNew = (i: Item, now = Date.now()) => !!i.installedAt && now - Date.parse(i.installedAt) < MONTH;

/**
 * An enabled plugin with no uses in 30 days, whatever its install date. Plugins with hooks and mods
 * work without leaving a trace in transcripts, so they're never called unused; org-managed and
 * built-in ones aren't yours to remove.
 */
export const unusedPlugin = (i: Item, usage: Record<string, Usage> | null) =>
  usage?.[i.id]?.uses === 0 && i.kind === "plugin" && !managedElsewhere(i) && i.status !== "builtIn" && i.enabled !== false && !hasHooks(i) && !i.isMod;

/**
 * A skill of your own (not a plugin's) that loads in every session, with no uses in 30 days.
 * Skills moved or removed upstream have their own Clean Up sections, so they aren't listed twice.
 */
export const unusedSkill = (i: Item, usage: Record<string, Usage> | null) =>
  usage?.[i.id]?.uses === 0 && i.kind === "skill" && !managedElsewhere(i) && loadsEverywhere(i) && i.status !== "moved" && i.status !== "removed";

/** An unused plugin that has been installed long enough to judge. */
export const isUnused = (i: Item, usage: Record<string, Usage> | null, now = Date.now()) => unusedPlugin(i, usage) && !isNew(i, now);

/** What Clean Up lists and the Library's Unused filter shows: an unused plugin or skill installed long enough to judge. */
export const unusedItem = (i: Item, usage: Record<string, Usage> | null, now = Date.now()) =>
  (unusedPlugin(i, usage) || unusedSkill(i, usage)) && !isNew(i, now);

// shortcut: two different skills with the same name and the same first 40 characters of description count as one; compare files if that ever happens.
// No description to compare isn't a match: the note offers to uninstall the copy.
const sameText = (a: string | null, b: string | null) => !!a && !!b && a.slice(0, 40) === b.slice(0, 40);

/** Loaded in the same sessions: one loads everywhere, or both belong to one project (health.rs judges duplicate names the same way). */
const sameSessions = (a: Item, b: Item) => !a.meta.Project || !b.meta.Project || a.meta.Project === b.meta.Project;

/** Enabled plugins that ship this same skill (another version of it, not just one with its name), so Claude Code loads both copies. */
export const alsoIn = (skill: Item, items: Item[]) =>
  skill.kind !== "skill" || skill.enabled === false
    ? []
    : items.filter(
        (p) =>
          p.kind === "plugin" &&
          p.enabled !== false &&
          sameSessions(skill, p) &&
          p.children.some((c) => c.kind === "skill" && c.name === skill.name && sameText(c.description, skill.description)),
      );

/** Skill id → the plugins that load it too. */
export const loadsTwice = (items: Item[]) =>
  new Map(items.map((i) => [i.id, alsoIn(i, items)] as const).filter(([, by]) => by.length));

/** 53271 → "53k". */
export function shortCount(n: number): string {
  return n >= 1000 ? `${Math.round(n / 1000)}k` : String(n);
}
