import { ChevronDown, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { type TKey, useT } from "../i18n";
import { cx } from "../lib/cx";
import { useLibraryFilters } from "./useLibraryFilters";
import type { Kind } from "../types";

const kindPlural: Record<Kind, TKey> = { plugin: "filters.plugins", skill: "filters.skills" };

interface Option<T extends string> {
  value: T;
  label: string;
  count: number;
  hint?: string;
  icon?: LucideIcon;
}

/** A column section of checkboxes with counts; `limit` folds the rest behind "Show all". Discover uses it too. */
export function Group<T extends string>({
  title,
  options,
  selected,
  onToggle,
  limit,
}: {
  title: string;
  options: Option<T>[];
  selected: T[];
  onToggle: (v: T) => void;
  limit?: number;
}) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  if (!options.length) return null;
  const shown = limit && !expanded ? options.slice(0, limit) : options;
  return (
    <fieldset className="mb-5">
      <legend className="mb-1.5 px-2 text-[11px] font-semibold tracking-wider text-muted uppercase">{title}</legend>
      <ul>
        {shown.map((o) => {
          const on = selected.includes(o.value);
          const Icon = o.icon;
          return (
            <li key={o.value}>
              <label
                title={o.hint}
                className={cx(
                  "flex h-8 items-center gap-2 rounded-md px-2 text-[13px] transition-colors duration-150 hover:bg-surface-hover",
                  on && "bg-surface-2 font-medium",
                )}
              >
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => onToggle(o.value)}
                  className="size-3.5 accent-[var(--accent)]"
                />
                {Icon && <Icon aria-hidden className="size-3.5 shrink-0 text-muted" />}
                <span className="min-w-0 flex-1 truncate">{o.label}</span>
                <span className="font-mono text-xs text-muted tabular-nums">
                  {o.count}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      {limit && options.length > limit && (
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          className="mt-1 flex items-center gap-1 rounded px-2 py-1 text-xs text-muted hover:text-fg"
          aria-expanded={expanded}
        >
          <ChevronDown aria-hidden className={cx("size-3.5 transition-transform", expanded && "rotate-180")} />
          {expanded ? t("filters.showFewer") : t("filters.showAll", { count: options.length })}
        </button>
      )}
    </fieldset>
  );
}

export function toggle<T>(list: T[], v: T): T[] {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

export function FilterSidebar() {
  const t = useT();
  const { facets, filters, set, clearFilters, statusOpts, sourceOpts, originOpts, flagOpts, pluginState, originTitle, active } = useLibraryFilters();
  const kindOpts: Option<Kind>[] = (["plugin", "skill"] as Kind[]).map((k) => ({
    value: k,
    label: t(kindPlural[k]),
    count: facets.kinds.get(k) ?? 0,
  }));
  const enabledCount = facets.enabledPool.filter((i) => i.enabled === true).length;
  const disabledCount = facets.enabledPool.filter((i) => i.enabled === false).length;

  return (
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
        <Group title={t("filters.type")} options={kindOpts} selected={filters.kinds} onToggle={(v) => set({ kinds: toggle(filters.kinds, v) })} />
        <Group
          title={t("filters.status")}
          options={statusOpts}
          selected={filters.statuses}
          onToggle={(v) => set({ statuses: toggle(filters.statuses, v) })}
        />
        <Group
          title={t("filters.showOnly")}
          options={flagOpts}
          selected={filters.flags}
          onToggle={(v) => set({ flags: toggle(filters.flags, v) })}
        />
        <Group
          title={t("filters.source")}
          options={sourceOpts}
          selected={filters.sources}
          onToggle={(v) => set({ sources: toggle(filters.sources, v) })}
        />
        {pluginState && <fieldset className="mb-5">
          <legend className="mb-1.5 px-2 text-[11px] font-semibold tracking-wider text-muted uppercase">{t("filters.pluginState")}</legend>
          <div role="radiogroup" className="mx-2 grid grid-cols-3 rounded-md border border-border-strong p-0.5 text-xs">
            {(
              [
                ["all", t("filters.all"), null],
                ["enabled", t("filters.on"), enabledCount],
                ["disabled", t("filters.off"), disabledCount],
              ] as const
            ).map(([v, label, n]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={filters.enabled === v}
                onClick={() => set({ enabled: v })}
                className={cx(
                  "h-7 rounded transition-colors duration-150",
                  filters.enabled === v ? "bg-surface-2 font-medium text-fg" : "text-muted hover:text-fg",
                )}
              >
                {label}
                {n !== null && <span className="ml-1 font-mono text-[11px] text-muted">{n}</span>}
              </button>
            ))}
          </div>
        </fieldset>}
        <Group
          title={originTitle}
          options={originOpts}
          selected={filters.origins}
          onToggle={(v) => set({ origins: toggle(filters.origins, v) })}
          limit={6}
        />
      </div>
    </aside>
  );
}
