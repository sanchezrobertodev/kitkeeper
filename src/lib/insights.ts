import type { Item, Usage } from "../types";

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
 * work without leaving a trace in transcripts, so they're never called unused; org-managed ones
 * aren't yours to remove.
 */
export const unusedPlugin = (i: Item, usage: Record<string, Usage> | null) =>
  usage?.[i.id]?.uses === 0 && i.kind === "plugin" && i.source !== "synced" && i.enabled !== false && !hasHooks(i) && !i.isMod;

/**
 * A skill of your own (not a plugin's) that loads in every session, with no uses in 30 days.
 * Skills moved or removed upstream have their own Clean Up sections, so they aren't listed twice.
 */
export const unusedSkill = (i: Item, usage: Record<string, Usage> | null) =>
  usage?.[i.id]?.uses === 0 && i.kind === "skill" && i.source !== "synced" && loadsEverywhere(i) && i.status !== "moved" && i.status !== "removed";

/** An unused plugin that has been installed long enough to judge. */
export const isUnused = (i: Item, usage: Record<string, Usage> | null, now = Date.now()) => unusedPlugin(i, usage) && !isNew(i, now);

/** 53271 → "53k". */
export function shortCount(n: number): string {
  return n >= 1000 ? `${Math.round(n / 1000)}k` : String(n);
}
