import { AgentCell, ClientLabel, DiskStatus } from "./Agents";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Check, CircleAlert, CircleCheck, Columns3, Copy, Download, FilterX, Power, PowerOff, RotateCcw, Star, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { t, type TKey, useT } from "../i18n";
import { cx } from "../lib/cx";
import { canToggle, canUninstall, fullDate, issueText, kindLabel, knownVersion, modKey, originLabel, relativeTime, sourceLabel, statusLabel } from "../lib/format";
import { activeBindings, canConfigureCodex } from "../lib/inventory";
import { loadsEverywhere, shortCount } from "../lib/insights";
import { type GridColumn, type ListColumn, listColumns, type SortKey } from "../lib/prefs";
import { updatable, useBusyIds, useStore } from "../store";
import type { Item, Usage } from "../types";
import { ContextMenu, Menu, type MenuTarget } from "./ContextMenu";
import { LibraryHeaders } from "./LibraryHeaders";
import { Sparkline } from "./Sparkline";
import { AnthropicMark, Button, card, Checkbox, IconButton, KindIcon, StatusBadge, Switch } from "./ui";

// Four 24px targets, four 2px gaps and the shared-file indicator.
const width: Record<ListColumn, number> = { agents: 120, type: 80, source: 136, location: 152, version: 172, cost: 72, uses: 112, lastUsed: 96, updated: 104, installed: 96 };
// Inventory versions show one value, so Source, Location and Version can fit beside the filter sidebar.
const inventoryWidth = { ...width, type: 68, source: 116, location: 132, version: 96 };
type SortableColumn = Exclude<GridColumn, "actions">;
const colLabel: Record<SortableColumn, TKey> = {
  name: "list.colName",
  status: "list.colStatus",
  agents: "agents.title",
  type: "list.colType",
  source: "list.colSource",
  location: "detail.location",
  version: "list.colVersion",
  cost: "list.colCost",
  uses: "list.colUses",
  lastUsed: "list.colLastUsed",
  updated: "list.colUpdated",
  installed: "list.colInstalled",
};
const colSort: Record<SortableColumn, SortKey> = {
  name: "name",
  status: "status",
  agents: "agents",
  type: "kind",
  source: "source",
  location: "location",
  version: "version",
  cost: "cost",
  uses: "uses",
  lastUsed: "lastUsed",
  updated: "updated",
  installed: "installed",
};
const GAP = 12;
const ROW_HEIGHT = 52;
const COMPACT_HEIGHT = 36;
const HEADER_HEIGHT = 40;

/** The grid columns and the width they need: drop optional columns in reverse priority without changing preferences. */
function layout(cols: Set<ListColumn>, selecting: boolean, inventory: boolean, order: GridColumn[]) {
  const sizes = inventory ? inventoryWidth : width;
  const shown = order.filter((c) => c === "name" || c === "status" || c === "actions" || cols.has(c));
  const widths = shown.map((c) => c === "name" ? 190 : c === "actions" ? 36 : c === "status" ? 152 : sizes[c]);
  const tracks = widths.map((w, i) => shown[i] === "name" ? "minmax(190px,1fr)" : `${w}px`);
  if (selecting) {
    widths.unshift(40);
    tracks.unshift("40px");
  }
  return { shown, grid: tracks.join(" "), minWidth: widths.reduce((a, b) => a + b, 0) + GAP * (tracks.length - 1) + 32 };
}

function costTitle(item: Item) {
  if (item.enabled === false) return t("list.costOff");
  if (!loadsEverywhere(item)) return t("list.costProject");
  return t("list.costEvery");
}

function VersionCell({ item }: { item: Item }) {
  const t = useT();
  const version = knownVersion(item.version);
  const update = !item.readOnly && item.status === "updateAvailable" && item.latest && item.latest !== item.version;
  // The orange is the Update button's alone, so the new version stays plain.
  return (
    <div className="flex min-w-0 items-center gap-1.5 font-mono text-xs">
      <span className={cx("truncate", !version && "text-muted")} title={version ?? t("list.noVersion")}>
        {version ?? "—"}
      </span>
      {update && (
        <>
          <span aria-label={t("list.versionTo")} className="text-muted">
            →
          </span>
          <span className="truncate" title={item.latest ?? undefined}>
            {item.latest}
          </span>
        </>
      )}
    </div>
  );
}

function ColumnCell({ col, item, usage, compact }: { col: ListColumn; item: Item; usage: Record<string, Usage> | null; compact: boolean }) {
  const t = useT();
  const indexing = useStore((s) => !!s.usageProgress);
  const counting = !indexing ? "–" : (
    <span className="text-muted" aria-label={t("list.counting")}>
      …
    </span>
  );
  const date = (iso: string | null | undefined) => (
    <div role="gridcell" className="text-xs text-muted" title={iso ? fullDate(iso) : undefined}>
      {relativeTime(iso)}
    </div>
  );
  const u = usage?.[item.id];
  const origin = originLabel(item);
  switch (col) {
    case "agents":
      return <AgentCell item={item} />;
    case "type":
      return (
        <div role="gridcell" className="truncate text-[13px]">
          {kindLabel[item.kind]}
        </div>
      );
    case "source":
      return (
        <div role="gridcell" className="min-w-0 text-[13px]" title={compact ? (origin ?? undefined) : undefined}>
          <div className="truncate">{sourceLabel[item.source]}</div>
          {!compact && (
            <div className="truncate font-mono text-[11px] text-muted" title={origin ?? undefined}>
              {origin ?? ""}
            </div>
          )}
        </div>
      );
    case "location": {
      const folder = item.meta.Project;
      const path = item.path?.replace(/[\\/][^\\/]+[\\/]?$/, "");
      return <div role="gridcell" className="min-w-0 text-[13px]" title={item.path || folder || undefined}>
        <div className="truncate">{folder ? folder.split(/[\\/]/).filter(Boolean).pop() || folder : t("agents.global")}</div>
        {!compact && <div className="truncate text-[11px] text-muted">{path}</div>}
      </div>;
    }
    case "version":
      return (
        <div role="gridcell" className="min-w-0">
          <VersionCell item={item} />
        </div>
      );
    case "cost":
      return (
        <div role="gridcell" title={costTitle(item)} className={cx("font-mono text-xs tabular-nums", !loadsEverywhere(item) && "text-muted")}>
          {item.cost?.total ? `≈${shortCount(item.cost.total)}` : "—"}
        </div>
      );
    case "uses":
      return (
        <div role="gridcell" className="flex items-center gap-2">
          {usage ? (
            <>
              <Sparkline daily={u?.daily ?? []} className="h-5 w-16 shrink-0" />
              <span title={t("list.usesTitle")} className="font-mono text-xs tabular-nums">
                {u?.uses ?? 0}
              </span>
            </>
          ) : (
            counting
          )}
        </div>
      );
    case "lastUsed":
      return usage ? date(u?.lastUsed) : <div role="gridcell">{counting}</div>;
    case "updated":
      return date(item.updatedAt);
    case "installed":
      return date(item.installedAt);
  }
}

const menuItem =
  "flex h-8 w-full min-w-48 items-center gap-2 rounded-md px-2.5 text-left text-[13px] transition-colors duration-100 hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:outline-none";

/** Ticks which columns the list shows, and compact rows. */
function ColumnsButton({ columns, unavailable, visible }: { columns: ListColumn[]; unavailable: Set<ListColumn>; visible: Set<ListColumn> }) {
  const t = useT();
  const resetOrder = useStore((s) => s.resetColumnOrder);
  const toggleColumn = useStore((s) => s.toggleColumn);
  const compactRows = useStore((s) => s.compactRows);
  const setCompactRows = useStore((s) => s.setCompactRows);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const close = useCallback(() => setAt(null), []);
  return (
    <>
      <IconButton
        label={t("list.columns")}
        aria-haspopup="menu"
        aria-expanded={!!at}
        className="size-7"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAt(at ? null : { x: r.right - 208, y: r.bottom + 4 });
        }}
      >
        <Columns3 aria-hidden className="size-4" />
      </IconButton>
      {at && (
        <Menu x={at.x} y={at.y} label={t("list.columns")} onClose={close}>
          <p className="w-56 px-2.5 py-1.5 text-xs text-muted">{t("list.moveColumn")}</p>
          {listColumns.map((c) => {
            const locked = unavailable.has(c);
            const on = !locked && columns.includes(c);
            const hint = locked ? t(c === "installed" || c === "updated" ? "list.noDates" : "list.claudeMetrics")
              : on && !visible.has(c) ? t("list.needSpace") : undefined;
            return (
              <button
                key={c}
                type="button"
                role="menuitemcheckbox"
                aria-checked={on}
                tabIndex={-1}
                disabled={locked}
                title={hint}
                onClick={() => toggleColumn(c)}
                className={cx(menuItem, "disabled:cursor-default disabled:text-muted")}
              >
                <Check aria-hidden className={cx("size-4 shrink-0 text-accent", !on && "invisible")} />
                {t(colLabel[c])}
                {hint && <span className="ml-auto pl-3 text-[11px]">{hint}</span>}
              </button>
            );
          })}
          <div role="separator" className="-mx-1 my-1 h-px bg-border" />
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            onClick={() => { resetOrder(); close(); }}
            className={menuItem}
          >
            <RotateCcw aria-hidden className="size-4 text-muted" />
            {t("list.resetOrder")}
          </button>
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={compactRows}
            tabIndex={-1}
            onClick={() => setCompactRows(!compactRows)}
            className={menuItem}
          >
            <Check aria-hidden className={cx("size-4 shrink-0 text-accent", !compactRows && "invisible")} />
            {t("list.compactRows")}
          </button>
        </Menu>
      )}
    </>
  );
}

/**
 * An Update button when there's one to install, quiet text when it's up to date, the status chip otherwise.
 * One orange thing per row: the button.
 */
function StatusCell({ item, busy }: { item: Item; busy: boolean }) {
  const t = useT();
  const checking = useStore((s) => s.busy === "checking");
  const confirm = useStore((s) => s.confirm);
  if (item.readOnly) return <DiskStatus item={item} />;
  if (updatable([item]).length)
    return (
      <button
        type="button"
        tabIndex={-1}
        aria-label={t("list.update", { name: item.name })}
        title={item.latest ? t("detail.updateTo", { version: item.latest }) : undefined}
        disabled={busy}
        onClick={(e) => {
          e.stopPropagation();
          confirm({ type: "update", items: [item] });
        }}
        className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-warn/35 bg-warn/12 px-2.5 text-xs font-medium text-warn transition-colors duration-150 hover:enabled:bg-warn/22 disabled:opacity-50"
      >
        <Download aria-hidden className="size-3.5" />
        {t("detail.update")}
      </button>
    );
  if (item.status === "upToDate")
    return (
      <span title={item.statusDetail ?? undefined} className="inline-flex items-center gap-1 text-xs text-muted">
        <CircleCheck aria-hidden className="size-3.5 shrink-0 text-ok" />
        {statusLabel.upToDate}
      </span>
    );
  return <StatusBadge status={item.status} checking={checking} title={item.statusDetail} />;
}

/** The Enabled switch, so turning things on and off doesn't need the details panel. */
function RowSwitch({ item, busyIds }: { item: Item; busyIds: Set<string> }) {
  const t = useT();
  const run = useStore((s) => s.run);
  const scope = useStore((s) => s.scope);
  const writes = useStore((s) => s.settings.codexWrites);
  const links = scope.agent === "codex" && item.installation ? activeBindings(item.installation, scope) : [];
  const binding = links.length === 1 && canConfigureCodex(links[0]) ? links[0] : null;
  if (!binding && !canToggle(item)) return null;
  const itemId = binding ? "codex:" + binding.path : item.id;
  const on = binding ? binding.observation.result !== "disabled" : item.enabled !== false;
  const locked = binding && !writes;
  return (
    <Switch
      label={t("list.enabled", { name: item.name }) + (locked ? " · " + t("beta.locked") : "")}
      checked={on}
      disabled={!!locked || busyIds.has(itemId) || (!!binding && busyIds.has("undo:" + binding.path))}
      onChange={() => void run([{ itemId, action: on ? "disable" : "enable" }])}
    />
  );
}

/** A star by the name: always shown on favorites, on hover or the current row for the rest. */
function StarButton({ item, shown }: { item: Item; shown: boolean }) {
  const t = useT();
  const starred = useStore((s) => s.favorites.includes(item.id));
  const setFavorite = useStore((s) => s.setFavorite);
  const label = t(starred ? "menu.unfavorite" : "menu.favorite");
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation();
        setFavorite([item.id], !starred);
      }}
      className={cx(
        "-ml-1 inline-flex size-6 shrink-0 items-center justify-center rounded transition-[color,opacity] duration-150 hover:text-accent",
        starred ? "text-accent" : cx("text-muted", !shown && "opacity-0 group-hover:opacity-100"),
      )}
    >
      <Star aria-hidden className={cx("size-3.5", starred && "fill-current")} />
    </button>
  );
}

function BulkBar({ items }: { items: Item[] }) {
  const t = useT();
  const setSelected = useStore((s) => s.setSelected);
  const run = useStore((s) => s.run);
  const confirm = useStore((s) => s.confirm);
  const toUpdate = updatable(items);
  const toggleable = items.filter(canToggle);
  const removable = items.filter(canUninstall);
  return (
    <div
      role="toolbar"
      aria-label={t("list.bulkActions")}
      className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-surface-2 px-4"
    >
      <span className="mr-2 text-[13px] font-medium" aria-live="polite">
        {t("list.selected", { count: items.length })}
      </span>
      {!items[0]?.readOnly && <><Button
        size="sm"
        variant="update"
        disabled={!toUpdate.length}
        onClick={() => confirm({ type: "update", items: toUpdate })}
      >
        <Download aria-hidden className="size-3.5" />
        {toUpdate.length ? t("list.updateCount", { count: toUpdate.length }) : t("list.updateNone")}
      </Button>
      <Button
        size="sm"
        disabled={!toggleable.some((i) => i.enabled === false)}
        onClick={() =>
          void run(toggleable.filter((i) => i.enabled === false).map((i) => ({ itemId: i.id, action: "enable" as const })))
        }
      >
        <Power aria-hidden className="size-3.5" />
        {t("list.enable")}
      </Button>
      <Button
        size="sm"
        disabled={!toggleable.some((i) => i.enabled === true)}
        onClick={() =>
          void run(toggleable.filter((i) => i.enabled === true).map((i) => ({ itemId: i.id, action: "disable" as const })))
        }
      >
        <PowerOff aria-hidden className="size-3.5" />
        {t("list.disable")}
      </Button>
      <Button size="sm" variant="danger" disabled={!removable.length} onClick={() => confirm({ type: "uninstall", items: removable })}>
        <Trash2 aria-hidden className="size-3.5" />
        {t("list.uninstall")}
      </Button></>}
      <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setSelected([])}>
        <X aria-hidden className="size-3.5" />
        {t("list.clearSelection")}
      </Button>
    </div>
  );
}

function SkeletonRows() {
  return (
    <div aria-hidden className="divide-y divide-border">
      {Array.from({ length: 10 }, (_, i) => (
        <div key={i} className="flex h-[52px] items-center gap-4 px-4">
          <div className="size-4 rounded bg-surface-2" />
          <div className="flex-1 space-y-1.5">
            <div className="h-3 w-40 animate-pulse rounded bg-surface-2" />
            <div className="h-2.5 w-72 animate-pulse rounded bg-surface-2" />
          </div>
          <div className="h-5 w-24 animate-pulse rounded-full bg-surface-2" />
        </div>
      ))}
    </div>
  );
}

/** `short`: details are open beside the list, so it keeps only name, status and the switch. */
export function ItemList({ rows, twice, short, covered }: { covered: boolean; rows: Item[]; twice: Map<string, Item[]>; short: boolean }) {
  const t = useT();
  const busy = useStore((s) => s.busy);
  const items = useStore((s) => s.items);
  const total = items.length;
  const readOnly = useStore((s) => s.scope.agent !== "claude");
  const selected = useStore((s) => s.selected);
  const activeId = useStore((s) => s.activeId);
  const setActive = useStore((s) => s.setActive);
  const toggleSelected = useStore((s) => s.toggleSelected);
  const setSelected = useStore((s) => s.setSelected);
  const clearFilters = useStore((s) => s.clearFilters);
  const closeDetail = useStore((s) => s.closeDetail);
  const filters = useStore((s) => s.filters);
  const noFavorites = useStore((s) => !s.favorites.length);
  const busyIds = useBusyIds();
  const [menu, setMenu] = useState<MenuTarget | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);

  const scroller = useRef<HTMLDivElement>(null);
  const usage = useStore((s) => s.scope.agent === "claude" ? s.usage : null);
  // Source and Location have separate visibility preferences outside Claude Code.
  const order = useStore((s) => s.columnOrder);
  const savedColumns = useStore((s) => s.columns);
  const inventoryFields = useStore((s) => s.inventoryFields);
  const columns = useMemo(() => readOnly
    ? [...savedColumns.filter((c) => c !== "source" && c !== "location"), ...inventoryFields]
    : savedColumns, [readOnly, savedColumns, inventoryFields]);
  const unavailable = useMemo(() => {
    const locked = new Set<ListColumn>();
    if (readOnly) {
      locked.add("cost").add("uses").add("lastUsed");
      if (!items.some((i) => i.updatedAt)) locked.add("updated");
      if (!items.some((i) => i.installedAt)) locked.add("installed");
    }
    return locked;
  }, [readOnly, items]);
  const [available, setAvailable] = useState(0);
  useLayoutEffect(() => {
    const el = scroller.current!;
    const observer = new ResizeObserver(() => setAvailable(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => setMenu(null), [rows, covered]);
  const compact = useStore((s) => s.compactRows);
  const rowHeight = compact ? COMPACT_HEIGHT : ROW_HEIGHT;

  // The header sits inside the scroller (sticky), so it scrolls sideways with the rows.
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => rowHeight,
    overscan: 10,
    scrollMargin: HEADER_HEIGHT,
    scrollPaddingStart: HEADER_HEIGHT,
  });
  // The virtualizer keeps sizes it already worked out; drop them when the row height changes.
  useEffect(() => virtualizer.measure(), [virtualizer, rowHeight]);

  const activeIndex = rows.findIndex((r) => r.id === activeId);
  // Selecting a row adds the bulk toolbar. Opening Activity or Log can also
  // shrink the viewport without a keyboard move to trigger scrollToIndex.
  useLayoutEffect(() => {
    const el = scroller.current!;
    let previous = el.clientHeight;
    const observer = new ResizeObserver(() => {
      const height = el.clientHeight;
      if (height < previous) {
        const active = useStore.getState().activeId;
        const index = rows.findIndex((row) => row.id === active);
        if (index >= 0) virtualizer.scrollToIndex(index, { align: "auto" });
      }
      previous = height;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [rows, virtualizer]);
  const reveal = useStore((s) => s.revealRequest);
  useLayoutEffect(() => {
    if (!reveal || !available) return;
    if (activeId === reveal.id && activeIndex >= 0) {
      virtualizer.scrollToIndex(activeIndex, { align: "center" });
    }
    useStore.setState({ revealRequest: null });
  }, [activeId, activeIndex, available, reveal, virtualizer]);
  const selectedRows = rows.filter((r) => selected.has(r.id));
  const allSelected = rows.length > 0 && selectedRows.length === rows.length;
  // Checkboxes show only once something is selected (Ctrl- or Shift-click, Space, Ctrl+A or the row menu).
  const selecting = selectedRows.length > 0;
  const cols = useMemo(() => {
    const next = new Set(short ? [] : columns.filter((c) => !unavailable.has(c)));
    for (const key of ["installed", "updated", "lastUsed", "version", "location", "source", "type", "cost", "agents", "uses"] as const) {
      if (layout(next, selecting, readOnly, order).minWidth <= available) break;
      next.delete(key);
    }
    return next;
  }, [columns, short, selecting, available, unavailable, readOnly, order]);
  const { grid, minWidth, shown } = layout(cols, selecting, readOnly, order);
  const favoritesOnly = filters.flags.length === 1 && filters.flags[0] === "favorite";

  const clickRow = (e: React.MouseEvent, item: Item, index: number) => {
    if (e.ctrlKey || e.metaKey) {
      toggleSelected(item.id);
      setActive(item.id, false);
    } else if (e.shiftKey) {
      const from = activeIndex < 0 ? index : activeIndex;
      const range = rows.slice(Math.min(from, index), Math.max(from, index) + 1).map((r) => r.id);
      setSelected([...selected, ...range]);
    } else setActive(item.id, true);
  };

  const openMenu = (item: Item, x: number, y: number) => {
    setActive(item.id, false);
    setMenu({ x, y, items: selected.has(item.id) ? selectedRows : [item] });
  };

  const move = (index: number) => {
    const i = Math.max(0, Math.min(rows.length - 1, index));
    if (!rows[i]) return;
    setActive(rows[i].id, false);
    virtualizer.scrollToIndex(i, { align: "auto" });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // Keys pressed on a control inside the grid (sort headers, checkboxes) belong to that control.
    if (e.target !== e.currentTarget || !rows.length) return;
    const cur = activeIndex < 0 ? -1 : activeIndex;
    const page = Math.max(1, Math.floor((scroller.current?.clientHeight ?? 400) / rowHeight) - 1);
    const handled = () => e.preventDefault();
    switch (e.key) {
      case "ArrowDown":
        handled();
        move(cur + 1);
        break;
      case "ArrowUp":
        handled();
        move(cur < 0 ? 0 : cur - 1);
        break;
      case "PageDown":
        handled();
        move(cur + page);
        break;
      case "PageUp":
        handled();
        move(cur - page);
        break;
      case "Home":
        handled();
        move(0);
        break;
      case "End":
        handled();
        move(rows.length - 1);
        break;
      case " ":
        handled();
        if (cur >= 0) toggleSelected(rows[cur].id);
        break;
      case "Enter":
        handled();
        if (cur >= 0) setActive(rows[cur].id, true);
        break;
      case "Escape":
        if (selected.size) setSelected([]);
        else closeDetail();
        break;
      case "a":
        if (e.ctrlKey || e.metaKey) {
          handled();
          setSelected(rows.map((r) => r.id));
        }
        break;
      case "F10":
      case "ContextMenu":
        if (e.key === "F10" && !e.shiftKey) break;
        handled();
        if (cur >= 0) {
          const r = document.getElementById(`row-${rows[cur].id}`)?.getBoundingClientRect();
          if (r) openMenu(rows[cur], r.left + 48, r.bottom - 8);
        }
        break;
    }
  };

  return (
    <section inert={covered} aria-label={t("list.installed")} className={cx("flex min-w-0 flex-1 flex-col overflow-hidden", card)}>
      {selectedRows.length > 0 && <BulkBar items={selectedRows} />}

      <div
        id="library-grid"
        role="grid"
        aria-label={t("list.grid")}
        aria-rowcount={rows.length + 1}
        aria-multiselectable="true"
        aria-activedescendant={activeIndex >= 0 ? `row-${rows[activeIndex].id}` : undefined}
        tabIndex={0}
        onKeyDown={onKeyDown}
        className="flex min-h-0 flex-1 flex-col focus-visible:outline-offset-[-2px]"
      >
        {/* Native Tab navigation needs clearance for the sticky header and focus ring too. */}
        <div ref={scroller} className="relative min-h-0 flex-1 scroll-pt-11 scroll-pb-1 overflow-auto">
        <div
          role="row"
          aria-rowindex={1}
          className="sticky top-0 z-10 grid h-10 items-center gap-3 border-b border-border bg-surface px-4"
          style={{ gridTemplateColumns: grid, minWidth }}
        >
          {selecting && (
            <div role="columnheader" className="flex items-center">
              <Checkbox
                label={allSelected ? t("list.deselectAll") : t("list.selectAll")}
                checked={allSelected}
                indeterminate={!allSelected}
                onChange={() => setSelected(allSelected ? [] : rows.map((r) => r.id))}
              />
            </div>
          )}
          <LibraryHeaders
            shown={shown}
            header={(c) => ({ label: t(colLabel[c]), sort: colSort[c] })}
            actions={(
              <>
                <span className="sr-only">{t("list.colActions")}</span>
                {!short && <ColumnsButton columns={columns} unavailable={unavailable} visible={cols} />}
              </>
            )}
          />
        </div>

        <div role="rowgroup">
          {busy === "scanning" && total === 0 ? (
            <SkeletonRows />
          ) : rows.length === 0 && favoritesOnly && noFavorites ? (
            <div className="flex flex-col items-center justify-center gap-3 p-8 pt-16 text-center">
              <Star aria-hidden className="size-8 text-muted" />
              <p className="font-medium">{t("list.noFavorites")}</p>
              <p className="max-w-sm text-[13px] text-muted">{t("list.noFavoritesHint")}</p>
            </div>
          ) : rows.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 p-8 pt-16 text-center">
              <FilterX aria-hidden className="size-8 text-muted" />
              <p className="font-medium">{total ? t("list.noMatch") : t("list.empty")}</p>
              <p className="max-w-sm text-[13px] text-muted">
                {total ? t("list.noMatchHint") : t(readOnly ? "agents.help" : "list.emptyHint")}
              </p>
              {total > 0 && (
                <Button size="sm" onClick={clearFilters}>
                  {t("list.clearFilters")}
                </Button>
              )}
            </div>
          ) : (
            <div style={{ height: virtualizer.getTotalSize(), minWidth }} className="relative">
              {virtualizer.getVirtualItems().map((v) => {
                const item = rows[v.index];
                const isSelected = selected.has(item.id);
                const isCurrent = item.id === activeId;
                const alsoBy = twice.get(item.id);
                return (
                  <div
                    key={item.id}
                    id={`row-${item.id}`}
                    role="row"
                    aria-rowindex={v.index + 2}
                    aria-selected={isSelected}
                    onClick={(e) => clickRow(e, item, v.index)}
                    // Shift-click selects a range, not the text on the way.
                    onMouseDown={(e) => e.shiftKey && e.preventDefault()}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      openMenu(item, e.clientX, e.clientY);
                    }}
                    className={cx(
                      "group absolute inset-x-0 grid cursor-pointer items-center gap-3 border-b border-border px-4 transition-colors duration-100",
                      isCurrent ? "bg-accent/10 shadow-[inset_3px_0_0_var(--accent)]" : isSelected ? "bg-accent/6" : "hover:bg-surface-hover",
                    )}
                    style={{ height: rowHeight, transform: `translateY(${v.start - HEADER_HEIGHT}px)`, gridTemplateColumns: grid }}
                  >
                    {selecting && (
                      <div role="gridcell" className="flex items-center" onClick={(e) => e.stopPropagation()}>
                        <Checkbox label={t("list.select", { name: item.name })} checked={isSelected} onChange={() => toggleSelected(item.id)} />
                      </div>
                    )}
                    {shown.map((c) => {
                      if (c === "actions") return (
                        <div key={c} role="gridcell" className="flex">
                          <RowSwitch item={item} busyIds={busyIds} />
                        </div>
                      );
                      if (c === "status") return (
                        <div key={c} role="gridcell" className="min-w-0">
                          <StatusCell item={item} busy={busyIds.has(item.id)} />
                        </div>
                      );
                      if (c !== "name") return <ColumnCell key={c} col={c} item={item} usage={usage} compact={compact} />;
                      return (
                        <div key={c} role="gridcell" className="@container min-w-0">
                          <div className="flex items-center gap-2">
                            <KindIcon kind={item.kind} className="size-4" />
                            <span className="truncate font-medium" title={compact && item.description ? `${item.name} · ${item.description}` : item.name}>
                              {item.name}
                            </span>
                            {item.byAnthropic && <AnthropicMark />}
                            {!cols.has("type") && (
                              <span className={short ? "shrink-0 text-xs text-muted" : "sr-only"}>
                                <span aria-hidden>· </span>
                                {kindLabel[item.kind]}
                              </span>
                            )}
                            {item.enabled === false && (
                              <span className="rounded border border-border-strong px-1.5 text-[11px] text-muted">{t("list.disabled")}</span>
                            )}
                            {item.isMod && (
                              <span
                                title={t("list.modTitle")}
                                className="rounded border border-info/30 bg-info/10 px-1.5 text-[11px] font-medium text-info"
                              >
                                Mod
                              </span>
                            )}
                            {alsoBy && (
                              <span
                                title={t("detail.twice", { count: alsoBy.length, plugins: alsoBy.map((p) => p.name).join(", ") })}
                                className="inline-flex min-w-0 max-w-[40%] items-center gap-1 rounded border border-info/30 bg-info/10 px-1.5 text-[11px] font-medium text-info"
                              >
                                <Copy aria-hidden className="size-3 shrink-0" />
                                <span className="sr-only @[300px]:not-sr-only @[300px]:truncate">{t("list.alsoIn", { name: alsoBy.map((p) => p.name).join(", ") })}</span>
                              </span>
                            )}
                            {item.issues.length > 0 && (
                              <span
                                title={item.issues.map(issueText).join("\n")}
                                className="inline-flex shrink-0 items-center gap-1 rounded border border-danger/35 bg-danger/10 px-1.5 text-[11px] font-medium text-danger"
                              >
                                <CircleAlert aria-hidden className="size-3" />
                                {t("list.issues", { count: item.issues.length })}
                              </span>
                            )}
                            <StarButton item={item} shown={isCurrent} />
                          </div>
                          {/* Compact rows leave it to the name's tooltip, and to screen readers. */}
                          <p className={compact ? "sr-only" : "truncate pl-6 text-xs text-muted"}>{!cols.has("agents") && (item.readOnly || (item.installation?.bindings.length ?? 0) > 1) && <><ClientLabel item={item} /> · </>}{item.description ?? t("list.noDescription")}</p>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          )}
        </div>
        </div>
      </div>

      <footer className="flex min-h-8 shrink-0 items-center gap-4 border-t border-border bg-surface px-4 py-1.5 text-xs text-muted">
        <span className="shrink-0">{t("list.showing", { shown: rows.length, total })}</span>
        <span className="hidden md:inline">{t("list.keys", { mod: modKey() })}</span>
      </footer>
      {menu && <ContextMenu target={menu} onClose={closeMenu} />}
    </section>
  );
}
