import { CircleAlert, Library, Link2, PowerOff, Puzzle, ScrollText, Server } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../api";
import { type TKey, useT } from "../i18n";
import { countBy } from "../lib/filter";
import { sourceLabel } from "../lib/format";
import { clients } from "../lib/inventory";
import { useStore } from "../store";
import type { McpServer } from "../types";
import { AgentIcon } from "./AgentIcon";
import { AgentCounts, RowAgents, useAgentFindings } from "./Agents";
import { clientOf, configuredServers, rowKey, scopeText } from "./McpServers";
import { Big, Stat, Tile, spinner } from "./OverviewTiles";
import { Button, KindIcon } from "./ui";

// Read local files only. Overview must not start checks or overwrite results from the MCP page.
function useServerInventory() {
  const scope = useStore((s) => s.scope);
  const settings = useStore((s) => s.settings);
  const scanned = useStore((s) => s.scannedAt);
  const raw = useStore((s) => s.raw);
  const [rows, setRows] = useState<McpServer[] | "error" | null>(null);
  useEffect(() => {
    let current = true;
    setRows(null);
    api.mcpConfigured().then(
      (servers) => { if (current) setRows(servers); },
      () => { if (current) setRows("error"); },
    );
    return () => { current = false; };
  }, [settings, scanned]);
  return Array.isArray(rows) ? configuredServers(rows, raw, scope, settings) : rows;
}

export function AgentOverview() {
  const t = useT();
  const { items, scope, shared, issues, diagnostics } = useAgentFindings();
  const browse = useStore((s) => s.browse);
  const reveal = useStore((s) => s.reveal);
  const change = useStore((s) => s.setScope);
  const setScreen = useStore((s) => s.setScreen);
  const scanning = useStore((s) => s.busy === "scanning");
  const servers = useServerInventory();
  const openMcp = () => {
    useStore.getState().setMcpQuery("");
    setScreen("mcp");
  };
  const skills = items.filter((i) => i.kind === "skill").length;
  const disabled = items.filter((i) => i.diskState === "disabled").length;
  const sources = [...countBy(items, (i) => i.source)].sort((a, b) => b[1] - a[1]);
  const review = issues.size + diagnostics.length;
  const empty = t(scanning ? "overview.scanning" : "agents.empty");
  const reviewLabel = review ? t("overview.findings") : items.length ? t("agents.clear") : empty;
  const reasons = new Map<TKey, number>();
  const addReason = (key: TKey) => reasons.set(key, (reasons.get(key) ?? 0) + 1);
  for (const flags of issues.values()) flags.forEach(addReason);
  for (const d of diagnostics) addReason(`agents.${d.issue}`);
  const serverInfo = servers === null ? t("detail.loading") : servers === "error" ? t("overview.configError") : t("overview.configured");

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">
      <AgentCounts />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3">
        <Stat title={t("filters.skills")} icon={ScrollText} value={skills}
          label={t(scope.agent === "desktop" ? "overview.codeSkills" : "overview.localSkills")}
          onOpen={skills ? () => browse({ kinds: ["skill"] }) : undefined} />
        {scope.agent === "desktop" ? (
          <Stat title={t("filters.plugins")} icon={Puzzle} value={items.length - skills}
            label={clients.desktop} onOpen={items.length > skills ? () => browse({ kinds: ["plugin"] }) : undefined} />
        ) : (
          <Stat title={t("mcp.off")} icon={PowerOff} value={disabled}
            label={t("agents.disabled")} onOpen={disabled ? () => browse({ statuses: ["disabled"] }) : undefined} />
        )}
        <Stat title={t("agents.shared")} icon={Link2} value={shared.length} label={t("overview.shared")}
          onOpen={shared.length && scope.filter !== "copies" ? () => {
            change({ filter: "shared" });
            browse({});
          } : undefined} />
        <Stat title={t("overview.mcp")} icon={Server} value={servers === null ? spinner : servers === "error" ? "–" : servers.length}
          label={serverInfo} onOpen={openMcp} />
        <Stat title={t("agents.review")} icon={CircleAlert} value={review} tone={review ? "text-warn" : undefined}
          label={reviewLabel} onOpen={() => setScreen("cleanup")} />
      </div>

      <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(340px,1fr))] gap-3">
        <Tile title={t("rail.library")} icon={Library} actions={
          <Button size="sm" onClick={() => browse({})}>{t("overview.openLibrary")}{items.length > 5 && ` (${items.length})`}</Button>
        }>
          <Big value={items.length} label={t("overview.bySource")} />
          {!items.length && <p className="mt-4 text-sm text-muted">{empty}</p>}
          <div className="mt-3">
            {sources.map(([source, count]) => (
              <button key={source} type="button" onClick={() => browse({ sources: [source] })}
                className="grid w-full grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] items-center gap-3 rounded-md px-1.5 py-1.5 text-left text-xs hover:bg-surface-hover">
                <span>{sourceLabel[source]}</span>
                <span aria-hidden className="h-2.5 rounded bg-border/50">
                  <span className="block h-full min-w-0.5 rounded bg-accent" style={{ width: `${100 * count / items.length}%` }} />
                </span>
                <span className="w-8 text-right font-mono text-muted tabular-nums">{count}</span>
              </button>
            ))}
          </div>
          <div className="mt-4 border-t border-border pt-2 empty:hidden">
            {items.slice(0, 5).map((item) => (
              <button type="button" key={item.id} onClick={() => reveal(item.id)}
                className="flex w-full items-center gap-2 rounded-md px-1.5 py-2 text-left text-[13px] hover:bg-surface-hover">
                <KindIcon kind={item.kind} className="size-4" />
                <span className="min-w-0 flex-1 truncate" title={item.path ?? item.name}>{item.name}</span>
                <span className="max-w-[32%] truncate text-xs text-muted" title={item.meta.Project}>{item.meta.Project || t("agents.global")}</span>
                <RowAgents item={item} compact />
              </button>
            ))}
          </div>
        </Tile>
        <div className="flex min-w-0 flex-col gap-3">
          <Tile title={t("overview.health")} icon={CircleAlert} actions={
            <Button size="sm" onClick={() => setScreen("cleanup")}>{t("rail.cleanup")}</Button>
          }>
            {!review && <p className="text-sm text-muted">{reviewLabel}</p>}
            {[...reasons].map(([key, count]) => (
              <div key={key} className="flex justify-between gap-3 py-1.5 text-[13px]">
                <span>{t(key)}</span><span className="font-mono text-warn tabular-nums">{count}</span>
              </div>
            ))}
          </Tile>
          <Tile title={t("overview.mcp")} icon={Server} className="flex-1" actions={
            <Button size="sm" onClick={openMcp}>{t("overview.openMcp")}{Array.isArray(servers) && servers.length > 5 && ` (${servers.length})`}</Button>
          }>
            {!Array.isArray(servers) ? <p className="text-sm text-muted">{serverInfo}</p> :
              !servers.length ? <p className="text-sm text-muted">{t("mcp.noConfig")}</p> :
              servers.slice(0, 5).map((server) => (
                <div key={rowKey(server)} className="flex items-center gap-2 py-1.5 text-[13px]">
                  <AgentIcon agent={clientOf(server)} />
                  <span className="min-w-0 flex-1 truncate" title={server.name}>{server.name}</span>
                  <span className="max-w-[55%] truncate text-xs text-muted">
                    {clients[clientOf(server)]} · {server.disabled ? t("mcp.off") : server.plugin || scopeText(server)}
                  </span>
                </div>
              ))}
          </Tile>
        </div>
      </div>
      <p className="mt-3 text-xs text-muted">{t("agents.metrics")}</p>
    </div>
  );
}
