import { AgentIcon } from "./AgentIcon";
import {
  Check,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleHelp,
  Clock,
  Cloud,
  Copy,
  Ellipsis,
  Globe,
  KeyRound,
  ListFilter,
  LoaderCircle,
  PowerOff,
  Puzzle,
  RefreshCw,
  Search,
  Server,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { type ReactNode, useDeferredValue, useEffect, useState } from "react";
import { api, errorText } from "../api";
import { t, type TKey, useT } from "../i18n";
import { cx } from "../lib/cx";
import { canToggle, relativeTime } from "../lib/format";
import { clients, inScope } from "../lib/inventory";
import { projectServers } from "../lib/projectServers";
import { useStore } from "../store";
import type { Item, McpInventory, McpScope, McpServer, McpState } from "../types";
import { Menu } from "./ContextMenu";
import { Group, toggle } from "./FilterSidebar";
import { Button, card, IconButton, Modal } from "./ui";

/** The name `claude mcp list` shows, which `claude mcp get` and `login` take. */
const fullName = (s: McpServer) => (s.plugin ? `plugin:${s.plugin}:${s.name}` : s.claudeAi ? `claude.ai ${s.name}` : s.name);
export const clientOf = (s: McpServer) => s.source === "claude_desktop_config.json" || s.source === "desktop-plugin"
  ? "desktop" : s.agent ?? "claude";

/** Servers you added can share a name across scopes and folders. */
export const rowKey = (s: McpServer) => JSON.stringify([s.agent ?? "claude", s.appId ?? fullName(s), s.scope, s.folder, s.source ?? (s.plugin ? "plugin" : s.claudeAi ? "claude.ai" : s.scope === "project" ? ".mcp.json" : ".claude.json")]);
export const sameServer = (a: McpServer, b: McpServer) => rowKey(a) === rowKey(b);
/** The name its tools carry in transcripts (`mcp__<name>__tool`); connectors' don't match what the list shows. */
export const usageKey = (s: McpServer) => (s.claudeAi || clientOf(s) !== "claude" ? null : (s.plugin ? `plugin_${s.plugin}_${s.name}` : s.name).replace(/[^A-Za-z0-9_-]/g, "_"));
export const loginCommand = (s: McpServer) => {
  const name = fullName(s);
  return `claude mcp login ${/\s/.test(name) ? `"${name}"` : name}`;
};
const recheckable: McpState[] = ["checking", "connected", "failed", "needsAuth", "notConfigured", "unknown"];
const isConnector = (s: McpServer) => s.claudeAi || !!s.appId;
export const isInactive = (s: McpServer) => !!s.disabled || !!s.projectState || s.state === "disabled" || s.state === "rejected";
export const isProblem = (s: McpServer) => !isInactive(s) && !["connected", "available", "checking"].includes(s.state);
type Status = McpState | NonNullable<McpServer["projectState"]>;
const statusOf = (s: McpServer): Status => s.projectState ?? (s.disabled ? "disabled" : s.state);

const sources = {
  local: { label: "integrations.local", icon: Server },
  remote: { label: "integrations.remote", icon: Globe },
  connector: { label: "integrations.connectors", icon: Cloud },
  plugin: { label: "integrations.plugin", icon: Puzzle },
} as const;
type Source = keyof typeof sources;
const sourceOf = (s: McpServer): Source =>
  isConnector(s) ? "connector" : s.plugin ? "plugin" : s.transport ? "remote" : "local";
const scopes: McpScope[] = ["user", "local", "project"];
/** `~/Dev/app` → "app"; the home folder by name. */
export const folderName = (f: string) => (f === "~" ? t("mcp.homeFolder") : (f.split("/").filter(Boolean).pop() ?? f));
export const scopeText = (s: McpServer) =>
  !s.scope ? null : s.folder ? t("mcp.inFolder", { scope: t(`mcp.scope.${s.scope}`), folder: folderName(s.folder) }) : t(`mcp.scope.${s.scope}`);
/** A plugin's installs that apply in the home folder, where the check runs: not those of one project, which may be elsewhere. */
const homeInstalls = (items: Item[], s: McpServer) =>
  s.plugin ? items.filter((i) => i.kind === "plugin" && (i.source === "desktop") === (clientOf(s) === "desktop") && i.name === s.plugin && !i.meta.Project) : [];
/** The enabled plugin item a server comes from; none when only a project's install has that name, so no action hits the wrong one. */
export const pluginItem = (items: Item[], s: McpServer) => homeInstalls(items, s).find((i) => i.enabled !== false);

export function useServerScope() {
  const scope = useStore((s) => s.scope);
  const settings = useStore((s) => s.settings);
  const visible = (server: McpServer) => {
    const agent = clientOf(server);
    const sharedConfig = scope.agent === "desktop" && agent === "claude" && !!server.scope;
    return !settings.excludedAgents?.includes(server.agent ?? "claude") &&
      (scope.agent === "all" || scope.agent === agent || sharedConfig) &&
      inScope(server.project ?? server.folder, scope.project);
  };
  return { scope, settings, visible };
}

/** Passive inventory shared by Overview and MCP. Skill storage filters never apply to servers. */
export function configuredServers(configured: McpServer[], items: Item[]) {
  const plugins = items
    .filter((i) => i.kind === "plugin" && i.enabled && (i.scope === "user" || i.source === "desktop") && !i.meta.Project)
    .flatMap((i) => i.children
      .filter((c) => c.kind === "mcp")
      .map((c): McpServer => ({
        source: i.source === "desktop" ? "desktop-plugin" : "plugin",
        plugin: i.name, claudeAi: false, name: c.name, target: null, transport: null,
        state: "checking", reason: null, scope: null, folder: null,
      })));
  return [...configured, ...plugins];
}

/** Copies `text`, and says so for a moment. */
export function CopyButton({ text, label, name }: { text: string; label: string; name: string }) {
  const t = useT();
  const [done, setDone] = useState<"copied" | "failed" | null>(null);
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => setDone("copied"),
      () => setDone("failed"),
    ).finally(() => setTimeout(() => setDone(null), 1500));
  return (
    <Button size="sm" onClick={() => void copy()} aria-label={t("mcp.copyLogin", { name })} title={done === "failed" ? t("detail.copyFailed") : undefined}>
      {done === "copied" ? <Check aria-hidden className="size-3.5" /> : <Copy aria-hidden className="size-3.5" />}
      {done === "copied" ? t("detail.copied") : done === "failed" ? t("detail.copyFailed") : label}
    </Button>
  );
}

function reveal(id: string) {
  const store = useStore.getState();
  if (store.scope.filter !== "any") store.setScope({ filter: "any" });
  store.reveal(id);
}

const personalCodex = (s: McpServer) => s.agent === "codex" && !s.disabled && s.scope === "user" && !s.folder;

/** Only display fields from the sanitized inventory. Opening this never runs a CLI. */
function ServerDetails({ server: s }: { server: McpServer }) {
  const t = useT();
  const scope = useStore((st) => st.scope.agent);
  const agent = clientOf(s);
  const testable = !isInactive(s) && (personalCodex(s) ||
    (agent === "claude" && !s.readOnly && recheckable.includes(s.state)));
  if (isConnector(s) || (scope === "claude" && testable)) return null;

  const origin = [clients[agent], s.plugin ? t("mcp.plugin", { name: s.plugin }) : s.source,
    s.scope && t(`mcp.scope.${s.scope}`), s.project ?? s.folder].filter(Boolean).join(" · ");
  const endpoint = [s.target, s.transport?.toUpperCase()].filter(Boolean).join(" · ");
  const view = () => {
    const store = useStore.getState();
    store.setScope({ agent, filter: "any" });
    store.setMcpQuery(s.name);
    requestAnimationFrame(() => document.getElementById("toolbar-search")?.focus());
  };
  return (
    <details className="col-span-3 min-w-0 text-xs text-muted">
      <summary className="w-fit cursor-pointer rounded py-1 text-accent hover:underline"
        aria-label={[t("integrations.details"), !testable && t("integrations.configOnly"), s.name].filter(Boolean).join(" · ")}>
        {t("integrations.details")}{!testable && <span className="text-muted"> · {t("integrations.configOnly")}</span>}
      </summary>
      <div className="mt-1 space-y-1.5 rounded-lg bg-surface-2 p-3">
        <p className="break-all text-fg">{origin}</p>
        {endpoint && <p className="break-all font-mono">{endpoint}</p>}
        {testable && <div className="flex flex-wrap items-center gap-2">
          <span>{t("integrations.testVia", { action: t(agent === "codex" ? "mcp.codex" : "mcp.test"), agent: clients[agent] })}</span>
          {scope !== agent && <Button size="sm" onClick={view}>{t("integrations.view", { agent: clients[agent] })}</Button>}
        </div>}
      </div>
    </details>
  );
}

function ServerRow({ server: s, onMenu }: { server: McpServer; onMenu: ((x: number, y: number) => void) | null }) {
  const t = useT();
  const usage = useStore((st) => st.mcpUsage);
  const items = useStore((st) => st.raw);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canTest = useStore((st) => st.scope.agent === "claude" && !st.mcpBusy && !st.connectorBusy) && clientOf(s) === "claude" && !s.readOnly && !isInactive(s);
  const key = usageKey(s);
  const u = key && usage ? usage[key] : undefined;
  const used = !key || !usage ? null : u?.lastUsed ? `${t("detail.uses", { count: u.uses, uses: u.uses })} · ${t("cleanup.lastUsed", { time: relativeTime(u.lastUsed) })}` : t("detail.noUses");
  const plugin = useStore((st) => st.scope.agent === "desktop") && clientOf(s) !== "desktop" ? undefined : pluginItem(items, s);

  const checkAgain = async () => {
    setChecking(true);
    setError(null);
    try {
      const scanned = useStore.getState().scannedAt;
      const r = await api.mcpCheck(fullName(s), s.scope ?? null, s.folder ?? null);
      const { mcp, setMcp, scannedAt, connectors } = useStore.getState();
      if (scannedAt !== scanned) return;
      if (s.claudeAi) {
        // A refresh replaces every row. A concurrent check only replaces its own row.
        const rows = connectors.claude;
        if (!rows?.includes(s)) return;
        useStore.setState({ connectors: {
          ...connectors, claude: rows.map((x) => x === s ? { ...x, ...r } : x),
        } });
        return;
      }
      if (mcp) setMcp({ ...mcp, servers: mcp.servers.map((x) => (sameServer(x, s) ? { ...x, ...r } : x)) });
      // A plugin can be present only in the inventory, before any full report exists.
      useStore.setState((st) => ({ mcpIndividual: { ...st.mcpIndividual, [rowKey(s)]: r } }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setChecking(false);
    }
  };

  const hint = s.state === "pending" ? t("mcp.pendingHint") : s.state === "notConfigured" ? t("mcp.notConfiguredHint") : null;
  const next = canTest && (s.state === "needsAuth" || hint || s.reason || error || recheckable.includes(s.state));
  // A plugin's server shows its host only once checked.
  const where = [s.target, s.transport?.toUpperCase()].filter(Boolean).join(" · ");
  const kind = sources[sourceOf(s)];
  const from: ReactNode = s.appId ? t("integrations.codexApp") : s.plugin ? (
    plugin ? (
      <button type="button" onClick={() => reveal(plugin.id)} className="rounded hover:underline">
        {t("mcp.plugin", { name: s.plugin })}
      </button>
    ) : (
      t("mcp.plugin", { name: s.plugin })
    )
  ) : s.claudeAi ? (
    t("mcp.connector")
  ) : (
    <span title={s.folder && s.folder !== "~" ? s.folder : undefined}>{[t(kind.label), scopeText(s)].filter(Boolean).join(" · ")}</span>
  );
  return (
    <li
      onContextMenu={
        onMenu
          ? (e) => {
              e.preventDefault();
              onMenu(e.clientX, e.clientY);
            }
          : undefined
      }
      className="grid grid-cols-[minmax(0,1fr)_auto_2rem] items-center gap-x-3 gap-y-1.5 px-4 py-2.5"
    >
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 text-[13px] font-medium">
          <kind.icon aria-hidden className="size-3.5 shrink-0 text-muted" />
          <span className="truncate" title={s.name}>{s.name}</span>
        </p>
        <p className="truncate text-[11px] text-muted">
          <AgentIcon agent={clientOf(s)} className="mr-1 size-3.5" />
          {clients[clientOf(s)]} · {!isConnector(s) && s.source && s.source !== "desktop-plugin" && <>{s.source} · </>}{from}
          {s.readOnly && clientOf(s) === "claude" && <> · {t("mcp.fileOnly")}</>}
          {where && (
            <>
              {" · "}
              <span className="font-mono">{where}</span>
            </>
          )}
          {used && ` · ${used}`}
        </p>
      </div>
      <Chip state={statusOf(s)} />
      {onMenu ? (
        <IconButton
          label={t("menu.itemActions", { name: s.name })}
          aria-haspopup="menu"
          className="size-8"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            // The menu clamps itself into the window; this lines its right edge up with the button.
            onMenu(r.right - 192, r.bottom + 4);
          }}
        >
          <Ellipsis aria-hidden className="size-4" />
        </IconButton>
      ) : (
        <span />
      )}
      <ServerDetails server={s} />
      {next && (
        <div className="col-span-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
          {s.state === "needsAuth" && /^[\p{L}\p{N} .:_-]+$/u.test(fullName(s)) && (
            <>
              <span>{t("mcp.signIn")}</span>
              <code className="rounded-md border border-border bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] text-fg">{loginCommand(s)}</code>
              <CopyButton text={loginCommand(s)} label={t("mcp.copy")} name={s.name} />
            </>
          )}
          {hint && <span>{hint}</span>}
          {s.reason && <span>{s.reason}</span>}
          {error && <span className="text-danger">{t("mcp.checkFailed", { error })}</span>}
          {recheckable.includes(s.state) && (
            <Button size="sm" disabled={checking} onClick={() => void checkAgain()} aria-label={t("mcp.testName", { name: s.name })}>
              {checking ? <LoaderCircle aria-hidden className="size-3.5 animate-spin" /> : <RefreshCw aria-hidden className="size-3.5" />}
              {checking ? t("mcp.checking") : t("mcp.test")}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

export const mcpMeta: Record<Status, { label: TKey; icon: typeof CircleCheck; cls: string; order: number }> = {
  failed: { label: "mcp.state.failed", icon: CircleAlert, cls: "text-danger bg-danger/10 border-danger/35", order: 0 },
  needsAuth: { label: "mcp.state.needsAuth", icon: KeyRound, cls: "text-info bg-info/10 border-info/30", order: 1 },
  pending: { label: "mcp.state.pending", icon: Clock, cls: "text-muted bg-surface-2 border-border", order: 2 },
  notConfigured: { label: "mcp.state.notConfigured", icon: CircleDashed, cls: "text-muted bg-surface-2 border-border", order: 3 },
  unknown: { label: "mcp.state.unknown", icon: CircleHelp, cls: "text-muted bg-surface-2 border-border", order: 4 },
  connected: { label: "mcp.state.connected", icon: CircleCheck, cls: "text-accent bg-accent/10 border-accent/30", order: 5 },
  available: { label: "integrations.available", icon: CircleCheck, cls: "text-accent bg-accent/10 border-accent/30", order: 5 },
  disabled: { label: "mcp.off", icon: PowerOff, cls: "text-muted bg-surface-2 border-border", order: 7 },
  rejected: { label: "mcp.state.rejected", icon: PowerOff, cls: "text-muted bg-surface-2 border-border", order: 8 },
  untrusted: { label: "mcp.untrusted", icon: PowerOff, cls: "text-muted bg-surface-2 border-border", order: 8 },
  trustUnknown: { label: "mcp.trustUnknown", icon: CircleHelp, cls: "text-muted bg-surface-2 border-border", order: 8 },
  overridden: { label: "mcp.overridden", icon: CircleDashed, cls: "text-muted bg-surface-2 border-border", order: 8 },
  checking: { label: "mcp.notChecked", icon: CircleDashed, cls: "text-muted bg-surface-2 border-border", order: 6 },
};

function Chip({ state }: { state: Status }) {
  const t = useT();
  const { label, icon: Icon, cls } = mcpMeta[state];
  return (
    <span className={cx("inline-flex h-6 items-center gap-1 rounded-full border px-2 text-xs font-medium whitespace-nowrap", cls)}>
      <Icon aria-hidden className="size-3.5" />
      {t(label)}
    </span>
  );
}

function Empty({ icon: Icon, title, hint, children }: { icon: typeof Server; title: string; hint?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 p-8 text-center">
      <Icon aria-hidden className="size-8 text-muted" />
      <p className="font-medium">{title}</p>
      {hint && <p className="max-w-sm text-[13px] text-muted">{hint}</p>}
      {children}
    </div>
  );
}

type View = "all" | "problems";
type MenuEntry = { label: string; icon: typeof Puzzle; danger?: boolean; act: () => void };
type Skip = "view" | "state" | "source" | "scope";

export function TestClaudeServers() {
  const t = useT();
  const [ask, setAsk] = useState(false);
  const busy = useStore((s) => s.mcpBusy);
  const blocked = useStore((s) => !!s.connectorBusy || s.scope.project !== "*" || s.scope.agent !== "claude");
  const load = useStore((s) => s.loadMcp);
  return <>
    <Button size="sm" disabled={busy || blocked} onClick={() => setAsk(true)}>
      {busy ? <LoaderCircle aria-hidden className="size-3.5 animate-spin" /> : <RefreshCw aria-hidden className="size-3.5" />}
      {busy ? t("mcp.checking") : t("mcp.allClaude")}
    </Button>
    {ask && <Modal title={t("mcp.allClaude")} onClose={() => setAsk(false)} footer={<>
      <Button data-autofocus onClick={() => setAsk(false)}>{t("common.cancel")}</Button>
      <Button disabled={busy || blocked} onClick={() => { setAsk(false); void load(); }}>{t("mcp.allClaude")}</Button>
    </>}>
      <p className="text-sm text-muted">{t("mcp.runsList")}</p>
    </Modal>}
  </>;
}

function ConnectorBar({ agent }: { agent: "claude" | "codex" }) {
  const t = useT();
  const [ask, setAsk] = useState(false);
  const report = useStore((s) => s.connectors[agent]);
  const error = useStore((s) => s.connectorErrors[agent]);
  const loading = useStore((s) => s.connectorBusy === agent);
  const busy = useStore((s) => s.mcpBusy || !!s.connectorBusy);
  const load = useStore((s) => s.loadConnectors);
  const label = t(report ? "integrations.refresh" : "integrations.load");
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-surface-2/40 px-4 py-3">
      <Cloud aria-hidden className="size-5 text-accent" />
      <div className="min-w-48 flex-1">
        <p className="text-[13px] font-medium" aria-live="polite">
          {t("integrations.connectors")}{report && ` · ${report.length}`}
        </p>
        <p className={cx("text-xs", error ? "text-danger" : "text-muted")} role={error ? "alert" : undefined}>
          {error ? t("integrations.error", { agent: clients[agent] }) :
            report?.length === 0 ? t("integrations.empty", { agent: clients[agent] }) :
            t(agent === "claude" ? "integrations.claudeHint" : "integrations.codexHint")}
        </p>
      </div>
      <Button size="sm" disabled={busy} onClick={() => setAsk(true)}>
        {loading && <LoaderCircle aria-hidden className="size-3.5 animate-spin" />}
        {loading ? t("detail.loading") : label}
      </Button>
      {ask && <Modal title={label} onClose={() => setAsk(false)} footer={<>
        <Button onClick={() => setAsk(false)}>{t("common.cancel")}</Button>
        <Button disabled={busy} onClick={() => { setAsk(false); void load(agent); }}>{label}</Button>
      </>}>
        <p className="text-sm text-muted">{t(agent === "claude" ? "integrations.claudeHelp" : "integrations.codexHelp")}</p>
      </Modal>}
    </div>
  );
}

export function McpServers() {
  const t = useT();
  const mcp = useStore((s) => s.mcp);
  const configured = useStore((s) => s.mcpConfigured);
  const [metadata, setMetadata] = useState<Omit<McpInventory, "servers">>({ projects: [], warnings: [] });
  const connectors = useStore((s) => s.connectors);
  const discovering = useStore((s) => !!s.connectorBusy);
  const individual = useStore((s) => s.mcpIndividual);
  const rawQuery = useDeferredValue(useStore((s) => s.mcpQuery));
  const query = rawQuery.trim().toLowerCase();
  const setQuery = useStore((s) => s.setMcpQuery);
  const busy = useStore((s) => s.mcpBusy);
  const error = useStore((s) => s.mcpError);
  // Skill storage filters in Library do not describe MCP servers.
  const items = useStore((s) => s.raw);
  const confirm = useStore((s) => s.confirm);
  const [view, setView] = useState<View>("all");
  const [states, setStates] = useState<Status[]>([]);
  const [sourcesOn, setSourcesOn] = useState<Source[]>([]);
  const [scopesOn, setScopesOn] = useState<McpScope[]>([]);
  const [menu, setMenu] = useState<{ x: number; y: number; server: McpServer } | null>(null);

  const { scope, settings, visible } = useServerScope();
  const scanned = useStore((s) => s.scannedAt);
  useEffect(() => { setMenu(null); setStates([]); setScopesOn([]); setSourcesOn([]); setView("all"); }, [scope]);
  const [askCodex, setAskCodex] = useState(false);
  const personal = configured?.filter(personalCodex) ?? [];
  const checkCodex = async () => {
    setAskCodex(false);
    if (busy || discovering || !personal.length || scope.agent !== "codex") return;
    const next = { ...individual };
    for (const s of personal) delete next[rowKey(s)];
    useStore.setState({ mcpBusy: true, mcpError: null, mcpIndividual: next });
    try {
      const checked = await api.codexMcpStatus().catch(() => null);
      if (useStore.getState().mcpConfigured !== configured) return;
      if (!checked || checked.length !== personal.length || !personal.every((s) => checked.some((r) => sameServer(r, s) && r.target === s.target && r.transport === s.transport))) {
        useStore.setState({ mcpError: t("mcp.codexError") });
        return;
      }
      useStore.setState((st) => {
        const results = { ...st.mcpIndividual };
        for (const s of checked) results[rowKey(s)] = { state: s.state, reason: null };
        return { mcpIndividual: results };
      });
    } finally {
      useStore.setState({ mcpBusy: false });
    }
  };
  const allowBatch = scope.agent === "claude" && scope.project === "*";
  useEffect(() => {
    let current = true;
    useStore.setState((st) => {
      const checks = { ...st.mcpIndividual };
      for (const server of st.mcpConfigured ?? []) if (server.agent === "codex") delete checks[rowKey(server)];
      return { mcpConfigured: null, mcpError: null, mcpIndividual: checks };
    });
    setMetadata({ projects: [], warnings: [] });
    api.mcpInventory().then(({ servers, ...meta }) => {
      if (!current) return;
      setMetadata(meta);
      useStore.setState({ mcpConfigured: servers });
    }, (e) => { if (current) useStore.setState({ mcpError: errorText(e), mcpConfigured: [] }); });
    return () => { current = false; };
  }, [settings, scanned]);

  const pending = configured ? configuredServers(configured, items) : [];
  const base = (mcp?.servers ?? []).filter((s) => visible(s) && (!s.scope || configured?.some((x) => sameServer(x, s))));
  // A plugin turned off since the last check no longer starts its servers.
  const off = (s: McpServer) => homeInstalls(items, s).length > 0 && !pluginItem(items, s);
  const warnings = metadata.warnings.filter((w) => scope.agent === "all" || scope.agent === w.agent ||
    (scope.agent === "desktop" && w.agent === "claude"));
  const combined = [...base, ...pending.filter((p) => !base.some((b) => sameServer(b, p)))]
    .filter((s) => visible(s) && !off(s))
    .map((s) => {
      const origin = s.scope && configured?.find((r) => sameServer(r, s));
      if (origin?.readOnly && clientOf(s) === "claude") return origin;
      return individual[rowKey(s)] ? { ...s, ...individual[rowKey(s)] } : s;
    });
  const servers = configured || busy ? projectServers(combined, scope.project, metadata.projects) : null;

  // One account report per provider. Desktop can see what the Claude Code CLI reported.
  const provider = scope.agent === "desktop" ? "claude" : scope.agent;
  const accountRows = Object.values(connectors).flatMap((rows) => rows ?? []).filter((s) => {
    const agent = s.agent ?? "claude";
    return !settings.excludedAgents?.includes(agent) && (provider === "all" || provider === agent);
  });
  const matches = (s: McpServer) => !query || [s.name, clients[clientOf(s)], s.source, s.plugin, s.target, s.folder, t(sources[sourceOf(s)].label), s.claudeAi ? "claude.ai" : null].some((v) => v?.toLowerCase().includes(query));
  // Each column section counts what the others (and the search) leave, as in Discover.
  const keep = (s: McpServer, skip?: Skip) =>
    (skip === "view" || view === "all" || isProblem(s)) &&
    (skip === "state" || !states.length || states.includes(statusOf(s))) &&
    (skip === "source" || !sourcesOn.length || sourcesOn.includes(sourceOf(s))) &&
    (skip === "scope" || !scopesOn.length || (!!s.scope && scopesOn.includes(s.scope))) &&
    matches(s);
  const all = [...accountRows, ...(servers ?? [])]
    .sort((a, b) => mcpMeta[statusOf(a)].order - mcpMeta[statusOf(b)].order || a.name.localeCompare(b.name) || (a.folder ?? "").localeCompare(b.folder ?? ""));
  const count = (skip: Skip, test: (s: McpServer) => boolean) => all.filter((s) => keep(s, skip) && test(s)).length;
  const stateOpts = [...new Set([...states, ...all.map(statusOf)])]
    .sort((a, b) => mcpMeta[a].order - mcpMeta[b].order)
    .map((st) => ({ value: st, label: t(mcpMeta[st].label), icon: mcpMeta[st].icon, count: count("state", (s) => statusOf(s) === st) }));
  const sourceOpts = (Object.keys(sources) as Source[])
    .filter((value) => sourcesOn.includes(value) || all.some((s) => sourceOf(s) === value))
    .map((value) => ({ value, label: t(sources[value].label), icon: sources[value].icon, count: count("source", (s) => sourceOf(s) === value) }));
  const scopeOpts = scopes
    .filter((sc) => all.some((s) => s.scope === sc))
    .map((sc) => ({ value: sc, label: t(`mcp.scope.${sc}`), hint: t(`mcp.scope.${sc}Hint`), count: count("scope", (s) => s.scope === sc) }));
  const rows = all.filter((s) => keep(s));

  const active = states.length + sourcesOn.length + scopesOn.length + (view !== "all" ? 1 : 0);
  const clearFilters = () => {
    setView("all");
    setStates([]);
    setSourcesOn([]);
    setScopesOn([]);
  };

  const filtered = active > 0 || !!query;
  const summary = busy && allowBatch ? t("mcp.connecting") :
    filtered || accountRows.length ? `${t("rail.mcp")} · ${rows.length}` : t("mcp.inventory", { count: rows.length });

  const menuItems = (s: McpServer): MenuEntry[] => {
    if (s.readOnly || isConnector(s) || scope.agent !== "claude" || clientOf(s) !== "claude") return [];
    const plugin = pluginItem(items, s);
    return [
      plugin && { label: t("mcp.showPlugin"), icon: Puzzle, act: () => reveal(plugin.id) },
      plugin && canToggle(plugin) && { label: t("mcp.turnOffPlugin", { name: plugin.name }), icon: PowerOff, act: () => confirm({ type: "pluginOff", item: plugin, server: s }) },
      s.scope && { label: t("mcp.remove"), icon: Trash2, danger: true, act: () => confirm({ type: "mcpRemove", server: s }) },
    ].filter((e): e is MenuEntry => !!e);
  };

  const views = [
    ["all", Server, t("filters.all"), undefined],
    ["problems", TriangleAlert, t("mcp.problems"), t("mcp.problemsHint")],
  ] as const;

  return (
    <div className="flex min-h-0 flex-1 gap-3 pr-5 pb-4">
      {askCodex && scope.agent === "codex" && <Modal title={t("mcp.codex")} onClose={() => setAskCodex(false)} footer={<>
        <Button onClick={() => setAskCodex(false)}>{t("common.cancel")}</Button>
        <Button disabled={busy || discovering || !personal.length} onClick={() => void checkCodex()}>{t("mcp.test")}</Button>
      </>}>
        <p className="text-sm text-muted">{t("mcp.codexHelp")}</p>
      </Modal>}
      <aside aria-label={t("filters.title")} className="flex w-[216px] shrink-0 flex-col pl-3">
        <div className="flex h-11 items-center justify-between px-4">
          <h2 className="text-[13px] font-semibold">{t("filters.title")}</h2>
          {active > 0 && (
            <button type="button" onClick={clearFilters} className="rounded px-1.5 py-0.5 text-xs text-accent hover:underline">
              {t("filters.clear", { count: active })}
            </button>
          )}
        </div>
        <div className="flex-1 overflow-x-hidden overflow-y-auto px-2 pb-4">
          <div role="radiogroup" aria-label={t("mcp.show")} className="mb-5">
            {views.map(([v, Icon, label, hint]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={view === v}
                title={hint}
                onClick={() => setView(v)}
                className={cx(
                  "flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] transition-colors duration-150 hover:bg-surface-hover",
                  view === v && "bg-surface-2 font-medium",
                )}
              >
                <Icon aria-hidden className="size-3.5 shrink-0 text-muted" />
                <span className="min-w-0 flex-1 truncate">{label}</span>
                <span className="font-mono text-xs text-muted tabular-nums">{count("view", (s) => v === "all" || isProblem(s))}</span>
              </button>
            ))}
          </div>
          <Group<Status> title={t("mcp.status")} options={stateOpts} selected={states} onToggle={(v) => setStates(toggle(states, v))} />
          <Group title={t("filters.type")} options={sourceOpts} selected={sourcesOn} onToggle={(v) => setSourcesOn(toggle(sourcesOn, v))} />
          <Group title={t("mcp.scope")} options={scopeOpts} selected={scopesOn} onToggle={(v) => setScopesOn(toggle(scopesOn, v))} />
        </div>
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
        {warnings.length > 0 && <div role="alert" className="max-h-24 shrink-0 overflow-auto rounded-lg border border-border bg-surface px-3 py-2 text-xs">
          <p className="font-medium">{t("mcp.partial")}</p>
          {warnings.map(({ file, agent }, idx) => <p className="break-all text-muted" key={idx}>{clients[agent]} · {file}</p>)}
        </div>}
        {error && (
          <div role="alert" className="flex shrink-0 items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-[13px]">
            <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" />
            <p className="min-w-0 flex-1">{t("mcp.listFailed", { error })}</p>
          </div>
        )}
        <section aria-label={t("rail.mcp")} className={cx(card, "flex min-h-0 flex-1 flex-col overflow-hidden")}>
          <div className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium" aria-live="polite">
                {summary}
              </p>
              <p className="text-xs text-muted" title={allowBatch ? t("mcp.runsList") : undefined}>
                {mcp && allowBatch && `${t("mcp.checked", { time: relativeTime(mcp.checkedAt) })} `}
                {t("mcp.passive")}
              </p>
            </div>
            {scope.agent === "codex" && personal.length > 0 && <Button size="sm" disabled={busy || discovering} onClick={() => setAskCodex(true)}>
              <RefreshCw aria-hidden className="size-3.5" />{t(busy ? "mcp.checking" : "mcp.codex")}
            </Button>}
            {allowBatch && <TestClaudeServers />}
          </div>
          {(provider === "claude" || provider === "codex") && <ConnectorBar key={provider} agent={provider} />}
          {provider === "all" && <p className="border-b border-border px-4 py-2 text-xs text-muted">{t("integrations.choose")}</p>}
          {servers && all.length === 0 && !busy ? (
            <Empty icon={Server} title={t(warnings.length ? "mcp.partial" : "mcp.noConfig")} />
          ) : servers && rows.length === 0 && filtered ? (
            <Empty icon={query ? Search : ListFilter} title={t("integrations.noMatch")}>
              <Button
                size="sm"
                onClick={() => {
                  setQuery("");
                  clearFilters();
                }}
              >
                {t("discover.clear")}
              </Button>
            </Empty>
          ) : (
            rows.length > 0 && (
              <ul className="min-h-0 flex-1 divide-y divide-border overflow-y-auto">
                {rows.map((s) => (
                  <ServerRow key={rowKey(s)} server={s} onMenu={menuItems(s).length ? (x, y) => setMenu({ x, y, server: s }) : null} />
                ))}
              </ul>
            )
          )}
        </section>
      </div>

      {menu && (
        <Menu x={menu.x} y={menu.y} label={t("menu.itemActions", { name: menu.server.name })} onClose={() => setMenu(null)}>
          {menuItems(menu.server).map((e) => (
            <button
              key={e.label}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                setMenu(null);
                e.act();
              }}
              className={cx(
                "flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-[13px] transition-colors duration-100 hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:outline-none",
                e.danger && "text-danger",
              )}
            >
              <e.icon aria-hidden className="size-4 shrink-0" />
              {e.label}
            </button>
          ))}
        </Menu>
      )}
    </div>
  );
}
