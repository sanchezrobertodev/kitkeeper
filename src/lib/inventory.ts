import type { Agent, Binding, DiskState, Inventory, Item, Installation, Settings } from "../types";

const deferredKey = "kitkeeper.deferred.v1";
function deferrals(): Record<string, { version: string; until: number }> {
  try { return JSON.parse(localStorage.getItem(deferredKey) || "{}") ?? {}; } catch { return {}; }
}

export function setDeferral(item?: Item, days?: number) {
  const saved = deferrals();
  if (!item) localStorage.removeItem(deferredKey);
  else if (item.latest) {
    saved[item.id] = { version: item.latest, until: days ? Date.now() + days * 86400000 : 0 };
    localStorage.setItem(deferredKey, JSON.stringify(saved));
  }
}

export type Client = Agent | "desktop" | "all";
export type Scope = { agent: Client; project: string; filter: "any" | "shared" | "copies" };
export const initialScope: Scope = { agent: "claude", project: "*", filter: "any" };
export const clients = { claude: "Claude Code", codex: "Codex", cursor: "Cursor", desktop: "Claude Desktop" };

export function choices(raw: Item[], inventory: Inventory | undefined, settings: Settings): Client[] {
  const detected = inventory?.detected ?? ["claude"];
  const enabled: Client[] = detected.filter((a) => !settings.excludedAgents?.includes(a));
  if (!settings.excludedAgents?.includes("claude") && (inventory?.desktop || raw.some((i) => i.source === "desktop"))) enabled.push("desktop");
  if (enabled.length > 1) enabled.push("all");
  return enabled;
}

export function projects(raw: Item[], inventory: Inventory | undefined, settings: Settings) {
  return [...new Set([...settings.projects, ...raw.map((i) => i.meta.Project),
    ...(inventory?.installations.flatMap((i) => i.bindings.map((b) => b.project)) ?? [])].filter((p): p is string => !!p))].sort();
}

export function projectKey(path: string) {
  if (!path) return "";
  // Claude stores slash-separated Windows paths. Compare both forms using Windows casing.
  const windows = /^(?:[a-z]:[\\/]|[\\/]{2})/i.test(path);
  const value = windows ? path.replace(/\\/g, "/").replace(/^\/\/\?\/UNC\//i, "//").replace(/^\/\/\?\//, "").toLowerCase() : path;
  return value.replace(/\/+$/, "") + "/";
}

export function inScope(folder: string | null | undefined, project: string) {
  if (!folder || project === "*") return true;
  return !!project && projectKey(project).startsWith(projectKey(folder));
}

export function activeBindings(installation: Installation, scope: Scope) {
  return installation.bindings.filter((b) => (scope.agent === "all" || b.agent === (scope.agent === "desktop" ? "claude" : scope.agent)) && inScope(b.project, scope.project));
}

export function canConfigureCodex(binding: Binding) {
  return binding.agent === "codex" && !binding.project && binding.origin !== "admin" && binding.observation.result !== "unknown";
}

function diskState(item: Item, scope: Scope): DiskState {
  if (item.enabled === false) return "disabled";
  const states = item.installation ? activeBindings(item.installation, scope).map((b) => b.observation.result) : [];
  if (states.includes("disabled") && states.some((s) => s !== "disabled")) return "mixed";
  return states.includes("found") ? "found" : states.includes("unknown") ? "unknown" : states[0] ?? "found";
}

export const agentsOf = (i?: Installation, project = "*") =>
  [...new Set(i?.bindings.filter((b) => inScope(b.project, project)).map((b) => b.agent) ?? [])];

export function itemClients(item: Item, project: string): (keyof typeof clients)[] {
  const links = agentsOf(item.installation, project);
  if (!links.length) links.push("claude");
  if (item.source === "desktop") return ["desktop"];
  return item.desktopCode && links.includes("claude") ? [...links, "desktop"] : links;
}

function readOnlyItem(installation: Installation, binding: Binding): Item {
  const { name, description, version } = installation;
  return {
    id: "installation:" + installation.id, name, description, version, installation, readOnly: true,
    kind: "skill", source: binding.project ? "project" : "local", path: binding.path, origin: binding.origin,
    scope: binding.project ? "project" : "global", meta: binding.project ? { Project: binding.project } : {},
    status: "untracked", enabled: null, latest: null, statusDetail: null, repoUrl: null, installedAt: null,
    updatedAt: null, children: [], notes: [], dataBytes: null, isMod: false, byAnthropic: false, cost: null, issues: [], upstream: null,
  };
}

// Keep Claude IDs for its jobs, favorites and verdicts. Foreign paths never become action IDs.
export function projectInventory(raw: Item[], inventory: Inventory | undefined, scope: Scope) {
  const desktop = inventory?.desktop || raw.some((i) => i.source === "desktop");
  const installs = inventory?.installations ?? [];
  const byRaw = new Map(raw.map((i) => [i.id, i]));
  const byId = new Map<string, Installation>();
  const copies = new Map<string, number>();
  for (const install of installs) {
    for (const b of install.bindings) if (b.itemId) byId.set(b.itemId, install);
    if (install.bindings.some((b) => inScope(b.project, scope.project))) copies.set(install.name, (copies.get(install.name) ?? 0) + 1);
  }
  const rows: Item[] = [];
  const saved = deferrals();
  for (const i of raw) {
    if (!inScope(i.meta.Project, scope.project)) continue;
    const agent = i.source === "desktop" ? "desktop" : "claude";
    const desktopCode = desktop && i.kind === "skill" && agent === "claude";
    if (scope.agent !== agent && scope.agent !== "all" && !(scope.agent === "desktop" && desktopCode)) continue;
    const installation = byId.get(i.id);
    if (scope.agent === "all" && installation) continue;
    const d = saved[i.id];
    const deferred = !!(d && d.version === i.latest && (!d.until || d.until > Date.now()));
    rows.push({ ...i, desktopCode, cost: scope.agent === "claude" ? i.cost : null, deferred, installation,
      readOnly: scope.agent !== "claude" || (i.kind === "skill" && i.source === "synced") });
  }
  if (scope.agent !== "claude" && scope.agent !== "desktop") {
    for (const install of installs) {
      const bindings = activeBindings(install, scope);
      const [binding] = bindings;
      if (binding) {
        const original = binding.itemId && byRaw.get(binding.itemId);
        const issues = original ? [...original.issues] : [];
        if (bindings.some((b) => b.agent === "codex" && b.incomplete)) {
          issues.push({ code: "codex-metadata", message: "Codex requires name and description in SKILL.md." });
        }
        rows.push({ ...readOnlyItem(install, binding), desktopCode: desktop, issues,
          cursorIncomplete: bindings.some((b) => b.agent === "cursor" && b.incomplete),
          updatedAt: original ? original.updatedAt : null, installedAt: original ? original.installedAt : null });
      }
    }
  }
  if (scope.agent !== "claude") {
    for (const row of rows) row.diskState = diskState(row, scope);
  }
  if (scope.filter === "shared") return rows.filter((i) => itemClients(i, scope.project).length > 1);
  if (scope.filter === "copies") return rows.filter((i) => i.installation && (copies.get(i.name) ?? 0) > 1);
  return rows;
}

export function scanView(raw: Item[], inventory: Inventory | undefined, scope: Scope, settings: Settings) {
  const agents = choices(raw, inventory, settings);
  const agent = agents.includes(scope.agent) ? scope.agent : agents[0] ?? "all";
  const project = !scope.project || projects(raw, inventory, settings).includes(scope.project) ? scope.project : "*";
  const next = { ...scope, agent, project };
  return { raw, inventory, scope: next, items: projectInventory(raw, inventory, next) };
}
