import { Check, ChevronDown, SlidersHorizontal, Star } from "lucide-react";
import { useCallback, useState, type ReactNode } from "react";
import { useT } from "../i18n";
import { cx } from "../lib/cx";
import { useLibraryFilters } from "./useLibraryFilters";
import type { Kind } from "../types";
import { Menu } from "./ContextMenu";
import { KindIcon } from "./ui";

interface Option<T extends string> {
  value: T;
  label: string;
  count: number;
  hint?: string;
}

function toggle<T>(list: T[], v: T): T[] {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

function Heading({ children }: { children: ReactNode }) {
  return (
    <div role="presentation" className="px-2.5 pt-2 pb-1 text-xs font-medium text-muted">
      {children}
    </div>
  );
}

/** A ticked or radio row in a filter menu, with how many items it would show. Choosing keeps the menu open. */
function Choice({
  label,
  count,
  hint,
  on,
  radio,
  onClick,
}: {
  label: string;
  count?: number | null;
  hint?: string;
  on: boolean;
  radio?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role={radio ? "menuitemradio" : "menuitemcheckbox"}
      aria-checked={on}
      tabIndex={-1}
      title={hint}
      onClick={onClick}
      className="flex h-8 w-full min-w-56 items-center gap-2 rounded-md px-2.5 text-left text-[13px] transition-colors duration-100 hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:outline-none"
    >
      <Check aria-hidden className={cx("size-4 shrink-0 text-accent", !on && "invisible")} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count != null && <span className="pl-3 font-mono text-xs text-muted tabular-nums">{count}</span>}
    </button>
  );
}

function Choices<T extends string>({ options, selected, onToggle }: { options: Option<T>[]; selected: T[]; onToggle: (v: T) => void }) {
  return options.map((o) => (
    <Choice key={o.value} label={o.label} count={o.count} hint={o.hint} on={selected.includes(o.value)} onClick={() => onToggle(o.value)} />
  ));
}

/** A filter button that opens its menu below it; it shows how many of its choices are on. */
function FilterMenu({ label, icon: Icon, active, children }: { label: string; icon?: typeof Check; active: number; children: ReactNode }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const close = useCallback(() => setAt(null), []);
  return (
    <>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={!!at}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAt(at ? null : { x: r.left, y: r.bottom + 4 });
        }}
        className={cx(
          "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[13px] font-medium whitespace-nowrap transition-colors duration-150",
          active ? "border-accent/50 bg-nav-active text-nav-active-fg" : "border-border-strong bg-surface text-muted hover:bg-surface-hover hover:text-fg",
        )}
      >
        {Icon && <Icon aria-hidden className="size-3.5" />}
        {label}
        {active > 0 && <span className="font-mono text-xs tabular-nums">{active}</span>}
        <ChevronDown aria-hidden className="size-3.5" />
      </button>
      {at && (
        <Menu x={at.x} y={at.y} label={label} onClose={close}>
          {children}
        </Menu>
      )}
    </>
  );
}

/** The Library's filters in one row: type as a segmented control, the rest in Status, Source and More menus. */
export function FilterBar() {
  const t = useT();
  const { facets, filters, set, clearFilters, statusOpts, sourceOpts, originOpts, flagOpts, pluginState, originTitle, active } = useLibraryFilters();
  const kind: Kind | null = filters.kinds.length === 1 ? filters.kinds[0] : null;
  // Favorites has its own chip, so it doesn't count toward More.
  const fav = filters.flags.includes("favorite");
  const more = filters.flags.length - (fav ? 1 : 0) + (filters.enabled !== "all" ? 1 : 0);
  const segments: [Kind | null, string, number][] = [
    [null, t("filters.all"), facets.all],
    ["plugin", t("filters.plugins"), facets.kinds.get("plugin") ?? 0],
    ["skill", t("filters.skills"), facets.kinds.get("skill") ?? 0],
  ];

  return (
    <div role="group" aria-label={t("filters.title")} className="flex shrink-0 flex-wrap items-center gap-2">
      <div role="radiogroup" aria-label={t("filters.type")} className="inline-flex h-8 overflow-hidden rounded-lg border border-border-strong bg-surface">
        {segments.map(([v, label, n], i) => (
          <button
            key={label}
            type="button"
            role="radio"
            aria-checked={kind === v}
            onClick={() => set({ kinds: v ? [v] : [] })}
            className={cx(
              "inline-flex items-center gap-1.5 px-3 text-[13px] font-medium transition-colors duration-150",
              i > 0 && "border-l border-border-strong",
              kind === v ? "bg-nav-active text-nav-active-fg" : "text-muted hover:bg-surface-hover hover:text-fg",
            )}
          >
            {/* High contrast inverts the selected tab, so its icon takes the tab's text colour there. */}
            {v && <KindIcon kind={v} className={cx("size-3.5", kind === v && "in-[[data-palette=contrast]]:text-current")} />}
            {label}
            <span className={cx("font-mono text-xs font-normal tabular-nums", kind !== v && "text-muted")}>{n}</span>
          </button>
        ))}
      </div>

      <button
        type="button"
        aria-pressed={fav}
        title={t("filters.favoritesHint")}
        onClick={() => set({ flags: toggle(filters.flags, "favorite") })}
        className={cx(
          "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[13px] font-medium whitespace-nowrap transition-colors duration-150",
          fav ? "border-accent/50 bg-nav-active text-nav-active-fg" : "border-border-strong bg-surface text-muted hover:bg-surface-hover hover:text-fg",
        )}
      >
        <Star aria-hidden className={cx("size-3.5", fav && "fill-current")} />
        {t("filters.favorites")}
        <span className="font-mono text-xs font-normal tabular-nums">{facets.flags.get("favorite") ?? 0}</span>
      </button>

      <FilterMenu label={t("filters.status")} active={filters.statuses.length}>
        <Choices options={statusOpts} selected={filters.statuses} onToggle={(v) => set({ statuses: toggle(filters.statuses, v) })} />
      </FilterMenu>
      <FilterMenu label={t("filters.source")} active={filters.sources.length + filters.origins.length}>
        <Heading>{t("filters.source")}</Heading>
        <Choices options={sourceOpts} selected={filters.sources} onToggle={(v) => set({ sources: toggle(filters.sources, v) })} />
        {originOpts.length > 0 && (
          <>
            <Heading>{originTitle}</Heading>
            <Choices options={originOpts} selected={filters.origins} onToggle={(v) => set({ origins: toggle(filters.origins, v) })} />
          </>
        )}
      </FilterMenu>
      <FilterMenu label={t("filters.more")} icon={SlidersHorizontal} active={more}>
        <Heading>{t("filters.showOnly")}</Heading>
        <Choices options={flagOpts.filter((o) => o.value !== "favorite")} selected={filters.flags} onToggle={(v) => set({ flags: toggle(filters.flags, v) })} />
        {pluginState && <><Heading>{t("filters.pluginState")}</Heading>
        {(
          [
            ["all", t("filters.all"), null],
            ["enabled", t("filters.on"), facets.enabledPool.filter((i) => i.enabled === true).length],
            ["disabled", t("filters.off"), facets.enabledPool.filter((i) => i.enabled === false).length],
          ] as const
        ).map(([v, label, n]) => (
          <Choice key={v} radio label={label} count={n} on={filters.enabled === v} onClick={() => set({ enabled: v })} />
        ))}</>}
      </FilterMenu>

      {active > 0 && (
        <button type="button" onClick={clearFilters} className="rounded px-1.5 py-0.5 text-[13px] font-medium text-accent hover:underline">
          {t("filters.clear", { count: active })}
        </button>
      )}
    </div>
  );
}
