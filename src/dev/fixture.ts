import type { Agent, Binding, Inventory, Item } from "../types";

// Browser tests use no machine data. The first ten changes contain one error and one flag.
export function fixtureItems(scenario: string): Item[] {
  if (scenario === "codex-only" || scenario === "cursor-only") return [];
  const names = ["atlas-engineering-workflows", "branch-audit", "changelog", "docs", "editor", "format", "graphs", "icons", "lint", "metrics", "notes", "release"];
  const base: Item = {
    id: "", kind: "skill", name: "", source: "skillsCli", description: "Review project changes and prepare a concise summary.",
    version: "1.2.0", latest: "1.3.0", status: "updateAvailable", statusDetail: null, scope: "global", enabled: null,
    path: null, repoUrl: null, origin: "example/skills", installedAt: "2024-01-01", updatedAt: null,
    children: [], notes: [], meta: { "Links to": "~/.agents/skills/example" }, dataBytes: null, isMod: false, byAnthropic: false,
    cost: { total: 60, parts: [] }, issues: [], upstream: null,
  };
  if (scenario === "bulk-review") names.push(...Array.from({ length: 22 }, (_, i) => "skill-" + (i + 13)));
  const updates = names.map((name) => ({ ...base, name, id: scenario === "upgrade" && name === "docs" ? "skill:docs" : name }));
  const plugin = updates[0];
  const parts = ["review-branch", "prepare-release", "audit-tests"].map((name, i) =>
    ({ name: plugin.name + ":" + name, tokens: 300 - i * 60, kind: "skill" as const }));
  Object.assign(plugin, { kind: "plugin", source: "marketplace", scope: "user", enabled: true, cost: { total: 720, parts },
    children: [{ name: "palette", kind: "skill", description: base.description }, { name: "plugin-notes", kind: "mcp", description: null }] });
  const failed: Item = { ...base, name: "offline", id: "offline", status: "error", latest: null, statusDetail: "Network unavailable" };
  if (scenario === "failed") return [failed];
  return [
    ...(scenario === "desktop" ? [{ ...plugin, id: "desktop-plugin", name: "desktop-tools", source: "desktop" as const, enabled: false }] : []),
    ...(scenario === "profiles" ? [
      { ...plugin, id: "team", name: "team-tools", scope: "project", meta: { Project: "alpha" } },
      { ...plugin, id: "managed", name: "managed-tools", source: "synced" as const, cost: null },
    ] : []),
    ...updates.slice(0, scenario === "mixed" ? 1 : updates.length), failed,
    { ...base, name: "manual", id: "manual", source: "local" },
    { ...base, name: "palette", id: "palette", source: "local", status: "untracked", latest: null },
    { ...base, name: "theme", id: "theme", source: "local", status: "untracked", latest: null },
    ...["alpha", "beta"].map((project) => ({ ...base, id: project, name: project + "-tools", source: "project" as const,
      scope: "project", meta: { Project: project }, status: "untracked" as const, latest: null })),
  ];
}

export function fixtureInventory(scenario: string | null, excluded: Agent[] = []): Inventory | undefined {
  if (!scenario || !["agents", "desktop", "codex-only", "cursor-only", "upgrade"].includes(scenario)) return;
  const detected: Agent[] = scenario === "codex-only" ? ["codex"] : scenario === "cursor-only" ? ["cursor"] : ["claude", "codex", "cursor"];
  const binding = (agent: Agent, path: string, project: string | null = null, disabled = false): Binding => ({
    agent, path, project, client: agent === "claude" ? "code" : agent,
    incomplete: agent === "codex" && scenario === "desktop" && (path.endsWith("/api-only") ||
      (path.endsWith("/docs") && new URLSearchParams(location.search).has("missing-fields"))),
    itemId: agent === "claude" ? (scenario === "upgrade" ? "skill:docs" : "docs") : null, origin: path.includes(".agents/") ? "shared" : "native",
    observation: { at: Date.now(), result: disabled ? "disabled" : "found", coverage: "disk" },
  });
  const entry = (name: string, bindings: Binding[]) => ({
    id: bindings[0].path, name, description: "Prepare documentation for the project.", version: "1.2.0",
    bindings: bindings.filter((b) => detected.includes(b.agent) && !excluded.includes(b.agent)),
  });
  return {
    desktop: scenario === "desktop" && !excluded.includes("claude"),
    detected, diagnostics: detected.includes("cursor") && !excluded.includes("cursor") ? [{ agent: "cursor", issue: "unresolved", path: "~/.cursor/skills/missing" }] : [],
    installations: [
      entry("docs", [binding("claude", "~/.claude/skills/docs"), binding("codex", "~/.agents/skills/docs"), binding("cursor", "~/.agents/skills/docs")]),
      entry("docs", [binding("cursor", "~/.cursor/skills/docs")]),
      entry("monorepo", [binding("codex", "/work/.agents/skills/monorepo", "/work")]),
      entry("web-only", [binding("codex", "/work/web/.agents/skills/web-only", "/work/web", true)]),
      entry("api-only", [binding("codex", "/work/api/.agents/skills/api-only", "/work/api")]),
      entry("refactor", [binding("cursor", "/work/web/.cursor/skills/refactor", "/work/web")]),
    ].filter((i) => i.bindings.length),
  };
}
