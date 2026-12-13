import { projectKey } from "./inventory";
import type { Agent, Inventory, Item, Settings, ActionRequest } from "../types";

export const agents: Agent[] = ["claude", "codex", "cursor"];
type Entry = {
  agent: Agent;
  kind: "plugin" | "skill";
  name: string;
  source: string;
  origin: string | null;
  version: string | null;
  scope: string;
  project: string | null;
  enabled: boolean | null;
};
export type Setup = { format: "kitkeeper"; version: 1; excluded: Agent[]; entries: Entry[] };
const slug = (s: unknown): s is string => typeof s === "string" && /^[a-zA-Z0-9][\w.-]{0,95}$/.test(s);
const originOf = (s: string | null) => s && s.split("/").length <= 2 && s.split("/").every(slug) ? s : null;
const release = (s: string | null) => s && /^(?:v?\d+(?:\.\d+){0,4}(?:-\w{1,16})?|#?[a-f\d]{7,40})$/i.test(s) ? s : null;
const sources = ["marketplace", "synced", "skillsCli", "local", "project", "native", "shared", "compat", "admin"];
const scopes = ["global", "project", "user", "local", "managed"];
const projectLabel = (s: string) => /^project-[1-9]\d{0,4}$/.test(s);

export function setup(raw: Item[], inventory: Inventory | undefined, settings: Settings) {
  const projects: string[] = [];
  function label(path: string | null | undefined) {
    if (!path) return null;
    if (!projects.includes(path)) projects.push(path);
    return "project-" + (projects.indexOf(path) + 1);
  }
  const entries: Entry[] = [];
  const local: (Item | undefined)[] = [];
  for (const i of raw) {
    if (i.source === "desktop" || !slug(i.name)) continue;
    entries.push({ agent: "claude", kind: i.kind, name: i.name, source: i.source,
      origin: originOf(i.origin), version: release(i.version), project: label(i.meta.Project),
      scope: i.scope && scopes.includes(i.scope) ? i.scope : "global", enabled: i.enabled });
    local.push(i);
  }
  for (const i of inventory?.installations ?? []) {
    if (!slug(i.name)) continue;
    for (const b of i.bindings) {
      if (b.agent === "claude") continue;
      entries.push({ agent: b.agent, kind: "skill", name: i.name, source: b.origin, origin: null, version: release(i.version),
        project: label(b.project), scope: b.project ? "project" : "global",
        enabled: b.agent === "codex" && b.observation.result !== "unknown" ? b.observation.result !== "disabled" : null });
      local.push(undefined);
    }
  }
  const manifest: Setup = { format: "kitkeeper", version: 1, excluded: agents.filter((a) => settings.excludedAgents?.includes(a)), entries };
  return { manifest, local, projects };
}

export function parseSetup(text: string): Setup {
  if (text.length > 2_000_000) throw Error();
  const data: Setup = JSON.parse(text);
  if (data.format !== "kitkeeper" || data.version !== 1 || !Array.isArray(data.excluded) || !Array.isArray(data.entries)
    || data.entries.length > 10000 || data.excluded.some((a) => !agents.includes(a)) || data.entries.some((e) =>
      !agents.includes(e.agent) || !["skill", "plugin"].includes(e.kind) || !slug(e.name) || !sources.includes(e.source) ||
      !scopes.includes(e.scope) || (e.origin !== null && (!e.origin || e.origin !== originOf(e.origin))) ||
      (e.version !== null && (!e.version || e.version !== release(e.version))) ||
      (e.project !== null && (typeof e.project !== "string" || !projectLabel(e.project))) ||
      (e.enabled !== null && typeof e.enabled !== "boolean"))) throw Error();
  return data;
}

export function compareSetup(incoming: Setup, current: ReturnType<typeof setup>, mapping: Record<string, string>) {
  const key = (e: Entry, project: string | null) => JSON.stringify([e.agent, e.kind, e.name, e.source, e.origin, e.scope, project ? projectKey(project) : project]);
  const index = new Map<string, number[]>();
  current.manifest.entries.forEach((e, i) => {
    const k = key(e, e.project ? current.projects[Number(e.project.slice(8)) - 1] : null);
    index.set(k, [...(index.get(k) ?? []), i]);
  });
  const keys = incoming.entries.map((e) => key(e, e.project ? mapping[e.project] || "" : null));
  const seen = new Set<string>(), duplicates = new Set<string>();
  for (const k of keys) { if (seen.has(k)) duplicates.add(k); seen.add(k); }
  const requests: ActionRequest[] = [];
  const changes = incoming.entries.map((e, n) => {
    const matches = index.get(keys[n]);
    if (e.project && !mapping[e.project]) return "skip";
    if (!matches || matches.length !== 1 || duplicates.has(keys[n])) return "manual";
    const i = matches[0], local = current.manifest.entries[i], item = current.local[i];
    if (local.version !== e.version) return "manual";
    if (local.enabled === e.enabled) return "match";
    if (!item || !e.origin || !e.version || e.kind !== "plugin" || e.source !== "marketplace" ||
        e.enabled === null || item.enabled === null || (e.project ? !["project","local"].includes(e.scope) : e.scope !== "user")) return "manual";
    requests.push({ itemId: item.id, expectedEnabled: item.enabled, action: e.enabled ? "enable" : "disable" });
    return e.enabled ? "enable" : "disable";
  });
  return { changes, requests };
}
