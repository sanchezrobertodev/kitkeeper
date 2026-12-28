import { inScope, projectKey } from "./inventory";
import type { ActionRequest, Item, Job } from "../types";

export type Target = { id: string; enabled: boolean; revision: string };
export type Profile = { name: string; budget: number; targets: Target[]; keep: string[] };
export type Receipt = { before: Target[]; submitted: Record<string, number> };
// In memory only. A previous launch's job IDs cannot authorize an Undo.
export const receipts = new Map<string, Receipt>();
const key = (project: string) => "kitkeeper.profiles.v1.claude." + JSON.stringify(projectKey(project));

export function profiles(project: string): Profile[] {
  try {
    const saved: Profile[] = JSON.parse(localStorage.getItem(key(project)) ?? "[]");
    if (!Array.isArray(saved)) return [];
    return saved.filter((p) => p && typeof p.name === "string" && Number.isSafeInteger(p.budget) && p.budget >= 0 &&
      Array.isArray(p.keep) && p.keep.every((s) => typeof s === "string") && Array.isArray(p.targets) &&
      p.targets.every((t) => t && typeof t.id === "string" && typeof t.enabled === "boolean" && typeof t.revision === "string"));
  } catch { return []; }
}
export function storeProfiles(project: string, data: Profile[]) {
  localStorage.setItem(key(project), JSON.stringify(data));
}

export function sessionItems(raw: Item[], project: string) {
  return raw.filter((i) => i.source !== "desktop" && (i.meta.Project ? inScope(i.meta.Project, project) :
    i.scope !== "local" && i.scope !== "project"));
}

export function editable(i: Item, project: string) {
  if (i.kind !== "plugin" || i.source !== "marketplace" || typeof i.enabled !== "boolean" || i.readOnly) return false;
  return project ? !!i.meta.Project && projectKey(i.meta.Project) === projectKey(project) && (i.scope === "project" || i.scope === "local")
    : !i.meta.Project && i.scope === "user";
}

export function target(i: Item): Target {
  return { id: i.id, enabled: i.enabled === true, revision: JSON.stringify([i.path, i.scope, projectKey(i.meta.Project), i.origin, i.version]) };
}
export function estimate(items: Item[], targets: Target[], keep: string[], project: string) {
  const desired = new Map(targets.map((t) => [t.id, t]));
  const requests: ActionRequest[] = [];
  const protectedIds = new Set(keep);
  const missing = new Set(desired.keys());
  let before = 0, after = 0, unknown = 0, projectedUnknown = 0, global = 0, local = 0;
  const rows = items.map((item) => {
    const current = target(item);
    const draft = desired.get(item.id);
    const editableHere = editable(item, project);
    if (draft && current.revision === draft.revision && editableHere) missing.delete(item.id);
    const on = item.enabled !== false;
    const locked = !editableHere || protectedIds.has(item.id);
    const next = !locked && draft && draft.revision === current.revision ? draft.enabled : on;
    const cost = item.cost?.total;
    if (on) {
      before += cost ?? 0;
      if (cost == null) unknown++;
      if (item.meta.Project) local += cost ?? 0;
      else global += cost ?? 0;
    }
    if (next) {
      after += cost ?? 0;
      if (cost == null) projectedUnknown++;
    }
    if (next !== on) requests.push({ itemId: item.id, action: next ? "enable" : "disable", expectedEnabled: on });
    return { item, draft, on, next, locked, editableHere };
  });
  return { before, after, global, local, unknown, projectedUnknown, rows, requests, missing: [...missing] };
}

export function sameScan(before: Item[], after: Item[]) {
  const signature = (items: Item[]) => JSON.stringify(items.map((i) => JSON.stringify([target(i), i.enabled, i.source, i.cost, i.children])).sort());
  return signature(before) === signature(after);
}

export function undoable(receipt: Receipt | undefined, jobs: Record<number, Job>, items: Item[], project: string) {
  if (!receipt) return [];
  const requests: ActionRequest[] = [];
  for (const old of receipt.before) {
    const job = jobs[receipt.submitted[old.id]];
    if (job?.itemId !== old.id || job.state !== "success" || job.action !== (old.enabled ? "disable" : "enable")) continue;
    const item = items.find((i) => i.id === old.id);
    if (!item || !editable(item, project) || target(item).revision !== old.revision || item.enabled === old.enabled ||
      Object.values(jobs).some((j) => j.itemId === old.id && j.jobId > job.jobId && j.state !== "failed" && j.state !== "cancelled")) continue;
    requests.push({ itemId: old.id, action: old.enabled ? "enable" : "disable", expectedEnabled: !old.enabled });
  }
  return requests;
}
