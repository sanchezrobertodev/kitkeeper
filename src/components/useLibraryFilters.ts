import { useDeferredValue, useMemo } from "react";
import { useT } from "../i18n";
import { countBy, flagTest, matches, type Facet } from "../lib/filter";
import { libraryStatusLabel, originLabel, sourceHelp, sourceLabel, statusOrder } from "../lib/format";
import { loadsTwice } from "../lib/insights";
import { useStore } from "../store";
import type { Source } from "../types";

/** Both filter layouts use the same choices and count each facet without its own selection. */
export function useLibraryFilters() {
  const t = useT();
  const items = useStore((s) => s.items);
  const filters = useStore((s) => s.filters);
  const set = useStore((s) => s.setFilters);
  const clearFilters = useStore((s) => s.clearFilters);
  const query = useDeferredValue(useStore((s) => s.query));
  const claude = useStore((s) => s.scope.agent === "claude");
  const usage = useStore((s) => s.scope.agent === "claude" ? s.usage : null);
  const favorites = useStore((s) => s.favorites);
  const plugins = items.some((i) => i.kind === "plugin");
  const pluginState = claude || filters.enabled !== "all" || items.some((i) => i.kind === "plugin" && i.enabled !== null);

  const facets = useMemo(() => {
    const ctx = { usage, favorites, twice: loadsTwice(claude ? items : []) };
    const pool = (f: Facet) => items.filter((i) => matches(i, filters, query, ctx, f));
    const kindPool = pool("kinds");
    const kinds = countBy(kindPool, (i) => i.kind);
    const statuses = countBy(pool("statuses"), (i) => i.diskState ?? i.status);
    const sources = countBy(pool("sources"), (i) => i.source);
    const origins = countBy(pool("origins"), (i) => i.origin);
    const enabledPool = pool("enabled");
    const flagPool = pool("flags");
    const flags = new Map(Object.entries(flagTest).map(([k, test]) => [k, flagPool.filter((i) => test(i, ctx)).length]));
    return { all: kindPool.length, kinds, statuses, sources, origins, enabledPool, flags };
  }, [items, filters, query, usage, favorites, claude]);

  const order = { ...statusOrder, disabled: 0, mixed: 1, found: 5 };
  const statusOpts = [...new Set([...items.map((i) => i.diskState ?? i.status), ...filters.statuses])]
    .sort((a, b) => order[a] - order[b])
    .map((s) => ({ value: s, label: libraryStatusLabel(s), count: facets.statuses.get(s) ?? 0 }));
  const sourceOpts = (["marketplace", "synced", "desktop", "skillsCli", "local", "project"] as Source[])
    .filter((s) => items.some((i) => i.source === s) || filters.sources.includes(s))
    .map((s) => ({ value: s, label: sourceLabel[s], count: facets.sources.get(s) ?? 0, hint: claude ? sourceHelp[s] : undefined }));
  const origins = new Map(filters.origins.map((o) => [o, o]));
  for (const i of items) if (i.origin) origins.set(i.origin, originLabel(i) ?? i.origin);
  const originOpts = [...origins].map(([value, label]) => ({ value, label, count: facets.origins.get(value) ?? 0 }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  const originTitle = t(claude ? "filters.origin" : "filters.locationType");
  const flagOpts = ([
    ["favorite", t("filters.favorites"), t("filters.favoritesHint"), true],
    ["unused", t("filters.unused"), t("filters.unusedHint"), !!usage],
    ["twice", t("filters.twice"), t("filters.twiceHint"), claude],
    ["issues", t("filters.issues"), t("filters.issuesHint"), true],
    ["hooks", t("filters.hooks"), t("filters.hooksHint"), claude || plugins],
    ["mod", t("filters.mods"), t("filters.modsHint"), claude],
  ] as const)
    .filter(([k, , , visible]) => visible || filters.flags.includes(k))
    .map(([value, label, hint]) => ({ value, label, hint, count: facets.flags.get(value) ?? 0 }));
  const active = filters.kinds.length + filters.statuses.length + filters.sources.length + filters.origins.length
    + filters.flags.length + (filters.enabled !== "all" ? 1 : 0);

  return { facets, filters, set, clearFilters, statusOpts, sourceOpts, originOpts, flagOpts, pluginState, originTitle, active };
}
