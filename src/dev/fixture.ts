import type { Item } from "../types";

// Browser tests use no machine data. The first ten changes contain one error and one flag.
export function fixtureItems(scenario: string): Item[] {
  const names = ["atlas-engineering-workflows", "branch-audit", "changelog", "docs", "editor", "format", "graphs", "icons", "lint", "metrics", "notes", "release"];
  const base: Item = {
    id: "", kind: "skill", name: "", source: "skillsCli", description: "Review project changes and prepare a concise summary.",
    version: "1.2.0", latest: "1.3.0", status: "updateAvailable", statusDetail: null, scope: "global", enabled: null,
    path: null, repoUrl: null, origin: "example/skills", installedAt: "2024-01-01", updatedAt: null,
    children: [], notes: [], meta: {}, dataBytes: null, isMod: false, byAnthropic: false,
    cost: { total: 60, parts: [] }, issues: [], upstream: null,
  };
  const updates = names.map((name) => ({ ...base, name, id: name }));
  const plugin = updates[0];
  const parts = ["review-branch", "prepare-release", "audit-tests"].map((name, i) =>
    ({ name: plugin.name + ":" + name, tokens: 300 - i * 60, kind: "skill" as const }));
  Object.assign(plugin, { kind: "plugin", source: "marketplace", scope: "user", enabled: true, cost: { total: 720, parts },
    children: [{ name: "palette", kind: "skill", description: base.description }] });
  const failed: Item = { ...base, name: "offline", id: "offline", status: "error", latest: null, statusDetail: "Network unavailable" };
  if (scenario === "failed") return [failed];
  return [
    ...updates.slice(0, scenario === "mixed" ? 1 : 12), failed,
    { ...base, name: "manual", id: "manual", source: "local" },
    { ...base, name: "palette", id: "palette", source: "local", status: "untracked", latest: null },
    { ...base, name: "theme", id: "theme", source: "local", status: "untracked", latest: null },
    ...["alpha", "beta"].map((project) => ({ ...base, id: project, name: project + "-tools", source: "project" as const,
      scope: "project", meta: { Project: project }, status: "untracked" as const, latest: null })),
  ];
}
