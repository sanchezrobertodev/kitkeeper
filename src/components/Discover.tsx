import { choices, clients, itemClients, projectInventory } from "../lib/inventory";
import { ClientLabel } from "./Agents";
import { AgentIcon } from "./AgentIcon";
import { FindSkills } from "./Operations";
import {
  Activity,
  ArrowRightLeft,
  CircleAlert,
  CircleDashed,
  CircleHelp,
  Code,
  Compass,
  Database,
  Eye,
  EyeOff,
  FlaskConical,
  GraduationCap,
  Landmark,
  ListChecks,
  LoaderCircle,
  MapPin,
  Megaphone,
  Package,
  Palette,
  Plus,
  Puzzle,
  Rocket,
  Scale,
  Shield,
  Sigma,
  Sparkles,
  Tag,
  TestTube,
  TrendingUp,
  Users,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { memo, useDeferredValue, useEffect, useState, type ReactNode } from "react";
import { useT } from "../i18n";
import { cx } from "../lib/cx";
import { shortCount } from "../lib/insights";
import { useBusyIds, useStore } from "../store";
import type { CatalogContents, CatalogEntry } from "../types";
import { Group, toggle } from "./FilterSidebar";
import { RiskChip } from "./ReviewSheet";
import { AnthropicMark, Button, card, IconButton } from "./ui";

type View = "all" | "new" | "hidden";
type Sort = "name" | "lightest";

/** The category of entries that have none. */
const NONE = "-";
const categoryKey = (e: CatalogEntry) => e.category?.trim().toLowerCase() || NONE;
/** "business-growth" → "Business growth"; catalogs spell categories their own way. */
const categoryLabel = (key: string) => key.charAt(0).toUpperCase() + key.slice(1).replace(/[-_]+/g, " ");
/** Icons for the categories the common marketplaces use; any other gets a tag, and "No category" a dashed circle. */
const categoryIcons: Record<string, LucideIcon> = {
  development: Code,
  productivity: ListChecks,
  database: Database,
  monitoring: Activity,
  security: Shield,
  design: Palette,
  compliance: Scale,
  research: FlaskConical,
  deployment: Rocket,
  leadership: Users,
  marketing: Megaphone,
  automation: Workflow,
  learning: GraduationCap,
  finance: Landmark,
  product: Package,
  testing: TestTube,
  location: MapPin,
  math: Sigma,
  migration: ArrowRightLeft,
  "business-growth": TrendingUp,
};
const categoryIcon = (key: string) => (key === NONE ? CircleDashed : (categoryIcons[key] ?? Tag));

const words = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean);

/** Every word of the search appears in the name, description, category, author, marketplace, keywords or a skill's name. */
function matches(e: CatalogEntry, query: string) {
  const ws = words(query);
  if (!ws.length) return true;
  const text = [e.name, e.description, e.category, e.author, e.marketplace, ...e.keywords, ...(e.contents?.children.map((c) => c.name) ?? [])]
    .join(" ")
    .toLowerCase();
  return ws.every((w) => text.includes(w));
}

/** How many entries have each key. */
function tally(entries: CatalogEntry[], key: (e: CatalogEntry) => string) {
  const counts = new Map<string, number>();
  for (const e of entries) counts.set(key(e), (counts.get(key(e)) ?? 0) + 1);
  return counts;
}

function Empty({ icon: Icon, title, hint, children }: { icon: typeof Compass; title: string; hint?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 p-8 text-center">
      <Icon aria-hidden className="size-8 text-muted" />
      <p className="font-medium">{title}</p>
      {hint && <p className="max-w-sm text-[13px] text-muted">{hint}</p>}
      {children}
    </div>
  );
}

/** What a row flags: what runs without asking. Scripts only show in the review, as they usually run behind a permission prompt. */
const rowRisks = (c: CatalogContents | null) => (c?.risks ?? []).filter((r) => r.kind !== "scripts");

/**
 * The list's columns: name, category (when the list is wide enough), description, cost, what runs without asking, hide and
 * install. Rows are subgrids, so every column lines up and Install always fits.
 */
const columns =
  "grid grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto_auto_auto_auto] gap-x-3 @min-[56rem]:grid-cols-[minmax(0,13rem)_auto_minmax(0,1fr)_auto_auto_auto_auto]";
const rowCls = "col-span-full grid grid-cols-subgrid items-center px-4";
const categoryCell = "hidden max-w-36 min-w-0 items-center gap-1.5 text-xs text-muted @min-[56rem]:flex";

/** A placeholder bar; callers add its size, corners and colour, as cx doesn't override classes. */
const bar = "animate-pulse";
const cell = `${bar} rounded bg-surface-2`;

/** Stands in for the rows while the marketplaces are read, in the list's own columns. */
function SkeletonRows() {
  return (
    <div aria-hidden className={cx(columns, "min-h-0 flex-1 content-start divide-y divide-border overflow-hidden")}>
      {Array.from({ length: 12 }, (_, i) => (
        <div key={i} className={cx(rowCls, "h-11")}>
          <span className={cx(cell, "h-3", ["w-28", "w-36", "w-24"][i % 3])} />
          <span className={cx(cell, "hidden h-2.5 w-20 @min-[56rem]:block")} />
          <span className={cx(cell, "h-2.5", ["w-4/5", "w-3/5", "w-2/3", "w-1/2"][i % 4])} />
          <span className={cx(cell, "h-2.5 w-8")} />
          <span className={cx(cell, "h-2.5 w-6")} />
          <span className="size-8" />
          <span className={cx(bar, "h-7 w-16 rounded-lg bg-surface-2")} />
        </div>
      ))}
    </div>
  );
}

// Memo: typing and job output re-render the list, and most rows haven't changed.
const Row = memo(function Row({ entry, contents, installing, fresh, hidden }: { entry: CatalogEntry; contents: CatalogContents | null; installing: boolean; fresh: boolean; hidden: boolean }) {
  const t = useT();
  const confirm = useStore((s) => s.confirm);
  const setHidden = useStore((s) => s.setHidden);
  const review = () => {
    const state = useStore.getState();
    if (state.scope.agent !== "claude") state.setScope({ agent: "claude", filter: "any" });
    confirm({ type: "install", entry });
  };
  const cost = contents?.cost?.total;
  const key = categoryKey(entry);
  const category = key === NONE ? null : categoryLabel(key);
  const CategoryIcon = categoryIcon(key);
  const about = [entry.marketplace, category, entry.author && t("discover.by", { author: entry.author })].filter(Boolean).join(" · ");
  return (
    <li className={cx(rowCls, "group min-h-11 py-1.5")}>
      <span className="flex min-w-0 items-center gap-2">
        <button type="button" onClick={review} title={about} className="min-w-0 truncate rounded text-left text-[13px] font-medium hover:underline">
          {entry.name}
        </button>
        {entry.byAnthropic && <AnthropicMark />}
        {fresh && (
          <span title={t("discover.newHint")} className="shrink-0 rounded-md bg-nav-active px-1.5 text-[11px] font-medium text-nav-active-fg">
            {t("discover.new")}
          </span>
        )}
      </span>
      <span className={categoryCell}>
        {category && (
          <>
            <CategoryIcon aria-hidden className="size-3.5 shrink-0" />
            <span className="truncate">{category}</span>
          </>
        )}
      </span>
      <p className="line-clamp-2 min-w-0 text-xs break-words text-muted" title={entry.description ?? undefined}>
        {entry.description}
      </p>
      <span className="text-right font-mono text-[11px] text-muted">{cost ? `≈${shortCount(cost)}` : "–"}</span>
      <span className="flex items-center gap-0.5">
        {contents ? (
          rowRisks(contents).map((r) => <RiskChip key={r.kind} risk={r} tone="info" iconOnly />)
        ) : (
          <span title={entry.from?.startsWith("github.com/") ? t("discover.unknownLookUp") : t("discover.unknownShort")} className="flex items-center gap-1 text-[11px] text-muted">
            <CircleHelp aria-hidden className="size-3.5 shrink-0" />
            {t("discover.unknownTiny")}
          </span>
        )}
      </span>
      <IconButton
        label={t(hidden ? "discover.unhideName" : "discover.hideName", { name: entry.name })}
        onClick={() => setHidden([entry.id], !hidden)}
        className={cx("size-8", !hidden && "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100")}
      >
        {hidden ? <Eye aria-hidden className="size-4" /> : <EyeOff aria-hidden className="size-4" />}
      </IconButton>
      <Button size="sm" variant="ghost" disabled={installing} onClick={review} aria-label={t("discover.installName", { name: entry.name })} className="justify-self-end">
        {installing ? <LoaderCircle aria-hidden className="size-3.5 animate-spin" /> : <Plus aria-hidden className="size-3.5" />}
        {installing ? t("discover.installing") : t("discover.install")}
      </Button>
    </li>
  );
});

/** The search field and results must describe the same catalog, including in All agents. */
export function useMarketplace() {
  return useStore((s) => s.screen === "discover" && s.scope.agent !== "codex" && s.scope.agent !== "cursor" &&
    choices(s.raw, s.inventory, s.settings).includes("claude"));
}

/** Plugins your marketplaces list that you haven't installed, each with a review before it installs. */
export function Discover() {
  const t = useT();
  const agent = useStore((s) => s.scope.agent);
  const raw = useStore((s) => s.raw);
  const inventory = useStore((s) => s.inventory);
  const settings = useStore((s) => s.settings);
  const available = choices(raw, inventory, settings);
  const setScope = useStore((s) => s.setScope);
  const query = useStore((s) => s.discoverQuery).trim().toLowerCase();
  const marketplace = useMarketplace();
  if (marketplace) {
    return <>
      {agent !== "claude" && <p className="mx-5 mb-3 flex items-center gap-2 text-xs text-muted">
        <AgentIcon agent="claude" />{t("discover.target")}
      </p>}
      <Marketplace />
    </>;
  }
  const rows = projectInventory(raw, inventory, { agent: "all", project: "*", filter: "any" });
  const personal = agent === "cursor" || agent === "codex";
  const other = rows.filter((i) => i.kind === "skill" && (!personal || !itemClients(i, "*").includes(agent))
    && [i.name, i.description, i.path].some((v) => v?.toLowerCase().includes(query)));
  return <section className="mx-5 mb-4 min-h-0 flex-1 overflow-auto">
    <div className={card + " mb-3 flex flex-wrap items-center gap-3 p-4"}>
      <AgentIcon agent={agent} className="size-6" />
      <div className="mr-auto">
        <h2 className="text-sm font-medium">{personal ? clients[agent] : t("agents.all")} · {t("filters.skills")}</h2>
        <p className="text-xs text-muted">{t("discover.other")}</p>
      </div>
      {personal ? <FindSkills key={agent} /> : available.map((a) => a !== "all" && <Button key={a} onClick={() => setScope({agent:a})}>{clients[a]}</Button>)}
    </div>
    <div className={card + " overflow-hidden"}>
      <h3 className="px-4 py-3 text-sm font-medium">{t("discover.local")} · {other.length}</h3>
      {!other.length && <div className="flex flex-wrap items-center gap-3 px-4 pb-4 text-[13px] text-muted">
        <p>{t(query ? "discover.noSkills" : "discover.noneLocal")}</p>
        {query && <Button size="sm" onClick={() => {
          useStore.getState().setDiscoverQuery("");
          document.getElementById("toolbar-search")?.focus();
        }}>{t("toolbar.clearSearch")}</Button>}
      </div>}
      {other.map((i) => <button type="button" key={i.id} className="flex w-full items-center gap-3 border-t border-border px-4 py-3 text-left hover:bg-surface-hover"
        onClick={() => {
          setScope({ agent: "all", project: "*", filter: "any" });
          useStore.getState().reveal(i.id);
        }}>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{i.name}</span>
          <span className="block truncate text-xs text-muted">{i.description || i.path}</span>
        </span>
        <ClientLabel item={i} allProjects />
      </button>)}
    </div>
  </section>;
}

function Marketplace() {
  const t = useT();
  const catalog = useStore((s) => s.catalog);
  const error = useStore((s) => s.catalogError);
  const items = useStore((s) => s.raw);
  const installing = useBusyIds("install");
  const revision = useStore((s) => s.catalogRevision);
  const checking = useStore((s) => s.busy === "checking");
  const hiddenIds = useStore((s) => s.discoverHidden);
  const newIds = useStore((s) => s.catalogNew);
  const looked = useStore((s) => s.catalogLooked);
  const query = useDeferredValue(useStore((s) => s.discoverQuery));
  const setQuery = useStore((s) => s.setDiscoverQuery);
  const [view, setView] = useState<View>("all");
  const [sort, setSort] = useState<Sort>("name");
  const [categories, setCategories] = useState<string[]>([]);
  const [marketplaces, setMarketplaces] = useState<string[]>([]);

  // A check refreshes the marketplaces, so their lists are read again after one.
  useEffect(() => {
    if (!checking) void useStore.getState().loadCatalog();
  }, [revision, checking]);

  const installed = new Set(items.filter((i) => i.kind === "plugin").map((i) => `${i.name}@${i.origin}`));
  const hidden = new Set(hiddenIds);
  const fresh = new Set(newIds);
  const available = (catalog ?? []).filter((e) => !installed.has(e.id)).sort((a, b) => a.name.localeCompare(b.name));

  const inView = (e: CatalogEntry, v: View) => (v === "hidden" ? hidden.has(e.id) : !hidden.has(e.id) && (v === "all" || fresh.has(e.id)));
  // Each column section counts what the others (and the search) leave, as the Library's filters do.
  const keep = (e: CatalogEntry, skip?: "view" | "category" | "marketplace") =>
    (skip === "view" || inView(e, view)) &&
    (skip === "category" || !categories.length || categories.includes(categoryKey(e))) &&
    (skip === "marketplace" || !marketplaces.length || marketplaces.includes(e.marketplace)) &&
    matches(e, query);

  const viewPool = available.filter((e) => keep(e, "view"));
  const viewCount = (v: View) => viewPool.filter((e) => inView(e, v)).length;
  const categoryCounts = tally(available.filter((e) => keep(e, "category")), categoryKey);
  // Biggest first by the whole catalog, so the order stays put while the counts change.
  const categorySizes = tally(available, categoryKey);
  const categoryOpts = [...categorySizes.keys()]
    .sort((a, b) => Number(a === NONE) - Number(b === NONE) || (categorySizes.get(b) ?? 0) - (categorySizes.get(a) ?? 0) || a.localeCompare(b))
    .map((k) => ({ value: k, label: k === NONE ? t("discover.noCategory") : categoryLabel(k), count: categoryCounts.get(k) ?? 0, icon: categoryIcon(k) }));
  const marketplaceCounts = tally(available.filter((e) => keep(e, "marketplace")), (e) => e.marketplace);
  const marketplaceSizes = tally(available, (e) => e.marketplace);
  const marketplaceOpts = [...marketplaceSizes.keys()]
    .sort((a, b) => (marketplaceSizes.get(b) ?? 0) - (marketplaceSizes.get(a) ?? 0) || a.localeCompare(b))
    .map((m) => ({ value: m, label: m, count: marketplaceCounts.get(m) ?? 0 }));

  const contentsOf = (e: CatalogEntry) => e.contents ?? looked[e.id] ?? null;
  const ws = words(query);
  const nameMatch = (e: CatalogEntry) => ws.length > 0 && ws.every((w) => e.name.toLowerCase().includes(w));
  // Unknown costs last.
  const weight = (e: CatalogEntry) => contentsOf(e)?.cost?.total ?? Infinity;
  // Name matches first, or the lightest; otherwise by name, as `available` is sorted.
  const rows = available
    .filter((e) => keep(e))
    .sort((a, b) => (sort === "lightest" ? weight(a) - weight(b) : Number(nameMatch(b)) - Number(nameMatch(a))));

  const active = categories.length + marketplaces.length + (view !== "all" ? 1 : 0);
  const clearFilters = () => {
    setView("all");
    setCategories([]);
    setMarketplaces([]);
  };
  const filtered = !!(categories.length || marketplaces.length || ws.length);
  const loading = !catalog && !error;
  const summary = !catalog
    ? t("discover.loading")
    : filtered
      ? t("discover.matching", { count: rows.length })
      : view === "new"
        ? t("discover.newCount", { count: rows.length })
        : view === "hidden"
          ? t("discover.hiddenCount", { count: rows.length })
          : t("discover.available", { count: rows.length });

  const views = [
    ["all", Puzzle, t("filters.all"), undefined],
    ["new", Sparkles, t("discover.new"), t("discover.newHint")],
    ["hidden", EyeOff, t("discover.hidden"), t("discover.hiddenHint")],
  ] as const;

  return (
    <div className="flex min-h-0 flex-1 gap-3 pr-5 pb-4">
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
          <div role="radiogroup" aria-label={t("discover.show")} className="mb-5">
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
                {loading ? <span aria-hidden className={cx(bar, "h-2.5 w-4 rounded bg-border-strong")} /> : <span className="font-mono text-xs text-muted tabular-nums">{viewCount(v)}</span>}
              </button>
            ))}
          </div>
          <Group title={t("discover.category")} options={categoryOpts} selected={categories} onToggle={(v) => setCategories(toggle(categories, v))} limit={8} />
          {marketplaceOpts.length > 1 && (
            <Group
              title={t("discover.marketplace")}
              options={marketplaceOpts}
              selected={marketplaces}
              onToggle={(v) => setMarketplaces(toggle(marketplaces, v))}
            />
          )}
        </div>
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
        {error && (
          <div role="alert" className="flex shrink-0 items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-[13px]">
            <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" />
            <p className="min-w-0 flex-1">{t("discover.failed", { error })}</p>
          </div>
        )}
        <section aria-label={t("rail.discover")} className={cx(card, "@container flex min-h-0 flex-1 flex-col overflow-hidden")}>
          <div className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-2">
            <p className="flex shrink-0 items-center gap-1.5 text-[13px] font-medium" aria-live="polite">
              {loading && <LoaderCircle aria-hidden className="size-3.5 animate-spin text-muted" />}
              {summary}
            </p>
            <p className="min-w-0 flex-1 truncate text-xs text-muted" title={t("discover.hint")}>
              {t("discover.hint")}
            </p>
            <FindSkills />
            <label className="flex shrink-0 items-center gap-2 text-xs text-muted">
              {t("discover.sort")}
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as Sort)}
                className="h-7 rounded-lg border border-border-strong bg-surface px-2 text-xs text-fg hover:bg-surface-hover"
              >
                <option value="name">{t("discover.sortName")}</option>
                <option value="lightest">{t("discover.sortLightest")}</option>
              </select>
            </label>
          </div>
          {loading && <SkeletonRows />}
          {catalog &&
            (catalog.length === 0 ? (
              <Empty icon={Compass} title={t("discover.empty")} hint={t("discover.emptyHint")} />
            ) : available.length === 0 ? (
              <Empty icon={Compass} title={t("discover.allInstalled")} />
            ) : rows.length > 0 ? (
              <ul className={cx(columns, "min-h-0 flex-1 content-start divide-y divide-border overflow-y-auto")}>
                <li aria-hidden className={cx(rowCls, "sticky top-0 z-10 h-7 bg-surface text-[11px] text-muted")}>
                  <span>{t("discover.colName")}</span>
                  <span className="hidden @min-[56rem]:block">{t("discover.category")}</span>
                  <span>{t("discover.colDescription")}</span>
                  <span className="text-right">{t("discover.colCost")}</span>
                  <span title={t("discover.runsLabel")}>{t("discover.colRuns")}</span>
                  <span />
                  <span />
                </li>
                {rows.map((e) => (
                  <Row key={e.id} entry={e} contents={contentsOf(e)} installing={installing.has(e.id)} fresh={fresh.has(e.id)} hidden={hidden.has(e.id)} />
                ))}
              </ul>
            ) : !filtered && view === "new" ? (
              <Empty icon={Sparkles} title={t("discover.noNew")} />
            ) : !filtered && view === "hidden" ? (
              <Empty icon={EyeOff} title={t("discover.noHidden")} hint={t("discover.hiddenHint")} />
            ) : (
              <Empty icon={Compass} title={t("discover.noMatch")}>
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
            ))}
        </section>
      </div>
    </div>
  );
}
