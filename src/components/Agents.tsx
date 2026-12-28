import { useId, useMemo } from "react";
import { libraryStatusLabel } from "../lib/format";
import { AgentIcon, optionMark } from "./AgentIcon";
import { CodexControl } from "./Operations";
import { InventoryStat } from "./ServerStat";
import { Stat } from "./OverviewTiles";
import { CircleAlert, FolderTree, Layers, Link2, Puzzle, ScanSearch, ScrollText } from "lucide-react";
import { useT, type TKey } from "../i18n";
import { activeBindings, choices, clients, inScope, projectKey, itemClients, projectInventory, projects, type Client, type Scope } from "../lib/inventory";
import { useStore } from "../store";
import type { Agent, Item, Settings } from "../types";
import { Button, card, Switch } from "./ui";

const select = "min-w-0 max-w-48 rounded-lg border border-border bg-surface px-2 py-1.5 text-xs text-fg";
const nameOf = (agent: Client, all: string) => agent === "all" ? all : clients[agent];

export function ScopeBar() {
  const t = useT();
  const inventory = useStore((s) => s.inventory);
  const raw = useStore((s) => s.raw);
  const settings = useStore((s) => s.settings);
  const scope = useStore((s) => s.scope);
  const items = useStore((s) => s.items);
  const change = useStore((s) => s.setScope);
  const agents = choices(raw, inventory, settings);
  const discover = useStore((s) => s.screen === "discover");
  const mcp = useStore((s) => s.screen === "mcp");
  const paths = projects(raw, inventory, settings);
  const global = items.filter((i) => !i.meta.Project).length;
  return (
    <section aria-label={t("agents.title")} className="mx-5 mb-3 flex flex-wrap items-center gap-2 text-xs text-muted">
      <div className="relative flex items-center">
        <AgentIcon agent={scope.agent} className="pointer-events-none absolute left-2.5 size-[18px] text-fg" />
        <select className={select + " agent-picker cursor-pointer pl-9"} aria-label={t("agents.title")} value={scope.agent}
          onChange={(e) => change({ agent: e.target.value as Client, filter: "any" })}>
          {(agents.length ? agents : ["all" as const]).map((a) =>
            <option value={a} key={a} style={optionMark(a)}>{nameOf(a, t("agents.all"))}{a === "cursor" && ` · ${t("agents.beta")}`}</option>)}
        </select>
      </div>
      {!discover && <><FolderTree className="ml-1 size-4" aria-hidden />
      <select className={select} aria-label={t("settings.projects")} value={scope.project} title={scope.project === "*" ? t("agents.projects") : scope.project}
        onChange={(e) => change({ project: e.target.value })}>
        <option value="*">{t("agents.projects")}</option>
        <option value="">{t("agents.global")}</option>
        {paths.map((p) => <option value={p} key={p}>{p}</option>)}
      </select>
      {!mcp && <><Layers className="ml-1 size-4" aria-hidden />
      <select className={select} aria-label={t("agents.storage")} value={scope.filter}
        onChange={(e) => change({ filter: e.target.value as Scope["filter"] })}>
        {(["any", "shared", "copies"] as const).map((f) => <option value={f} key={f}>{t(`agents.${f}`)}</option>)}
      </select>
      <span className="ml-auto tabular-nums">{t("agents.global")} {global} · {t("source.project")} {items.length - global}</span></>}</>}
      {scope.agent === "desktop" && !discover && <p className="basis-full">{t("agents.desktopCode")}</p>}
    </section>
  );
}

export function AgentSettings({ change }: { change: (patch: Partial<Settings>) => void }) {
  const t = useT();
  const inventory = useStore((s) => s.inventory);
  const desktop = useStore((s) => s.inventory?.desktop || s.raw.some((i) => i.source === "desktop"));
  const sharedScan = useId();
  const label = (agent: Agent) => agent === "claude" && desktop ? t("agents.claudePair") : clients[agent];
  const settings = useStore((s) => s.settings);
  const excluded = settings.excludedAgents ?? [];
  const busy = useStore((s) => s.busy);
  return (
    <div className="space-y-3 py-4">
      <p className="text-sm text-muted">{t("agents.help")}</p>
      {(["claude", "codex", "cursor"] as Agent[]).map((agent) => (
        <div key={agent} className="border-t border-border pt-3">
          <div className="flex items-center gap-3">
            <AgentIcon agent={agent} className="size-6" />
            <span className="text-sm font-medium">{label(agent)}</span>
            {agent === "cursor" && <span className="rounded border border-info/30 bg-info/10 px-1.5 py-0.5 text-xs text-info">{t("agents.beta")}</span>}
            <span className="mr-auto text-xs text-muted">{t(inventory?.detected.includes(agent) ? "agents.detected" : "agents.absent")}</span>
            <Switch label={label(agent)} describedBy={agent === "claude" ? sharedScan : undefined}
              checked={!excluded.includes(agent)} disabled={busy !== "idle"}
              onChange={() => change({ excludedAgents: excluded.includes(agent) ? excluded.filter((a) => a !== agent) : [...excluded, agent] })} />
          </div>
          {agent === "claude" && <p id={sharedScan} className="mt-1 text-xs text-muted">{t("agents.sharedScan")}</p>}
          {agent === "cursor" && <p className="mt-1 text-xs text-muted">{t("agents.cursorBeta")}</p>}
          {inventory?.diagnostics.filter((d) => d.agent === agent).map((d, idx) =>
            <p key={idx} className="mt-2 break-all text-xs text-warn">{t(`agents.${d.issue}`)} · {d.path}</p>)}
        </div>
      ))}
      <div className="space-y-3 border-t border-border pt-4">
        <h3 className="text-sm font-semibold">{t("beta.permissions")}</h3>
        <p className="text-xs text-muted">{t("beta.help")}</p>
        {([["codexWrites","codex","beta.codex"], ["standaloneInstalls","claude","beta.standalone"],
          ["codexInstalls","codex","beta.codexSkills"], ["cursorInstalls","cursor","beta.cursorSkills"], ["presetWrites","claude","beta.preset"]] as const)
          .map(([key,agent,label]) => <div key={key} className="flex items-center justify-between gap-4 text-sm">
            <span>{t(label)}</span>
            <Switch label={t(label)} disabled={busy !== "idle" || excluded.includes(agent)}
              checked={!!settings[key] && !excluded.includes(agent)} onChange={() => change({ [key]: !settings[key] })} />
          </div>)}
      </div>
    </div>
  );
}

function observation(result: "found" | "disabled" | "unknown", t: ReturnType<typeof useT>) {
  return t(result === "unknown" ? "status.unknown" : `agents.${result}`);
}

export function AgentCell({ item }: { item: Item }) {
  const t = useT();
  const scope = useStore((s) => s.scope);
  const change = useStore((s) => s.setScope);
  const names = itemClients(item, scope.project);
  return <div role="gridcell" className="-ml-1 flex items-center gap-0.5">
    {names.map((agent, index) => {
      const links = item.installation?.bindings.filter((b) => b.agent === (agent === "desktop" ? "claude" : agent) && inScope(b.project, scope.project)) ?? [];
      const disabled = links.length ? links.every((b) => b.observation.result === "disabled") : item.enabled === false;
      const details = links.map((b) => (b.project || t("agents.global")) + " · " + observation(b.observation.result, t));
      if (!details.length) {
        const location = item.meta.Project || (item.scope && item.scope !== "global" ? item.scope : t("agents.global"));
        details.push(location + " · " + t(item.enabled == null ? "agents.found" : item.enabled ? "filters.on" : "filters.off"));
      }
      const label = t("agents.show", { agent: clients[agent] }) + "\n" + [...new Set(details)].join("\n");
      return <button type="button" key={agent} title={label} aria-label={label} aria-pressed={scope.agent === agent}
        className="group/agent relative inline-flex size-6 shrink-0 items-center justify-center rounded text-fg hover:bg-accent/10 hover:text-accent focus-visible:z-10 focus-visible:text-accent"
        onClick={(event) => {
          event.stopPropagation();
          if (scope.agent === agent) return;
          event.currentTarget.closest<HTMLElement>('[role="grid"]')?.focus({ preventScroll: true });
          change({ agent, filter: "any" });
        }}>
        <AgentIcon agent={agent} className={disabled ? "size-[18px] text-muted opacity-60" : "size-[18px]"} />
        <span aria-hidden className={"pointer-events-none absolute hidden whitespace-nowrap rounded border border-border bg-surface px-2 py-1 text-xs text-fg shadow-card group-focus-visible/agent:block " + (index < 2 ? "left-full ml-1" : "right-full mr-1")}>
          {clients[agent]}
        </span>
      </button>;
    })}
    {names.length > 1 && <span title={t("agents.shared")} className="ml-0.5 text-accent">
      <Link2 aria-hidden className="size-3.5" /><span className="sr-only">{t("agents.shared")}</span>
    </span>}
  </div>;
}

export function AgentCounts() {
  const t = useT();
  const raw = useStore((s) => s.raw);
  const inventory = useStore((s) => s.inventory);
  const settings = useStore((s) => s.settings);
  const project = useStore((s) => s.scope.project);
  const setScope = useStore((s) => s.setScope);
  const setScreen = useStore((s) => s.setScreen);
  const counts = useMemo(() => {
    const totals = new Map<keyof typeof clients, number>();
    for (const a of choices(raw, inventory, settings)) if (a !== "all") totals.set(a, 0);
    // Count a folder once per client even if it has multiple bindings in this project.
    for (const row of projectInventory(raw, inventory, { agent: "all", project, filter: "any" })) {
      for (const a of itemClients(row, project)) if (totals.has(a)) totals.set(a, totals.get(a)! + 1);
    }
    return [...totals];
  }, [raw, inventory, settings, project]);
  if (!counts.length) return null;
  return <section aria-label={t("agents.byClient")} className="mb-3 flex flex-wrap items-center gap-2 text-xs">
    <h2 className="mr-1 font-medium text-muted">{t("agents.byClient")}</h2>
    {counts.map(([agent, count]) => <button type="button" key={agent}
      className="flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 hover:border-accent"
      title={t("agents.show", { agent: clients[agent] })}
      onClick={() => { setScope({ agent, filter: "any" }); setScreen("library"); }}>
      <AgentIcon agent={agent} /> {clients[agent]} <strong className="tabular-nums">{count}</strong>
    </button>)}
  </section>;
}

export function DiskStatus({ item }: { item: Item }) {
  useT();
  return <span className="text-xs text-muted">{libraryStatusLabel(item.diskState ?? "found")}</span>;
}

export function ClientLabel({ item, allProjects }: { item: Item; allProjects?: boolean }) {
  const project = useStore((s) => s.scope.project);
  const agents = itemClients(item, allProjects ? "*" : project);
  const label = agents.map((a) => clients[a]).join(" · ");
  return <span className="inline-flex items-center gap-1 text-xs text-accent" title={label}>
    {agents.length > 1 && <Link2 className="size-3" aria-hidden />}{label}
  </span>;
}

/** Non-interactive marks keep the whole row available for navigation. */
export function RowAgents({ item, compact = false }: { item: Item; compact?: boolean }) {
  const project = useStore((s) => s.scope.project);
  const agents = itemClients(item, project);
  return <span className={compact ? "inline-flex shrink-0 gap-1" : "flex max-w-[45%] flex-wrap justify-end gap-x-3 gap-y-1 text-xs text-accent"}>
    {agents.map((agent) => <span key={agent} title={clients[agent]} className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <AgentIcon agent={agent} />
      <span className={compact ? "sr-only" : undefined}>{clients[agent]}</span>
    </span>)}
  </span>;
}

export function Bindings({ item }: { item: Item }) {
  const t = useT();
  if (!item.installation) {
    const agents = itemClients(item, "*");
    return <p className="mb-4 flex items-center gap-2 text-xs text-muted">
      {agents.map((agent) => <AgentIcon key={agent} agent={agent} />)} <ClientLabel item={item} />
    </p>;
  }
  return (
    <details open={item.readOnly} className="mb-4 rounded-lg border border-border p-3 text-xs">
      <summary className="cursor-pointer font-medium">{t("agents.available")} · <ClientLabel item={item} allProjects /></summary>
      {item.installation.bindings.map((b, index) => (
        <div className="mt-3 border-t border-border pt-2" key={index}>
          <p className="flex items-center gap-2 font-medium"><AgentIcon agent={b.agent} />
            {clients[b.agent]} · {observation(b.observation.result, t)}
          </p>
          <p className="mt-1 break-all text-muted">{t(`agents.${b.origin}`)} · {b.project || t("agents.global")}</p>
          <code className="mt-1 block break-all">{b.path}</code>
          {(!b.itemId || item.readOnly) && <CodexControl binding={b} />}
        </div>
      ))}
    </details>
  );
}

/** Keep Overview counts and the corresponding Clean Up results in sync. */
export function useAgentFindings() {
  const items = useStore((s) => s.items);
  const scope = useStore((s) => s.scope);
  const inventory = useStore((s) => s.inventory);
  const settings = useStore((s) => s.settings);
  const issues = new Map<Item, Set<TKey>>();
  function flag(item: Item, key: TKey) {
    if (!issues.has(item)) issues.set(item, new Set());
    issues.get(item)!.add(key);
  }
  const names = new Map<string, Set<string>>();
  for (const i of inventory?.installations ?? []) {
    if (!i.bindings.some((b) => inScope(b.project, scope.project))) continue;
    if (!names.has(i.name)) names.set(i.name, new Set());
    names.get(i.name)!.add(i.id);
  }
  for (const item of items) {
    const install = item.installation;
    if (item.enabled === false || (install && activeBindings(install, scope).some((b) => b.observation.result === "disabled"))) {
      flag(item, "agents.disabled");
    }
    if (install && (names.get(install.name)?.size ?? 0) > 1) flag(item, "agents.copies");
    if (item.cursorIncomplete) flag(item, "agents.incomplete");
    for (const issue of item.issues) flag(item, `healthShort.${issue.code}`);
  }
  const diagnostics = inventory?.diagnostics.filter((d) => {
    if (scope.agent !== "all" && d.agent !== (scope.agent === "desktop" ? "claude" : scope.agent)) return false;
    const folder = settings.projects.filter((p) => projectKey(d.path).startsWith(projectKey(p)))
      .sort((a, b) => b.length - a.length)[0];
    return inScope(folder, scope.project);
  }) ?? [];
  const shared = items.filter((i) => itemClients(i, scope.project).length > 1);
  return { items, scope, shared, issues, diagnostics };
}

export function AgentDashboard() {
  const t = useT();
  const { items, scope, shared, issues, diagnostics } = useAgentFindings();
  const cleanup = useStore((s) => s.screen === "cleanup");
  const setScreen = useStore((s) => s.setScreen);
  const reveal = useStore((s) => s.reveal);
  const rows = cleanup ? [...issues.keys()] : items;
  const skills = items.filter((i) => i.kind === "skill").length;
  return (
    <section className="min-h-0 flex-1 overflow-auto px-5 pb-4">
      {!cleanup && <AgentCounts />}
      <div className={cleanup ? "mb-3 grid grid-cols-4 gap-2" : "mb-3 grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3"}>
        {([["filters.skills", skills, ScrollText, "overview.localSkills"],
          ["filters.plugins", items.length - skills, Puzzle, "list.installed"],
          ["agents.shared", shared.length, Link2, "overview.shared"],
          ["agents.review", issues.size + diagnostics.length, CircleAlert, "overview.findings"]] as const)
          .map(([key, count, icon, label]) => cleanup ? <div key={key} className={card + " px-4 py-3"}>
            <div className="text-xs text-muted">{t(key)}</div><strong className="text-xl tabular-nums">{count}</strong>
          </div> : <Stat key={key} title={t(key)} icon={icon} value={count} label={t(label)} />)}
        {!cleanup && <InventoryStat />}
      </div>
      <div className={card + " overflow-hidden"}>
        <div className="flex items-center gap-3 p-4">
          <ScanSearch aria-hidden className="size-5 shrink-0 text-accent" />
          <div className="mr-auto">
            <h2 className="text-sm font-medium">{nameOf(scope.agent, t("agents.all"))} · {t(cleanup ? "rail.cleanup" : "rail.library")}</h2>
            <p className="mt-1 text-xs text-muted">{t("agents.metrics")}</p>
          </div>
          <Button size="sm" onClick={() => setScreen(cleanup ? "library" : "cleanup")}>{t(cleanup ? "rail.library" : "rail.cleanup")}</Button>
        </div>
        {diagnostics.map((d, i) => <p className="break-all border-t border-border px-4 py-3 text-xs text-warn" key={i}>
          <AgentIcon agent={d.agent} className="mr-1 size-4" /> {clients[d.agent]} · {t(`agents.${d.issue}`)} · {d.path}
        </p>)}
        {!rows.length && !diagnostics.length && <p className="p-4 text-sm text-muted">{t(items.length ? "agents.clear" : "agents.empty")}</p>}
        {rows.map((i) => <button type="button" key={i.id} onClick={() => reveal(i.id)}
          className="flex w-full items-center gap-3 border-t border-border px-4 py-2 text-left hover:bg-surface-hover">
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{i.name}</span>
            <span className="block truncate text-xs text-muted">{i.path || i.origin || i.meta.Project || t("agents.global")}</span>
          </span>
          {issues.has(i) && <span className="max-w-[30%] text-right text-xs text-warn">{[...issues.get(i)!].map((key) => t(key)).join(" · ")}</span>}
          <RowAgents item={i} />
        </button>)}
      </div>
    </section>
  );
}
