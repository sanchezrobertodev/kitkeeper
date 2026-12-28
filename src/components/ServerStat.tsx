import { Server } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../api";
import { useT } from "../i18n";
import { useStore } from "../store";
import type { McpServer } from "../types";
import { configuredServers, rowKey, useServerScope } from "./McpServers";
import { Stat, spinner } from "./OverviewTiles";

// Read local files only. Overview must not start checks or overwrite results from the MCP page.
export function useServerInventory() {
  const { settings, visible } = useServerScope();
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
  return Array.isArray(rows) ? configuredServers(rows, raw).filter(visible) : rows;
}

export function openMcp() {
  const store = useStore.getState();
  store.setMcpQuery("");
  store.setScreen("mcp");
}

export function InventoryStat() {
  const servers = useServerInventory();
  return <ServerStat servers={servers} />;
}

/** Checks annotate known entries. A CLI report may also contain connectors or extra plugin servers. */
export function ServerStat({ servers }: { servers: ReturnType<typeof useServerInventory> }) {
  const t = useT();
  const agent = useStore((s) => s.scope.agent);
  const report = useStore((s) => s.mcp);
  const checks = useStore((s) => s.mcpIndividual);
  const previous = useStore((s) => s.mcpConfigured);
  const checking = useStore((s) => s.mcpBusy);
  const reported = new Map(report?.servers.filter((s) => !s.claudeAi).map((s) => [rowKey(s), s]));
  const prior = new Map(previous?.map((s) => [rowKey(s), s]));
  const connectors = agent === "claude" || agent === "all" ? report?.servers.filter((s) => s.claudeAi).length : undefined;
  let connected = 0, problems = 0, unchecked = 0, disabled = 0;
  if (Array.isArray(servers)) for (const server of servers) {
    const id = rowKey(server);
    const matches = (s?: McpServer): s is McpServer => !!s && (!!server.plugin ||
      (s.target === server.target && s.transport === server.transport));
    const batch = reported.get(id);
    const individual = matches(prior.get(id)) ? checks[id] : undefined;
    const state = individual?.state ?? (matches(batch) ? batch.state : server.state);
    if (server.disabled) disabled++;
    else if (state === "connected") connected++;
    else if (state === "checking") unchecked++;
    else problems++;
  }
  const testable = agent === "claude" || agent === "codex" || agent === "all";
  const health = [
    checking && testable && t("mcp.checking"),
    problems > 0 && <span key="problems" className="text-warn">{t("mcp.problems")} · {problems}</span>,
    connected > 0 && `${t("mcp.state.connected")} · ${connected}`,
    unchecked > 0 && (!checking || !testable) &&
      t(testable ? "mcp.notChecked" : "overview.configOnly") + (connected + problems + disabled ? " · " + unchecked : ""),
    disabled > 0 && `${t("mcp.off")} · ${disabled}`,
    connectors != null && connectors > 0 && `${t("overview.accountConnectors")} · ${connectors}`,
  ].filter(Boolean);
  return <Stat title={t("overview.mcp")} icon={Server}
    value={servers === null ? spinner : servers === "error" ? "–" : servers.length}
    label={servers === null ? t("detail.loading") : servers === "error" ? t("overview.configError") : t("overview.configured")}
    detail={health.length > 0 && health.map((line, i) => <span key={i} className="block">{line}</span>)}
    onOpen={openMcp} />;
}
