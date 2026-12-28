import {
  Building2,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  FolderSymlink,
  Hammer,
  KeyRound,
  Lock,
  LoaderCircle,
  PowerOff,
  RotateCcw,
  ScrollText,
  Sparkles,
  Trash2,
  CircleMinus,
  BrushCleaning,
  Gauge,
} from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { api, errorText } from "../api";
import { t, tx, useT } from "../i18n";
import { cx } from "../lib/cx";
import { relativeTime, statusLabel } from "../lib/format";
import { hasHooks, isNew, loadsEverywhere, managedElsewhere, shortCount, unusedPlugin, unusedSkill } from "../lib/insights";
import { useBusyIds, useStore } from "../store";
import type { Item, McpServer } from "../types";
import { CopyButton, isInactive, loginCommand, pluginItem, TestClaudeServers, usageKey } from "./McpServers";
import { RowAgents } from "./Agents";
import { SessionPlanner } from "./SessionPlanner";
import { UsageInfo, useUsageNotice } from "./UsageNotice";
import { Button, card, KindIcon, Switch } from "./ui";

const byCost = (a: Item, b: Item) => (b.cost?.total ?? 0) - (a.cost?.total ?? 0);

const costOf = (list: Item[]) => list.reduce((n, i) => n + (i.cost?.total ?? 0), 0);
/** Rows an Unused section shows before Show more. */
const FIRST = 10;
/** Estimated tokens loaded per session, as a chip so it stands out from the muted detail line. */
function Tokens({ total }: { total?: number }) {
  const t = useT();
  if (!total) return null;
  return (
    <span className="inline-flex h-[18px] shrink-0 items-center gap-1 rounded-full border border-border-strong px-1.5 font-mono text-[11px] text-fg">
      <Gauge aria-hidden className="size-3" />
      {t("cleanup.tokens", { tokens: shortCount(total) })}
    </span>
  );
}

/** A set of ids (checkbox picks, open groups); `set` turns some on or off together, on a copy. */
function usePicked() {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const set = (ids: string[], on: boolean) =>
    setPicked((p) => {
      const next = new Set(p);
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });
  return { picked, set, clear: () => setPicked(new Set()) };
}

function Tick({ label, checked, some, disabled, onChange }: { label?: string; checked: boolean; some?: boolean; disabled?: boolean; onChange: () => void }) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      checked={checked}
      disabled={disabled}
      ref={(el) => {
        if (el) el.indeterminate = !!some && !checked;
      }}
      onChange={onChange}
      className="size-4 shrink-0 cursor-pointer accent-[var(--accent)] disabled:cursor-default"
    />
  );
}

function SelectAll({ ids, picked, set }: { ids: string[]; picked: Set<string>; set: (ids: string[], on: boolean) => void }) {
  const all = ids.length > 0 && ids.every((id) => picked.has(id));
  return (
    <label className="flex h-9 items-center gap-3 border-b border-border px-4 text-xs text-muted">
      <Tick checked={all} some={ids.some((id) => picked.has(id))} onChange={() => set(ids, !all)} />
      {t("cleanup.selectAll")}
    </label>
  );
}

function Section({
  anchor,
  title,
  icon: Icon,
  count,
  description,
  actions,
  children,
}: {
  anchor?: string;
  title: string;
  icon: typeof Lock;
  count?: number;
  description: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <section id={anchor} tabIndex={-1} aria-labelledby={id} className={cx(card, "shrink-0 scroll-mt-1 overflow-hidden outline-none")}>
      <header className={cx("flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3", !!children && "border-b border-border")}>
        <div className="min-w-0 flex-1">
          <h2 id={id} className="flex items-center gap-2 text-[13px] font-semibold">
            <Icon aria-hidden className="size-4 text-muted" />
            {title}
            {count !== undefined && <span className="font-mono text-xs font-normal text-muted">{count}</span>}
          </h2>
          <p className="mt-0.5 text-xs text-muted">{description}</p>
        </div>
        {actions && <div className="flex gap-2">{actions}</div>}
      </header>
      {children}
    </section>
  );
}

function Counting() {
  const t = useT();
  const progress = useStore((s) => s.usageProgress);
  return (
    <p className="flex items-center gap-1.5 px-4 py-4 text-[13px] text-muted">
      <LoaderCircle aria-hidden className="size-4 animate-spin" />
      {progress?.total ? t("cleanup.countingProgress", { percent: Math.floor((progress.read / progress.total) * 100) }) : t("cleanup.counting")}
    </p>
  );
}

/** One item: its name opens it in the Library; `lead` and `children` hold the controls; `cost` puts its token chip first. */
function Row({
  item,
  detail,
  cost,
  lead,
  inset,
  children,
}: {
  item: Item;
  detail?: ReactNode;
  cost?: boolean;
  lead?: ReactNode;
  inset?: boolean;
  children?: ReactNode;
}) {
  const reveal = useStore((s) => s.reveal);
  return (
    <li className={cx("flex min-h-12 items-center gap-3 py-2 pr-4", inset ? "pl-11" : "pl-4")}>
      {lead}
      <KindIcon kind={item.kind} className="size-4" />
      <div className="min-w-0 flex-1">
        <button type="button" onClick={() => reveal(item.id)} className="max-w-full truncate rounded text-left text-[13px] font-medium hover:underline">
          {item.name}
        </button>
        <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
          {cost && <Tokens total={item.cost?.total} />} <span className="truncate">{detail}</span>
        </p>
      </div>
      <RowAgents item={item} compact />
      {children}
    </li>
  );
}

/** Unused plugins (Turn off or Uninstall) or unused skills (Uninstall only); `rows` is null while uses are counted. */
function Unused({ kind, rows, recent }: { kind: "plugin" | "skill"; rows: Item[] | null; recent: number }) {
  const t = useT();
  const run = useStore((s) => s.run);
  const confirm = useStore((s) => s.confirm);
  const usage = useStore((s) => s.usage);
  const { picked, set, clear } = usePicked();
  const [more, setMore] = useState(false);
  const chosen = rows?.filter((i) => picked.has(i.id)) ?? [];
  const plugin = kind === "plugin";

  return (
    <Section
      anchor={`cleanup-${kind}s`}
      title={plugin ? t("cleanup.unused") : t("cleanup.unusedSkills")}
      icon={plugin ? BrushCleaning : ScrollText}
      count={rows?.length}
      description={tx(plugin ? "cleanup.unusedHelp" : "cleanup.unusedSkillsHelp", {
        tokens: <span className="font-mono font-medium text-fg">{shortCount(costOf(rows ?? []))}</span>,
      })}
      actions={
        rows && (
          <>
            {plugin && (
              <Button
                size="sm"
                disabled={!chosen.length}
                onClick={() => {
                  void run(chosen.map((i) => ({ itemId: i.id, action: "disable" as const })));
                  clear();
                }}
              >
                <PowerOff aria-hidden className="size-3.5" />
                {chosen.length ? t("cleanup.turnOffCount", { count: chosen.length }) : t("cleanup.turnOff")}
              </Button>
            )}
            <Button size="sm" variant="danger" disabled={!chosen.length} onClick={() => confirm({ type: "uninstall", items: chosen })}>
              <Trash2 aria-hidden className="size-3.5" />
              {chosen.length ? t("cleanup.uninstallCount", { count: chosen.length }) : t("cleanup.uninstall")}
            </Button>
          </>
        )
      }
    >
      {!rows ? (
        <Counting />
      ) : (
        <>
          <SelectAll ids={rows.map((i) => i.id)} picked={picked} set={set} />
          <ul className="divide-y divide-border">
            {(more ? rows : rows.slice(0, FIRST)).map((i) => (
              <Row
                key={i.id}
                item={i}
                cost
                detail={usage?.[i.id]?.lastUsed ? t("cleanup.lastUsed", { time: relativeTime(usage[i.id].lastUsed) }) : t("cleanup.noUses")}
                lead={<Tick label={t("cleanup.select", { name: i.name })} checked={picked.has(i.id)} onChange={() => set([i.id], !picked.has(i.id))} />}
              />
            ))}
          </ul>
          {rows.length > FIRST && (
            <button
              type="button"
              aria-expanded={more}
              onClick={() => setMore(!more)}
              className="flex h-9 w-full items-center gap-1.5 border-t border-border px-4 text-xs text-muted hover:bg-surface-hover hover:text-fg"
            >
              {more ? <ChevronDown aria-hidden className="size-3.5" /> : <ChevronRight aria-hidden className="size-3.5" />}
              {more ? t("detail.showLess") : t("detail.showMore")}
              {!more && <span className="font-mono">{rows.length - FIRST}</span>}
            </button>
          )}
          {recent > 0 && <p className="border-t border-border bg-surface-hover/50 px-4 py-2 text-xs text-muted">{t("cleanup.recent", { count: recent })}</p>}
        </>
      )}
    </Section>
  );
}

/** Plugins' MCP servers that wait for sign-in and weren't used, from the last MCP check; null until both are in. */
function useMcpWaiting(items: Item[]) {
  const mcp = useStore((s) => s.mcp);
  const mcpUsage = useStore((s) => s.mcpUsage);
  return mcp && mcpUsage
    ? mcp.servers.flatMap((s) => {
        const item = pluginItem(items, s);
        const key = usageKey(s);
        return !isInactive(s) && s.state === "needsAuth" && item?.enabled && key && !mcpUsage[key]?.uses ? [{ server: s, item }] : [];
      })
    : null;
}

function McpWaiting({ rows }: { rows: { server: McpServer; item: Item }[] | null }) {
  const t = useT();
  const mcp = useStore((s) => s.mcp);
  const usage = useStore((s) => s.usage);
  const run = useStore((s) => s.run);
  const { picked, set, clear } = usePicked();
  const ids = [...new Set(rows?.map((r) => r.item.id))];
  const chosen = ids.filter((id) => picked.has(id));

  return (
    <Section
      anchor="cleanup-mcp"
      title={t("cleanup.mcpWaiting")}
      icon={KeyRound}
      count={rows?.length}
      description={!mcp ? t("cleanup.mcpNotChecked") : `${t("cleanup.mcpWaitingHelp")} ${t("mcp.checked", { time: relativeTime(mcp.checkedAt) })}`}
      actions={
        rows?.length ? (
          <Button
            size="sm"
            disabled={!chosen.length}
            onClick={() => {
              void run(chosen.map((itemId) => ({ itemId, action: "disable" as const })));
              clear();
            }}
          >
            <PowerOff aria-hidden className="size-3.5" />
            {chosen.length ? t("cleanup.turnOffCount", { count: chosen.length }) : t("cleanup.turnOff")}
          </Button>
        ) : (
          <TestClaudeServers />
        )
      }
    >
      {!mcp ? null : !rows ? (
        <Counting />
      ) : (
        <>
          <SelectAll ids={ids} picked={picked} set={set} />
          <ul className="divide-y divide-border">
            {rows.map(({ server: s, item }) => {
              const uses = usage?.[item.id]?.uses;
              return (
                <li key={`${s.plugin}:${s.name}`} className="flex min-h-12 items-center gap-3 px-4 py-2">
                  <Tick label={t("cleanup.select", { name: item.name })} checked={picked.has(item.id)} onChange={() => set([item.id], !picked.has(item.id))} />
                  <KeyRound aria-hidden className="size-4 shrink-0 text-info" />
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => useStore.setState({ screen: "mcp", mcpQuery: s.name })}
                      className="max-w-full truncate rounded text-left font-mono text-xs font-medium hover:underline"
                    >
                      {s.name}
                    </button>
                    <p className="truncate text-xs text-muted">
                      {t("mcp.plugin", { name: item.name })}
                      {uses !== undefined && ` · ${uses ? t("cleanup.pluginUsed", { count: uses }) : t("cleanup.pluginUnused")}`}
                    </p>
                  </div>
                  <RowAgents item={item} compact />
                  <CopyButton text={loginCommand(s)} label={t("cleanup.copySignIn")} name={s.name} />
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Section>
  );
}

/** Skills deleted from their repo, one group per repo and commit, so a commit's message shows once. */
function Removed({ removed, busy, onError }: { removed: Item[]; busy: Set<string>; onError: (e: string) => void }) {
  const t = useT();
  const confirm = useStore((s) => s.confirm);
  const { picked, set } = usePicked();
  const { picked: open, set: setOpen } = usePicked();
  const free = removed.filter((i) => !busy.has(i.id));
  const chosen = free.filter((i) => picked.has(i.id));
  const groups = new Map<string, Item[]>();
  for (const i of removed) {
    const key = i.upstream?.commit ? `${i.upstream.repo}@${i.upstream.commit.sha}` : i.id;
    groups.set(key, [...(groups.get(key) ?? []), i]);
  }

  const commitLine = (i: Item) => {
    const c = i.upstream?.commit;
    if (!c) return i.statusDetail ?? statusLabel.removed;
    return (
      <>
        {tx("cleanup.removedIn", {
          commit: c.url ? (
            <button type="button" onClick={() => api.openChangelogLink(i.id, c.url!).catch((e) => onError(errorText(e)))} className="rounded font-mono text-info hover:underline">
              {c.sha.slice(0, 7)}
            </button>
          ) : (
            <span className="font-mono">{c.sha.slice(0, 7)}</span>
          ),
        })}
        {c.date && ` ${relativeTime(c.date)}`}
        {c.message && ` · ${c.message}`}
      </>
    );
  };
  const tick = (i: Item) => (
    <Tick label={t("cleanup.select", { name: i.name })} checked={picked.has(i.id)} disabled={busy.has(i.id)} onChange={() => set([i.id], !picked.has(i.id))} />
  );

  return (
    <Section
      anchor="cleanup-removed"
      title={t("cleanup.removed")}
      icon={CircleMinus}
      count={removed.length}
      description={t("cleanup.removedHelp")}
      actions={
        <Button size="sm" variant="danger" disabled={!chosen.length} onClick={() => confirm({ type: "uninstall", items: chosen })}>
          <Trash2 aria-hidden className="size-3.5" />
          {chosen.length ? t("cleanup.uninstallCount", { count: chosen.length }) : t("cleanup.uninstall")}
        </Button>
      }
    >
      <SelectAll ids={free.map((i) => i.id)} picked={picked} set={set} />
      <ul className="divide-y divide-border">
        {[...groups].map(([key, list]) => {
          if (list.length === 1) return <Row key={key} item={list[0]} detail={commitLine(list[0])} lead={tick(list[0])} />;
          const ids = list.filter((i) => !busy.has(i.id)).map((i) => i.id);
          const all = ids.length > 0 && ids.every((id) => picked.has(id));
          const isOpen = open.has(key);
          const repo = list[0].upstream!.repo;
          return (
            <li key={key}>
              <div className="flex min-h-12 items-center gap-3 px-4 py-2">
                <Tick label={t("cleanup.select", { name: repo })} checked={all} some={ids.some((id) => picked.has(id))} disabled={!ids.length} onChange={() => set(ids, !all)} />
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpen([key], !isOpen)}
                    className="flex max-w-full items-center gap-1.5 rounded text-left text-[13px] font-medium hover:underline"
                  >
                    {isOpen ? <ChevronDown aria-hidden className="size-4 shrink-0 text-muted" /> : <ChevronRight aria-hidden className="size-4 shrink-0 text-muted" />}
                    <span className="truncate">{repo}</span>
                    <span className="shrink-0 font-mono text-xs font-normal text-muted">{t("cleanup.skillCount", { count: list.length })}</span>
                  </button>
                  <p className="truncate text-xs text-muted">{commitLine(list[0])}</p>
                </div>
              </div>
              {isOpen && (
                <ul className="divide-y divide-border border-t border-border">
                  {list.map((i) => (
                    <Row key={i.id} item={i} cost lead={tick(i)} inset />
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

/** What there is to do, with a chip per section that jumps to it. */
function Summary({ jumps, free, counting }: { jumps: { anchor: string; title: string; count: number }[]; free: number; counting: boolean }) {
  const t = useT();
  const sections = jumps.length ? t("cleanup.summarySections", { count: jumps.length }) : null;
  const title = free ? t("cleanup.summaryTokens", { tokens: shortCount(free) }) : (sections ?? (counting ? t("cleanup.counting") : t("cleanup.summaryClear")));
  const jump = (anchor: string) => {
    const el = document.getElementById(anchor);
    el?.scrollIntoView({ block: "start" });
    el?.focus({ preventScroll: true });
  };
  return (
    <div className={cx(card, "flex shrink-0 flex-col gap-2 px-4 py-3")}>
      <p className="flex items-center gap-2 text-[13px]">
        {jumps.length || counting ? <Sparkles aria-hidden className="size-4 shrink-0 text-muted" /> : <CircleCheck aria-hidden className="size-4 shrink-0 text-muted" />}
        <span className="font-semibold">{title}</span>
        {free > 0 && sections && <span className="text-xs text-muted">· {sections}</span>}
      </p>
      {jumps.length > 0 && (
        <nav aria-label={t("cleanup.jumpTo")} className="flex flex-wrap gap-1.5 pl-6">
          {jumps.map((j) => (
            <button
              key={j.anchor}
              type="button"
              onClick={() => jump(j.anchor)}
              className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border-strong px-2.5 text-xs hover:bg-surface-hover"
            >
              {j.title}
              <span className="font-mono text-muted">{j.count}</span>
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}

/** Sections with nothing to do, one line each, then the organization's plugins folded into one line. */
function Clear({ lines, managed }: { lines: string[]; managed: Item[] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  // Only the ones that are on load in every session.
  const load = costOf(managed.filter(loadsEverywhere));
  if (!lines.length && !managed.length) return null;
  return (
    <section aria-label={t("cleanup.allClear")} className={cx(card, "shrink-0 overflow-hidden")}>
      <ul className="divide-y divide-border">
        {lines.map((l) => (
          <li key={l} className="flex min-h-10 items-center gap-3 px-4 py-2 text-[13px] text-muted">
            <CircleCheck aria-hidden className="size-4 shrink-0" />
            {l}
          </li>
        ))}
        {managed.length > 0 && (
          <li>
            <div className="flex min-h-10 items-center gap-3 px-4 py-1.5 text-[13px]">
              <Building2 aria-hidden className="size-4 shrink-0 text-muted" />
              <p className="flex min-w-0 flex-1 items-center gap-2">
                <span className="truncate">{t("cleanup.managedLine", { count: managed.length })}</span> <Tokens total={load} />
              </p>
              <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
                {open ? <ChevronDown aria-hidden className="size-3.5" /> : <ChevronRight aria-hidden className="size-3.5" />}
                {open ? t("cleanup.hide") : t("cleanup.show")}
              </Button>
            </div>
            {open && (
              <>
                <p className="border-t border-border px-4 py-2 text-xs text-muted">{t("cleanup.managedHelp")}</p>
                <ul className="divide-y divide-border border-t border-border">
                  {managed.map((i) => (
                    <Row key={i.id} item={i} cost detail={i.enabled === false ? t("cleanup.off") : t("cleanup.on")}>
                      <Lock role="img" aria-label={t("cleanup.locked")} className="size-4 shrink-0 text-muted" />
                    </Row>
                  ))}
                </ul>
              </>
            )}
          </li>
        )}
      </ul>
    </section>
  );
}

export function CleanUp() {
  const notice = useUsageNotice();
  const retryUsage = useStore((s) => !s.settings.pauseUsage && !!s.usageWarning && !s.usageProgress);
  const openUsageSettings = () => {
    const store = useStore.getState();
    store.setSettingsSection("general");
    store.setScreen("settings");
    requestAnimationFrame(() => document.getElementById("usage-index")?.focus());
  };
  const project = useStore((s) => s.scope.project);
  const t = useT();
  const items = useStore((s) => s.items);
  const usage = useStore((s) => s.usage);
  const run = useStore((s) => s.run);
  const [error, setError] = useState<string | null>(null);
  const busy = useBusyIds();

  // Unused ones, split into those to show and those installed too recently to judge.
  const now = Date.now();
  const unused = (test: typeof unusedPlugin) => {
    const all = usage ? items.filter((i) => test(i, usage)) : null;
    return all && { rows: all.filter((i) => !isNew(i, now)).sort(byCost), recent: all.filter((i) => isNew(i, now)).length };
  };
  const plugins = unused(unusedPlugin);
  const skills = unused(unusedSkill);
  const mcpRows = useMcpWaiting(items);
  const hooks = items.filter((i) => i.kind === "plugin" && hasHooks(i) && !managedElsewhere(i)).sort(byCost);
  const managed = items.filter((i) => i.kind === "plugin" && i.source === "synced").sort(byCost);
  const moved = items.filter((i) => i.status === "moved");
  const removed = items.filter((i) => i.status === "removed");

  const withRecent = (text: string, recent: number) => (recent ? `${text} ${t("cleanup.recent", { count: recent })}` : text);
  const clear = [
    plugins && !plugins.rows.length && withRecent(t("cleanup.allUsed"), plugins.recent),
    skills && !skills.rows.length && withRecent(t("cleanup.unusedSkillsNone"), skills.recent),
    mcpRows?.length === 0 && t("cleanup.mcpNone"),
    !hooks.length && t("cleanup.noHooks"),
    !moved.length && t("cleanup.noMoved"),
    !removed.length && t("cleanup.noRemoved"),
  ].filter((l): l is string => !!l);
  const jumps = [
    { anchor: "cleanup-plugins", title: t("cleanup.unused"), count: plugins?.rows.length ?? 0 },
    { anchor: "cleanup-skills", title: t("cleanup.unusedSkills"), count: skills?.rows.length ?? 0 },
    { anchor: "cleanup-mcp", title: t("cleanup.mcpWaiting"), count: mcpRows?.length ?? 0 },
    { anchor: "cleanup-hooks", title: t("cleanup.hooks"), count: hooks.length },
    { anchor: "cleanup-moved", title: t("cleanup.moved"), count: moved.length },
    { anchor: "cleanup-removed", title: t("cleanup.removed"), count: removed.length },
  ].filter((j) => j.count > 0);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 pb-4">
      {error && (
        <p role="alert" className="shrink-0 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-[13px] text-danger">
          {error}
        </p>
      )}

      <SessionPlanner key={project} project={project === "*" ? "" : project} />
      {notice ? (
        <div className={cx(card, "flex shrink-0 flex-wrap items-center gap-2 p-4")}>
          <div className="mr-auto min-w-48 flex-1">
            <UsageInfo />
            <p className="mt-1 text-xs text-muted">{t("usage.recovery")}</p>
          </div>
          {retryUsage && <Button size="sm" onClick={() => void useStore.getState().loadUsage()}>{t("usage.retry")}</Button>}
          <Button size="sm" onClick={openUsageSettings}>{t("usage.settings")}</Button>
        </div>
      ) : <Summary jumps={jumps} free={costOf([...(plugins?.rows ?? []), ...(skills?.rows ?? [])])} counting={!usage} />}
      {!notice && (!plugins || plugins.rows.length > 0) && <Unused kind="plugin" rows={plugins?.rows ?? null} recent={plugins?.recent ?? 0} />}
      {!notice && !!skills?.rows.length && <Unused kind="skill" rows={skills.rows} recent={skills.recent} />}
      {!notice && !(mcpRows?.length === 0) && <McpWaiting rows={mcpRows} />}

      {hooks.length > 0 && (
        <Section anchor="cleanup-hooks" title={t("cleanup.hooks")} icon={Hammer} count={hooks.length} description={t("cleanup.hooksHelp")}>
          <ul className="divide-y divide-border">
            {hooks.map((i) => (
              <Row
                key={i.id}
                item={i}
                cost
                detail={[t("cleanup.hookEvents", { count: i.children.filter((c) => c.kind === "hook").length }), i.isMod && t("cleanup.mod")].filter(Boolean).join(" · ")}
              >
                {i.enabled !== null && (
                  <Switch
                    label={t("cleanup.enabled", { name: i.name })}
                    checked={i.enabled}
                    disabled={busy.has(i.id)}
                    onChange={() => void run([{ itemId: i.id, action: i.enabled ? "disable" : "enable" }])}
                  />
                )}
              </Row>
            ))}
          </ul>
        </Section>
      )}

      {moved.length > 0 && (
        <Section
          anchor="cleanup-moved"
          title={t("cleanup.moved")}
          icon={FolderSymlink}
          count={moved.length}
          description={t("cleanup.movedHelp")}
          actions={
            moved.length > 1 ? (
              <Button size="sm" onClick={() => void run(moved.filter((i) => !busy.has(i.id)).map((i) => ({ itemId: i.id, action: "reinstall" as const })))}>
                <RotateCcw aria-hidden className="size-3.5" />
                {t("cleanup.reinstallAll")}
              </Button>
            ) : undefined
          }
        >
          <ul className="divide-y divide-border">
            {moved.map((i) => (
              <Row
                key={i.id}
                item={i}
                detail={i.upstream ? t("cleanup.nowAt", { location: i.upstream.folder ? `${i.upstream.repo}/${i.upstream.folder}` : i.upstream.repo }) : i.statusDetail}
              >
                <Button size="sm" disabled={busy.has(i.id)} onClick={() => void run([{ itemId: i.id, action: "reinstall" }])}>
                  <RotateCcw aria-hidden className="size-3.5" />
                  {t("cleanup.reinstall")}
                </Button>
              </Row>
            ))}
          </ul>
        </Section>
      )}

      {removed.length > 0 && <Removed removed={removed} busy={busy} onError={setError} />}
      <Clear lines={clear} managed={managed} />
    </div>
  );
}
