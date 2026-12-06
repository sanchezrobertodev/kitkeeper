import { Check, CircleAlert, CircleCheck, CircleDashed, CircleHelp, Clock, Copy, KeyRound, LoaderCircle, Puzzle, RefreshCw, Search, Server } from "lucide-react";
import { useDeferredValue, useEffect, useState } from "react";
import { api, errorText } from "../api";
import { t, type TKey, useT } from "../i18n";
import { cx } from "../lib/cx";
import { relativeTime } from "../lib/format";
import { useStore } from "../store";
import type { McpServer, McpState } from "../types";
import { Button, card } from "./ui";

/** The name `claude mcp list` shows, which `claude mcp get` and `login` take. */
const fullName = (s: McpServer) => (s.plugin ? `plugin:${s.plugin}:${s.name}` : s.claudeAi ? `claude.ai ${s.name}` : s.name);
const sameServer = (a: McpServer, b: McpServer) => fullName(a) === fullName(b);
/** The name its tools carry in transcripts (`mcp__<name>__tool`); connectors' don't match what the list shows. */
const usageKey = (s: McpServer) => (s.claudeAi ? null : (s.plugin ? `plugin_${s.plugin}_${s.name}` : s.name).replace(/[^A-Za-z0-9_-]/g, "_"));
const recheckable: McpState[] = ["failed", "needsAuth", "notConfigured", "unknown"];

function ServerRow({ server: s }: { server: McpServer }) {
  const t = useT();
  const usage = useStore((st) => st.mcpUsage);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const name = fullName(s);
  const login = `claude mcp login ${/\s/.test(name) ? `"${name}"` : name}`;
  const key = usageKey(s);
  const u = key && usage ? usage[key] : undefined;
  const used = !key || !usage ? null : u?.lastUsed ? `${t("detail.uses", { count: u.uses, uses: u.uses })} · ${t("cleanup.lastUsed", { time: relativeTime(u.lastUsed) })}` : t("detail.noUses");

  const checkAgain = async () => {
    setChecking(true);
    setError(null);
    try {
      const r = await api.mcpCheck(name);
      useStore.setState((st) => (st.mcp ? { mcp: { ...st.mcp, servers: st.mcp.servers.map((x) => (sameServer(x, s) ? { ...x, ...r } : x)) } } : {}));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setChecking(false);
    }
  };
  const copy = () =>
    navigator.clipboard.writeText(login).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      },
      () => setError(t("detail.copyFailed")),
    );

  const hint = s.state === "pending" ? t("mcp.pendingHint") : s.state === "notConfigured" ? t("mcp.notConfiguredHint") : null;
  const next = s.state === "needsAuth" || hint || s.reason || error || recheckable.includes(s.state);
  // A plugin's server shows its host only once checked.
  const where = [s.target, s.transport?.toUpperCase()].filter(Boolean).join(" · ");
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1.5 px-4 py-2.5">
      <div className="min-w-0">
        <p className="truncate font-mono text-xs font-medium">{s.name}</p>
        <p className="truncate text-[11px] text-muted">
          {(where || !used) && <span className="font-mono">{where || "—"}</span>}
          {where && used && " · "}
          {used}
        </p>
      </div>
      <Chip state={s.state} />
      {next && (
        <div className="col-span-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
          {s.state === "needsAuth" && (
            <>
              <span>{t("mcp.signIn")}</span>
              <code className="rounded-md border border-border bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] text-fg">{login}</code>
              <Button size="sm" onClick={() => void copy()} aria-label={t("mcp.copyLogin", { name: s.name })}>
                {copied ? <Check aria-hidden className="size-3.5" /> : <Copy aria-hidden className="size-3.5" />}
                {copied ? t("detail.copied") : t("mcp.copy")}
              </Button>
            </>
          )}
          {hint && <span>{hint}</span>}
          {s.reason && <span>{s.reason}</span>}
          {error && <span className="text-danger">{t("mcp.checkFailed", { error })}</span>}
          {recheckable.includes(s.state) && (
            <Button size="sm" disabled={checking} onClick={() => void checkAgain()} aria-label={t("mcp.checkAgainName", { name: s.name })}>
              {checking ? <LoaderCircle aria-hidden className="size-3.5 animate-spin" /> : <RefreshCw aria-hidden className="size-3.5" />}
              {checking ? t("mcp.checking") : t("mcp.checkAgain")}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

export const mcpMeta: Record<McpState, { label: TKey; icon: typeof CircleCheck; cls: string; order: number }> = {
  failed: { label: "mcp.state.failed", icon: CircleAlert, cls: "text-danger bg-danger/10 border-danger/35", order: 0 },
  needsAuth: { label: "mcp.state.needsAuth", icon: KeyRound, cls: "text-info bg-info/10 border-info/30", order: 1 },
  pending: { label: "mcp.state.pending", icon: Clock, cls: "text-muted bg-surface-2 border-border", order: 2 },
  notConfigured: { label: "mcp.state.notConfigured", icon: CircleDashed, cls: "text-muted bg-surface-2 border-border", order: 3 },
  unknown: { label: "mcp.state.unknown", icon: CircleHelp, cls: "text-muted bg-surface-2 border-border", order: 4 },
  connected: { label: "mcp.state.connected", icon: CircleCheck, cls: "text-accent bg-accent/10 border-accent/30", order: 5 },
  checking: { label: "mcp.state.checking", icon: LoaderCircle, cls: "text-muted bg-surface-2 border-border", order: 6 },
};

function Chip({ state }: { state: McpState }) {
  const t = useT();
  const { label, icon: Icon, cls } = mcpMeta[state];
  return (
    <span className={cx("inline-flex h-6 items-center gap-1 rounded-full border px-2 text-xs font-medium whitespace-nowrap", cls)}>
      <Icon aria-hidden className={cx("size-3.5", state === "checking" && "animate-spin")} />
      {t(label)}
    </span>
  );
}

interface Group {
  key: string;
  title: string;
  hint: string;
  plugin: string | null;
  servers: McpServer[];
}

function groups(servers: McpServer[]): Group[] {
  const map = new Map<string, Group>();
  for (const s of servers) {
    const key = s.plugin ? `plugin:${s.plugin}` : s.claudeAi ? "claude.ai" : "own";
    if (!map.has(key))
      map.set(key, {
        key,
        plugin: s.plugin,
        title: s.plugin ?? (s.claudeAi ? t("mcp.claudeAi") : t("mcp.own")),
        hint: s.plugin ? t("mcp.fromPlugin") : s.claudeAi ? t("mcp.claudeAiHint") : t("mcp.ownHint"),
        servers: [],
      });
    map.get(key)!.servers.push(s);
  }
  const worst = (g: Group) => Math.min(...g.servers.map((s) => mcpMeta[s.state].order));
  for (const g of map.values()) g.servers.sort((a, b) => mcpMeta[a.state].order - mcpMeta[b.state].order || a.name.localeCompare(b.name));
  return [...map.values()].sort((a, b) => worst(a) - worst(b) || a.title.localeCompare(b.title));
}

export function McpServers() {
  const t = useT();
  const mcp = useStore((s) => s.mcp);
  const configured = useStore((s) => s.mcpConfigured);
  const query = useDeferredValue(useStore((s) => s.mcpQuery)).trim().toLowerCase();
  const setQuery = useStore((s) => s.setMcpQuery);
  const busy = useStore((s) => s.mcpBusy);
  const error = useStore((s) => s.mcpError);
  const load = useStore((s) => s.loadMcp);
  const items = useStore((s) => s.items);
  const reveal = useStore((s) => s.reveal);

  // Checking starts every server, so it runs when this screen is first opened rather than at launch.
  useEffect(() => {
    const s = useStore.getState();
    if (!s.mcp && !s.mcpBusy && !s.mcpError) void s.loadMcp();
  }, []);

  // A check's results are never "checking".
  const counts = new Map<Exclude<McpState, "checking">, number>();
  for (const { state } of mcp?.servers ?? []) if (state !== "checking") counts.set(state, (counts.get(state) ?? 0) + 1);
  const pluginItem = (name: string) => items.find((i) => i.kind === "plugin" && i.name === name);
  // While the first check runs: the servers in .claude.json, and the scan's for enabled user-scope plugins.
  const servers =
    mcp?.servers ??
    (busy && configured
      ? [
          ...configured,
          ...items
            .filter((i) => i.kind === "plugin" && i.enabled && i.scope === "user")
            .flatMap((i) =>
              i.children
                .filter((c) => c.kind === "mcp")
                .map((c): McpServer => ({ plugin: i.name, claudeAi: false, name: c.name, target: null, transport: null, state: "checking", reason: null })),
            ),
        ]
      : null);
  // The toolbar search: name, plugin, host or program, and claude.ai for connectors.
  const shown =
    query && servers
      ? servers.filter((s) => [s.name, s.plugin, s.target, s.claudeAi ? "claude.ai" : null].some((v) => v?.toLowerCase().includes(query)))
      : servers;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 pb-4">
      <div className={cx(card, "flex shrink-0 flex-wrap items-center gap-3 px-4 py-3")}>
        <div className="min-w-0 flex-1">
          <p className="text-[13px]" aria-live="polite">
            {busy
              ? t("mcp.connecting")
              : mcp
                ? [...counts]
                    .sort(([a], [b]) => mcpMeta[a].order - mcpMeta[b].order)
                    .map(([s, n]) => t(`mcp.count.${s}`, { count: n }))
                    .join(" · ") || t("mcp.none")
                : t("mcp.notChecked")}
          </p>
          <p className="text-xs text-muted">
            {mcp && `${t("mcp.checked", { time: relativeTime(mcp.checkedAt) })} `}{t("mcp.runsList")}
          </p>
        </div>
        <Button size="sm" disabled={busy} onClick={() => void load()}>
          {busy ? <LoaderCircle aria-hidden className="size-3.5 animate-spin" /> : <RefreshCw aria-hidden className="size-3.5" />}
          {busy ? t("mcp.checking") : t("mcp.check")}
        </Button>
      </div>

      {error && (
        <div role="alert" className="flex shrink-0 items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-[13px]">
          <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" />
          <p className="min-w-0 flex-1">{t("mcp.listFailed", { error })}</p>
        </div>
      )}

      {mcp && mcp.servers.length === 0 && (
        <div className={cx(card, "flex shrink-0 flex-col items-center gap-2 p-8 text-center")}>
          <Server aria-hidden className="size-8 text-muted" />
          <p className="font-medium">{t("mcp.empty")}</p>
          <p className="max-w-sm text-[13px] text-muted">{t("mcp.emptyHint")}</p>
        </div>
      )}

      {servers && servers.length > 0 && shown?.length === 0 && (
        <div className={cx(card, "flex shrink-0 flex-col items-center gap-2 p-8 text-center")}>
          <Search aria-hidden className="size-8 text-muted" />
          <p className="font-medium">{t("mcp.noMatch")}</p>
          <Button size="sm" onClick={() => setQuery("")}>
            {t("toolbar.clearSearch")}
          </Button>
        </div>
      )}

      {shown &&
        groups(shown).map((g) => {
          const item = g.plugin ? pluginItem(g.plugin) : undefined;
          return (
            <section key={g.key} aria-label={g.title} className={cx(card, "shrink-0 overflow-hidden")}>
              <header className="flex items-baseline gap-2 border-b border-border px-4 py-2.5">
                {g.plugin && <Puzzle aria-hidden className="size-4 shrink-0 self-center text-info" />}
                {item ? (
                  <button type="button" onClick={() => reveal(item.id)} className="truncate rounded text-[13px] font-semibold hover:underline">
                    {g.title}
                  </button>
                ) : (
                  <h2 className="truncate text-[13px] font-semibold">{g.title}</h2>
                )}
                <span className="truncate text-xs text-muted">{g.hint}</span>
              </header>
              <ul className="divide-y divide-border">
                {g.servers.map((s) => (
                  <ServerRow key={s.name} server={s} />
                ))}
              </ul>
            </section>
          );
        })}
    </div>
  );
}
