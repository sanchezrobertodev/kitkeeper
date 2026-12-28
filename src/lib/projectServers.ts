import type { McpInventory, McpServer } from "../types";
import { inScope, projectKey } from "./inventory";

// Keep each configured origin. Only mark an override when a specific
// project is selected and its applicable layers are known.
export function projectServers(rows: McpServer[], selected: string, projects: McpInventory["projects"]) {
  const contexts = new Map(projects.map((p) => [projectKey(p.folder), p]));
  const context = contexts.get(projectKey(selected));
  const scoped = rows.filter((row) => !context || !row.project || ![".mcp.json", ".codex/config.toml"].includes(row.source ?? "")
    || inScope(context.root, row.project));
  const eligible = scoped.map((row): McpServer => {
    if (row.agent !== "codex" || !row.project) return row;
    const trust = (context ?? contexts.get(projectKey(row.project)))?.trusted;
    return trust === true ? row : { ...row, projectState: trust === false ? "untrusted" : "trustUnknown" };
  });
  if (!context) return eligible;
  const rank = (s: McpServer) => s.scope === "local" ? Number.MAX_SAFE_INTEGER :
    s.project ? projectKey(s.project).length : 0;
  const key = (s: McpServer) => JSON.stringify([s.agent ?? "claude", s.name]);
  const precedence = new Map<string, number>();
  for (const row of eligible) {
    if (!row.scope || row.projectState || row.source === "claude_desktop_config.json" || row.agent === "cursor") continue;
    precedence.set(key(row), Math.max(rank(row), precedence.get(key(row)) ?? 0));
  }
  return eligible.map((row): McpServer => {
    if (!row.scope || row.projectState || row.source === "claude_desktop_config.json" || row.agent === "cursor") return row;
    return rank(row) < (precedence.get(key(row)) ?? 0)
      ? { ...row, projectState: "overridden", readOnly: true } : row;
  });
}
