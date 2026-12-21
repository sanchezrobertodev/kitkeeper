import {
  BrushCleaning,
  ChevronRight,
  CircleAlert,
  CircleArrowUp,
  FolderSymlink,
  Gauge,
  LoaderCircle,
  Server,
  TrendingUp,
} from "lucide-react";
import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { dateFormat, locale, t as tt, useT } from "../i18n";
import { cx } from "../lib/cx";
import { kindLabel, relativeTime } from "../lib/format";
import { loadsEverywhere, loadsTwice, sessionTokens, shortCount, unusedItem } from "../lib/insights";
import type { SortKey } from "../lib/prefs";
import { updateSummary, useStore } from "../store";
import type { Item, Kind } from "../types";
import { Button, card } from "./ui";
import { isInactive, isProblem, mcpMeta } from "./McpServers";

import { AgentCounts } from "./Agents";
import { useUsageNotice } from "./UsageNotice";

const TOP = 8;

function Tile({
  title,
  icon: Icon,
  children,
  actions,
  className,
}: {
  title: string;
  icon: typeof Gauge;
  children: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cx(card, "flex flex-col p-4", className)}>
      <h2 id={id} className="mb-3 flex items-center gap-2 text-[11px] font-semibold tracking-wider text-muted uppercase">
        <Icon aria-hidden className="size-4" />
        {title}
      </h2>
      <div className="flex-1">{children}</div>
      {actions && <div className="mt-4 flex flex-wrap gap-2">{actions}</div>}
    </section>
  );
}

function Big({ value, label, tone }: { value: ReactNode; label: string; tone?: string }) {
  return (
    <p>
      <span className={cx("block text-3xl font-semibold tracking-tight tabular-nums", tone)}>{value}</span>
      <span className="text-[13px] text-muted">{label}</span>
    </p>
  );
}

const spinner = <LoaderCircle aria-hidden className="my-1 size-6 animate-spin text-muted" />;

/** A number tile in the top row. With `onOpen`, the whole tile opens the place where you act on it. */
function Stat({
  title,
  icon: Icon,
  value,
  tone,
  label,
  detail,
  onOpen,
}: {
  title: string;
  icon: typeof Gauge;
  value: ReactNode;
  tone?: string;
  label: string;
  detail?: ReactNode;
  onOpen?: () => void;
}) {
  const body = (
    <>
      {/* Titles wrap rather than cut off: at the minimum window a tile is about 156px wide. */}
      <span className="mb-2 flex items-start gap-2 text-[11px] font-semibold tracking-wider text-muted uppercase">
        <Icon aria-hidden className="size-4 shrink-0" />
        <span className="min-w-0 flex-1">{title}</span>
        {onOpen && <ChevronRight aria-hidden className="size-4 shrink-0" />}
      </span>
      <span className={cx("block text-2xl font-semibold tracking-tight tabular-nums", tone)}>{value}</span>
      <span className="block text-[13px] text-muted">{label}</span>
      {detail && <span className="mt-1 block text-xs text-muted">{detail}</span>}
    </>
  );
  const box = cx(card, "flex min-w-0 flex-col p-4 text-left");
  return onOpen ? (
    <button type="button" onClick={onOpen} className={cx(box, "transition-colors duration-100 hover:border-border-strong")}>
      {body}
    </button>
  ) : (
    <div className={box}>{body}</div>
  );
}

/** "52 skills · 4 plugins", leaving out kinds with none. */
function byKind(items: Item[]): string {
  const plugins = items.filter((i) => i.kind === "plugin").length;
  return [
    plugins && tt("overview.pluginCount", { count: plugins }),
    items.length - plugins && tt("cleanup.skillCount", { count: items.length - plugins }),
  ]
    .filter(Boolean)
    .join(" · ");
}

interface Bar {
  id: string;
  name: string;
  kind: Kind;
  value: number;
  /** The value as shown at the bar's tip. */
  text: string;
  /** Shown on hover and focus, and read as the row's description. */
  detail: string;
}

/** Ranked horizontal bars in the accent, largest first, value at each tip. A row opens its item in the Library. */
function RankedBars({ label, rows }: { label: string; rows: Bar[] }) {
  const reveal = useStore((s) => s.reveal);
  const id = useId();
  const max = Math.max(1, ...rows.map((r) => r.value));
  const names = rows.map((r) => r.name);
  return (
    <ol aria-label={label} className="mt-4 space-y-0.5">
      {rows.map((r, i) => (
        <li key={r.id}>
          <button
            type="button"
            onClick={() => reveal(r.id)}
            aria-describedby={`${id}-${i}`}
            className="group relative grid w-full grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-center gap-3 rounded-md px-1.5 py-1 text-left text-xs transition-colors duration-100 hover:bg-surface-hover focus-visible:bg-surface-hover"
          >
            <span className="truncate">
              {r.name}
              {/* A plugin and a skill can share a name. */}
              {names.indexOf(r.name) !== names.lastIndexOf(r.name) && <span className="text-muted"> · {kindLabel[r.kind]}</span>}
            </span>
            <span className="flex min-w-0 items-center gap-2">
              {/* Leaves 56px for the value, so the longest bar's label still fits. */}
              <span
                aria-hidden
                className="h-2.5 shrink-0 rounded-e-[4px] bg-accent transition-opacity duration-100 group-hover:opacity-80"
                style={{ width: `max(2px, calc((100% - 56px) * ${r.value / max}))` }}
              />
              <span className="font-mono text-muted tabular-nums">{r.text}</span>
            </span>
            <span
              id={`${id}-${i}`}
              aria-hidden
              className="pointer-events-none absolute bottom-full left-[40%] z-10 mb-1 rounded-md border border-card-border bg-surface px-2 py-1 whitespace-nowrap opacity-0 shadow-lg transition-opacity duration-100 group-hover:opacity-100 group-focus-visible:opacity-100"
            >
              <span className="font-semibold">{r.text}</span> <span className="text-muted">{r.detail}</span>
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}

/** Uses per day for the last 30 days, oldest first, with dates. Hover a day, or focus the chart and use the arrow keys, to read it. */
function Trend({ daily }: { daily: number[] }) {
  const t = useT();
  const [day, setDay] = useState<number | null>(null);
  const max = Math.max(1, ...daily);
  const last = daily.length - 1;
  // Usage is bucketed by UTC day (usage.rs).
  const date = (i: number) => dateFormat({ month: "short", day: "numeric", timeZone: "UTC" }).format(Date.now() - (last - i) * 86_400_000);
  const busiest = daily.reduce((best, n, i) => (n > daily[best] ? i : best), 0);
  const total = daily.reduce((a, b) => a + b, 0);
  const onKey = (e: KeyboardEvent) => {
    const step = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (!step) return;
    e.preventDefault();
    setDay((d) => Math.min(last, Math.max(0, (d ?? (step > 0 ? -1 : daily.length)) + step)));
  };
  return (
    <div className="mt-4">
      <div
        tabIndex={0}
        role="group"
        aria-label={total ? t("sparkline.label", { count: total, day: date(busiest), max: daily[busiest] }) : t("sparkline.none")}
        onKeyDown={onKey}
        onMouseLeave={() => setDay(null)}
        onBlur={() => setDay(null)}
        className="flex h-14 items-end gap-0.5 border-b border-border"
      >
        {daily.map((n, i) => (
          <div key={i} onMouseEnter={() => setDay(i)} className="flex h-full flex-1 items-end">
            <span
              className={cx("block w-full rounded-t-[2px] bg-accent transition-opacity duration-100", day !== null && day !== i && "opacity-50")}
              style={{ height: n ? `max(2px, ${(n / max) * 100}%)` : 0 }}
            />
          </div>
        ))}
      </div>
      <div aria-hidden className="mt-1 flex justify-between text-[11px] text-muted">
        <span>{date(0)}</span>
        <span>{date(Math.floor(daily.length / 2))}</span>
        <span>{date(last)}</span>
      </div>
      <p aria-live="polite" className="mt-1 h-4 text-xs text-muted">
        {day !== null && t("overview.dayUses", { count: daily[day], day: date(day) })}
      </p>
    </div>
  );
}

export function Overview() {
  const t = useT();
  const items = useStore((s) => s.items);
  const usage = useStore((s) => s.usage);
  const progress = useStore((s) => s.usageProgress);
  const notice = useUsageNotice();
  const mcp = useStore((s) => s.mcp);
  const mcpBusy = useStore((s) => s.mcpBusy);
  const connectors = useStore((s) => s.connectors.claude);
  const busy = useStore((s) => s.busy);
  const checkedAt = useStore((s) => s.checkedAt);
  const browse = useStore((s) => s.browse);
  const setScreen = useStore((s) => s.setScreen);

  if (!items.length)
    return (
      <div className={cx(card, "mx-5 mb-4 flex flex-1 items-center justify-center gap-2 text-[13px] text-muted")}>
        {busy === "scanning" ? (
          <>
            <LoaderCircle aria-hidden className="size-4 animate-spin" />
            {t("overview.scanning")}
          </>
        ) : (
          t("overview.noItems")
        )}
      </div>
    );

  const { available: pending, automatic, incomplete, manual } = updateSummary(items);
  const tokens = sessionTokens(items);
  const twice = loadsTwice(items).size;
  const heavy = items
    .filter((i) => loadsEverywhere(i) && i.cost?.total)
    .sort((a, b) => (b.cost?.total ?? 0) - (a.cost?.total ?? 0))
    .slice(0, TOP);
  // usage.rs credits uses by kind and name, so installs that share both report the same uses: count them once.
  // An install outside projects sees every transcript, so its uses already hold its project copies' uses.
  const groups = new Map<string, typeof items>();
  for (const i of items) {
    const key = `${i.kind}:${i.name}`;
    groups.set(key, [...(groups.get(key) ?? []), i]);
  }
  // shortcut: same-named project items each count their own project, so nested project folders count twice; move this into usage.rs if that shows up.
  const counted = [...groups.values()].flatMap((g) => g.find((i) => i.source !== "project") ?? g);
  const used = usage
    ? counted
        .filter((i) => usage[i.id]?.uses)
        .sort((a, b) => usage[b.id].uses - usage[a.id].uses)
        .slice(0, TOP)
    : [];
  const totalUses = usage ? counted.reduce((n, i) => n + (usage[i.id]?.uses ?? 0), 0) : 0;
  // All uses per day, for the 30-day trend.
  const daily = Array.from({ length: 30 }, (_, d) => counted.reduce((n, i) => n + (usage?.[i.id]?.daily[d] ?? 0), 0));
  // Same rule as Clean Up and the Library's Unused filter.
  const unused = usage ? items.filter((i) => unusedItem(i, usage)) : null;
  const unusedTokens = unused?.reduce((n, i) => n + (i.cost?.total ?? 0), 0) ?? 0;
  const withIssues = items.filter((i) => i.issues.length);
  const moved = items.filter((i) => i.status === "moved").length;
  const removed = items.filter((i) => i.status === "removed").length;
  const active = mcp?.servers.filter((s) => !isInactive(s)) ?? [];
  const problems = active.filter(isProblem).sort((a, b) => mcpMeta[a.state].order - mcpMeta[b.state].order);
  const inactive = (mcp?.servers.length ?? 0) - active.length;
  // Updates and upstream changes are only known once a check has run since the last scan.
  const notChecked = { value: busy === "checking" ? spinner : "–", label: busy === "checking" ? t("toolbar.checking") : t("overview.notChecked") };

  const sortBy = (key: SortKey) => {
    useStore.setState({ sort: { key, desc: true } });
    browse({});
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">
      <AgentCounts />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3">
        {!checkedAt ? (
          <Stat title={t("overview.updates")} icon={CircleArrowUp} {...notChecked} />
        ) : pending.length ? (
          <Stat
            title={t("overview.updates")}
            icon={CircleArrowUp}
            value={pending.length}
            tone="text-warn"
            label={t("overview.pending", { count: pending.length })}
            detail={manual.length ? `${t("toolbar.review", { count: automatic.length })} · ${t("tray.manual", { count: manual.length })}` : byKind(pending)}
            onOpen={() => browse({ statuses: ["updateAvailable"] })}
          />
        ) : (
          <Stat
            title={t("overview.updates")}
            icon={CircleArrowUp}
            value={t("overview.none")}
            label={t(incomplete.length ? "tray.partial" : "overview.upToDate")}
            onOpen={incomplete.length ? () => browse({ statuses: ["error", "unknown", "unchecked"] }) : undefined}
            detail={t("overview.checked", { time: relativeTime(checkedAt) })}
          />
        )}

        <Stat
          title={t("rail.mcp")}
          icon={Server}
          value={mcp ? problems.length || active.length : mcpBusy ? spinner : "–"}
          tone={problems.length ? "text-danger" : undefined}
          label={
            !mcp
              ? mcpBusy
                ? t("mcp.checking")
                : t("overview.notChecked")
              : problems.length
                ? t("overview.mcpAttention", { count: problems.length, total: active.length })
                : active.length ? t("overview.mcpConnected", { count: active.length }) : t("overview.noActiveServers")
          }
          detail={[
            ...new Set(problems.map((s) => t(mcpMeta[s.state].label))),
            inactive > 0 && t("overview.inactiveServers", { total: inactive }),
            connectors && `${t("integrations.connectors")} · ${connectors.length}`,
          ].filter(Boolean).join(" · ")}
          onOpen={() => { useStore.getState().setMcpQuery(""); setScreen("mcp"); }}
        />

        {withIssues.length ? (
          <Stat
            title={t("overview.health")}
            icon={CircleAlert}
            value={withIssues.length}
            tone="text-danger"
            label={t("overview.withIssues", { count: withIssues.length })}
            detail={
              <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
                <span className="max-w-full truncate font-mono">{withIssues[0].name}</span>
                <span className="inline-flex shrink-0 items-center gap-1 rounded border border-danger/35 bg-danger/10 px-1.5 text-[11px] font-medium text-danger">
                  <CircleAlert aria-hidden className="size-3" />
                  {t(`healthShort.${withIssues[0].issues[0].code}`)}
                </span>
              </span>
            }
            onOpen={() => browse({ flags: ["issues"] })}
          />
        ) : (
          <Stat title={t("overview.health")} icon={CircleAlert} value={t("overview.none")} label={t("overview.noIssues")} />
        )}

        {!checkedAt ? (
          <Stat title={t("overview.changed")} icon={FolderSymlink} {...notChecked} />
        ) : moved + removed ? (
          <Stat
            title={t("overview.changed")}
            icon={FolderSymlink}
            value={moved + removed}
            label={
              moved && removed
                ? t("overview.changedCounts", { moved, removed })
                : moved
                  ? t("overview.movedUpstream", { count: moved })
                  : t("overview.removedUpstream", { count: removed })
            }
            onOpen={() => setScreen("cleanup")}
          />
        ) : (
          <Stat title={t("overview.changed")} icon={FolderSymlink} value={t("overview.none")} label={t("overview.noChanges")} />
        )}

        <Stat
          title={t("filters.unused")}
          icon={BrushCleaning}
          value={unused ? unused.length : notice ? "–" : spinner}
          label={
            unused
              ? t("overview.unused", { count: unused.length })
              : notice ? notice : progress?.total
                ? t("cleanup.countingProgress", { percent: Math.floor((progress.read / progress.total) * 100) })
                : t("cleanup.counting")
          }
          detail={unused?.length ? `${byKind(unused)} · ${t("overview.perSession", { tokens: shortCount(unusedTokens) })}` : undefined}
          onOpen={unused?.length ? () => setScreen("cleanup") : undefined}
        />
      </div>

      <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(340px,1fr))] gap-3">
        <Tile
          title={t("overview.context")}
          icon={Gauge}
          actions={
            <Button size="sm" onClick={() => sortBy("cost")}>
              {t("overview.sortByCost")}
            </Button>
          }
        >
          <Big value={`≈${shortCount(tokens)}`} label={t("overview.tokensLabel")} />
          {heavy.length > 0 && (
            <RankedBars
              label={t("overview.heaviest")}
              rows={heavy.map((i) => ({
                id: i.id,
                name: i.name,
                kind: i.kind,
                value: i.cost?.total ?? 0,
                text: `≈${shortCount(i.cost?.total ?? 0)}`,
                detail: t("overview.share", { percent: Math.round(((i.cost?.total ?? 0) / Math.max(1, tokens)) * 100) }),
              }))}
            />
          )}
          {twice > 0 && (
            <p className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-2 text-xs text-muted">
              {t("overview.twice", { count: twice })}
              <Button size="sm" variant="ghost" onClick={() => browse({ flags: ["twice"] })}>
                {t("overview.showThem")}
              </Button>
            </p>
          )}
        </Tile>

        <Tile
          title={t("overview.mostUsed")}
          icon={TrendingUp}
          actions={
            used.length > 0 && (
              <Button size="sm" onClick={() => sortBy("uses")}>
                {t("overview.sortByUses")}
              </Button>
            )
          }
        >
          {notice ? <p className="text-sm text-muted">{notice}</p> : usage ? (
            <>
              <Big value={totalUses.toLocaleString(locale())} label={t("overview.usesLabel", { count: totalUses })} />
              <Trend daily={daily} />
              {used.length > 0 && (
                <RankedBars
                  label={t("overview.topUsed")}
                  rows={used.map((i) => ({
                    id: i.id,
                    name: i.name,
                    kind: i.kind,
                    value: usage[i.id].uses,
                    text: String(usage[i.id].uses),
                    detail: t("detail.lastUsed", { time: relativeTime(usage[i.id].lastUsed) }),
                  }))}
                />
              )}
            </>
          ) : (
            <p className="flex items-center gap-1.5 text-[13px] text-muted">
              <LoaderCircle aria-hidden className="size-4 animate-spin" />
              {progress?.total ? t("cleanup.countingProgress", { percent: Math.floor((progress.read / progress.total) * 100) }) : t("cleanup.counting")}
            </p>
          )}
        </Tile>
      </div>
    </div>
  );
}
