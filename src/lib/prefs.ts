// Per-viewer UI preferences. Storage can be unavailable, so every access is guarded.

import type { LanguagePref } from "../i18n";
import type { DiskState, Kind, Source, Status } from "../types";

export type Theme = "system" | "light" | "dark";
/** Colour themes in index.css; each has a light and a dark variant. */
export const palettes = ["workbench", "graphite", "indigo", "rose", "contrast"] as const;
export type Palette = (typeof palettes)[number];
/** Accent colours in index.css that replace a palette's own accent; "theme" keeps it. */
export const accents = ["theme", "violet", "blue", "teal", "green", "pink"] as const;
export type Accent = (typeof accents)[number];
/** The accent a palette already has, left out of its picker. Workbench differs from Violet only in the button gradient. */
export const ownAccent: Partial<Record<Palette, Accent>> = { workbench: "violet" };
export type SortKey = "agents" | "name" | "kind" | "location" | "source" | "version" | "status" | "updated" | "installed" | "cost" | "uses" | "lastUsed";
/** Library columns you can show or hide (Columns menu); Name and Status always show. */
export const listColumns = ["agents", "type", "source", "location", "version", "cost", "uses", "lastUsed", "updated", "installed"] as const;
export type ListColumn = (typeof listColumns)[number];
export type GridColumn = ListColumn | "name" | "status" | "actions";
export const defaultColumnOrder: GridColumn[] = [
  "name", "agents", "type", "source", "location", "version", "status",
  "cost", "uses", "lastUsed", "updated", "installed", "actions",
];
/** "Show only" filters that cut across type and source. */
export type Flag = "favorite" | "mod" | "issues" | "unused" | "twice" | "hooks";
/** Where the Library's filters sit: a bar above the list, or a column beside it. */
export type FilterPlacement = "top" | "side";
export const detailWidths = { min: 320, max: 720, initial: 380 };
/** The bottom panel's tabs, as in VS Code: the job queue and the log. */
export type PanelTab = "activity" | "log";
/** Dragged below half of `min`, the panel closes to its tab strip. Its maximum depends on the window. */
export const panelHeights = { min: 140, initial: 280 };

export interface Filters {
  kinds: Kind[];
  statuses: (Status | DiskState)[];
  sources: Source[];
  origins: string[];
  enabled: "all" | "enabled" | "disabled";
  flags: Flag[];
}

export interface Prefs {
  theme: Theme;
  palette: Palette;
  accent: Accent;
  language: LanguagePref;
  sort: { key: SortKey; desc: boolean };
  filters: Filters;
  columns: ListColumn[];
  columnOrder: GridColumn[];
  inventoryFields: ListColumn[];
  /** Ids of starred items. */
  favorites: string[];
  filterPlacement: FilterPlacement;
  /** While details are open beside the Library list, the list keeps only name, status and the switch. */
  shortList: boolean;
  /** Library rows at 36px with the description as a tooltip (Columns menu). */
  compactRows: boolean;
  detailWidth: number;
  /** The bottom panel: open or just its tab strip, which tab, its height when open,
   *  and the newest log entry the user has seen (errors after it get a badge). */
  panel: { open: boolean; tab: PanelTab; height: number; logSeen: string };
  /** Discover: plugins you hid, and every plugin the marketplaces listed when it last read them
   *  (null until the first read, so nothing counts as new then). */
  discoverHidden: string[];
  discoverSeen: string[] | null;
}

export const emptyFilters: Filters = { kinds: [], statuses: [], sources: [], origins: [], enabled: "all", flags: [] };

const defaults: Prefs = {
  theme: "system",
  palette: "workbench",
  accent: "theme",
  language: "system",
  sort: { key: "status", desc: false },
  filters: emptyFilters,
  inventoryFields: ["source", "location"],
  columnOrder: defaultColumnOrder,
  columns: ["agents", "type", "version", "uses", "lastUsed", "updated"],
  favorites: [],
  filterPlacement: "top",
  shortList: false,
  compactRows: false,
  detailWidth: detailWidths.initial,
  panel: { open: false, tab: "activity", height: panelHeights.initial, logSeen: "" },
  discoverHidden: [],
  discoverSeen: null,
};

const KEY = "skillshelf.prefs.v1";

export function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaults;
    const p = JSON.parse(raw) as Partial<Prefs> & { columnVersion?: number };
    // Add Agents once to existing layouts. Respect an explicit opt-out on later launches.
    if (Array.isArray(p.columns) && !p.columnVersion && !p.columns.includes("agents")) {
      p.columns = ["agents", ...p.columns];
    }
    const favorites = Array.isArray(p.favorites)
      ? [...new Set(p.favorites.filter((id) => typeof id === "string" && id.length > 0))]
      : [];
    const order = Array.isArray(p.columnOrder) ? p.columnOrder.filter((c) => defaultColumnOrder.includes(c)) : [];
    const columnOrder = [...new Set([...order, ...defaultColumnOrder])];
    return { ...defaults, ...p, columnOrder, favorites, filters: { ...emptyFilters, ...p.filters }, panel: { ...defaults.panel, ...p.panel } };
  } catch {
    return defaults;
  }
}

export function savePrefs(p: Prefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...p, columnVersion: 1 }));
  } catch {
    /* storage unavailable: preferences just won't persist */
  }
}

const media = typeof window !== "undefined" ? window.matchMedia("(prefers-color-scheme: dark)") : null;

/** The `data-accent` for a palette, or undefined to keep its own accent: High contrast always, and the accent it already has. */
export const accentAttr = (palette: Palette, accent: Accent) =>
  palette === "contrast" || accent === "theme" || accent === ownAccent[palette] ? undefined : accent;

export function applyTheme(theme: Theme, palette: Palette, accent: Accent) {
  const dark = theme === "dark" || (theme === "system" && !!media?.matches);
  const root = document.documentElement.dataset;
  root.theme = dark ? "dark" : "light";
  root.palette = palette;
  const a = accentAttr(palette, accent);
  if (a) root.accent = a;
  else delete root.accent;
}

export function onSystemThemeChange(cb: () => void) {
  media?.addEventListener("change", cb);
  return () => media?.removeEventListener("change", cb);
}
