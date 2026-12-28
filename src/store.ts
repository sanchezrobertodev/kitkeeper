import { useMemo } from "react";
import { create } from "zustand";
import { ACTIONS_RUNNING, api, errorText } from "./api";
import { useAppUpdate } from "./appUpdate";
import { applyLanguage, group, t, type LanguagePref } from "./i18n";
import { canUpdate } from "./lib/format";
import { isUnused, sessionTokens } from "./lib/insights";
import {
  type Accent,
  applyTheme,
  detailWidths,
  emptyFilters,
  type FilterPlacement,
  type Filters,
  loadPrefs,
  type Palette,
  type Prefs,
  savePrefs,
  defaultColumnOrder,
  type GridColumn,
  type ListColumn,
  type SortKey,
  type Theme,
} from "./lib/prefs";
import type { ActionRequest, CatalogContents, CatalogEntry, ConnectorAgent, Item, Job, JobEvent, McpCheck, McpReport, McpServer, Settings, TraySummary, Usage, UsageProgress, UsageReport } from "./types";

export type Busy = "idle" | "scanning" | "checking";
import { clients, initialScope, projectInventory, scanView, setDeferral, type Scope } from "./lib/inventory";
import type { Inventory, Preview } from "./types";

export type Screen = "overview" | "library" | "discover" | "cleanup" | "mcp" | "settings";
export type SettingsSection = "general" | "appearance" | "updates" | "projects" | "agents" | "about";

export type Confirmation =
  | { type: "preview"; plan: Preview; submitted?: (jobs: Record<string, number>) => void }
  | { type: "update"; items: Item[]; plan?: Preview; error?: string }
  | { type: "uninstall"; items: Item[] }
  | { type: "install"; entry: CatalogEntry }
  | { type: "command"; job: Job }
  | { type: "mcpRemove"; server: McpServer }
  | { type: "pluginOff"; item: Item; server: McpServer };

interface State extends Prefs {
  raw: Item[];
  previewing: boolean;
  applyPlan: (plan: Preview) => Promise<void>;
  defer: (item?: Item, days?: number) => void;
  scope: Scope;
  inventory?: Inventory;
  setScope: (patch: Partial<Scope>) => void;
  items: Item[];
  busy: Busy;
  scannedAt: number | null;
  checkedAt: number | null;
  warnings: string[];
  error: string | null;
  /** An update check was refused because updates or installs (from before a reload) still run. */
  checkBlocked: boolean;
  query: string;
  selected: Set<string>;
  revealRequest: { id: string } | null;
  activeId: string | null;
  detailOpen: boolean;
  jobs: Record<number, Job>;
  /** First job of the current batch: jobs queued while nothing else was running start a new one. */
  batchFrom: number;
  /** Uses per item id from local transcripts; null until the first count finishes. */
  usage: Record<string, Usage> | null;
  /** Uses of each MCP server, by the name its tools carry. */
  mcpUsage: Record<string, Usage> | null;
  usageProgress: UsageProgress | null;
  usageInfo: Omit<UsageReport, "byItem" | "byMcp"> | null;
  usageWarning: string | null;
  resetUsage: (rebuild: boolean) => Promise<void>;
  /** The latest explicit Claude check in this session. */
  mcp: McpReport | null;
  /** Passive configuration inventory for all included agents. */
  mcpConfigured: McpServer[] | null;
  // Account reports live in memory only. Missing and successfully loaded with zero rows are distinct.
  connectors: Partial<Record<ConnectorAgent, McpServer[]>>;
  connectorBusy: ConnectorAgent | null;
  connectorErrors: Partial<Record<ConnectorAgent, boolean>>;
  loadConnectors: (agent: ConnectorAgent) => Promise<void>;
  mcpIndividual: Record<string, McpCheck>;
  mcpBusy: boolean;
  mcpError: string | null;
  /** Plugins your marketplaces list; null until Discover first opens. */
  catalog: CatalogEntry[] | null;
  catalogError: string | null;
  catalogRevision: number;
  /** Discover's search, apart from the Library's. */
  discoverQuery: string;
  mcpQuery: string;
  /** Plugins that appeared in a marketplace since Discover last read them; marked New until Kitkeeper restarts. */
  catalogNew: string[];
  /** Contents read from GitHub for plugins whose files aren't in the marketplace copy, until the next update check. */
  catalogLooked: Record<string, CatalogContents>;
  restartNeeded: boolean;
  confirmation: Confirmation | null;
  settings: Settings;
  screen: Screen;
  settingsSection: SettingsSection;

  init: () => Promise<void>;
  /** Rescans, then checks for updates: always with `check: true`; with "due", when the interval has passed or an item has no verdict yet. */
  refresh: (opts?: { check?: boolean | "due" }) => Promise<void>;
  checkUpdates: () => Promise<void>;
  run: (requests: ActionRequest[], submitted?: (jobs: Record<string, number>) => void) => Promise<void>;
  stop: () => Promise<void>;
  loadUsage: () => Promise<void>;
  loadMcp: () => Promise<void>;
  /** Sets the in-memory Claude report. */
  setMcp: (mcp: McpReport) => void;
  loadCatalog: () => Promise<void>;
  /** Reads a listed plugin's contents from GitHub and keeps them; throws what went wrong. */
  lookUpContents: (id: string) => Promise<void>;
  setDiscoverQuery: (q: string) => void;
  setMcpQuery: (q: string) => void;
  /** Hides plugins from Discover, or shows them again. */
  setHidden: (ids: string[], on: boolean) => void;
  /** Opens the Library with only these filters. */
  browse: (f: Partial<Filters>) => void;
  /** Opens one item's details in the Library, clearing filters so its row is visible. */
  reveal: (id: string) => void;
  onJob: (e: JobEvent) => void;
  setQuery: (q: string) => void;
  setFilters: (f: Partial<Filters>) => void;
  clearFilters: () => void;
  setSort: (key: SortKey) => void;
  moveColumn: (from: GridColumn, to: GridColumn) => void;
  resetColumnOrder: () => void;
  toggleColumn: (column: ListColumn) => void;
  setTheme: (t: Theme) => void;
  setPalette: (p: Palette) => void;
  setAccent: (a: Accent) => void;
  setLanguage: (l: LanguagePref) => void;
  setActive: (id: string | null, open?: boolean) => void;
  closeDetail: () => void;
  toggleSelected: (id: string) => void;
  setSelected: (ids: string[]) => void;
  /** Stars or unstars these items. */
  setFavorite: (ids: string[], on: boolean) => void;
  setFilterPlacement: (p: FilterPlacement) => void;
  setShortList: (on: boolean) => void;
  setCompactRows: (on: boolean) => void;
  setDetailWidth: (w: number) => void;
  /** Saves unless `save` is false (while dragging the panel's edge). */
  setPanel: (patch: Partial<Prefs["panel"]>, save?: boolean) => void;
  clearFinishedJobs: () => void;
  confirm: (c: Confirmation | null) => void;
  dismissRestart: () => void;
  dismissWarnings: () => void;
  setScreen: (screen: Screen) => void;
  setSettingsSection: (section: SettingsSection) => void;
  saveSettings: (s: Settings) => Promise<void>;
}

const prefs = loadPrefs();
let lastTray = "";

// Old reports can contain free-form CLI diagnostics. Only keep new check results in memory.
try { localStorage.removeItem("skillshelf.mcp.v1"); } catch { /* optional storage */ }

export const updatable = (items: Item[]) => items.filter((i) => !i.deferred && i.status === "updateAvailable" && canUpdate(i));
export function updateSummary(items: Item[]) {
  const available = items.filter((i) => !i.readOnly && !i.deferred && i.status === "updateAvailable");
  const manual = available.filter((i) => !canUpdate(i));
  const incomplete = items.filter((i) => !i.readOnly && ["unknown", "unchecked", "error"].includes(i.status));
  return { available, manual, automatic: updatable(available), incomplete };
}

export function showManualUpdates() {
  const s = useStore.getState();
  const { manual } = updateSummary(s.items);
  if (manual.length === 1) s.reveal(manual[0].id);
  else if (manual.length) s.browse({ statuses: ["updateAvailable"], sources: [...new Set(manual.map((i) => i.source))] });
}

export const isActive = (j: Job) => j.state === "queued" || j.state === "running";

/**
 * Items with a queued or running job (only `action` ones, if given). The selector returns a string, so a
 * component re-renders when that set changes, not on every line of job output.
 */
export function useBusyIds(action?: Job["action"]) {
  const key = useStore((s) =>
    Object.values(s.jobs)
      .filter((j) => isActive(j) && (!action || j.action === action))
      .map((j) => j.itemId)
      .sort()
      .join("\n"),
  );
  return useMemo(() => new Set(key ? key.split("\n") : []), [key]);
}

/** A marketplace refresh may change files even if the check fails or its timestamp stays the same. */
function invalidateCatalog(s: State) {
  return { catalogRevision: s.catalogRevision + 1, catalog: null, catalogError: null, catalogLooked: {},
    confirmation: s.confirmation?.type === "install" ? null : s.confirmation };
}

function keepReview(s: State, items: Item[]) {
  const review = s.confirmation;
  if (review?.type !== "update") return review;
  const byId = new Map(items.map((i) => [i.id, i]));
  return review.items.every((i) => {
    const current = byId.get(i.id);
    return current && current.version === i.version && current.latest === i.latest && current.status === i.status &&
      current.path === i.path && current.source === i.source && current.origin === i.origin;
  }) ? review : null;
}

function appUpdateLabel(): string | null {
  const { clone, update } = useAppUpdate.getState();
  if (!clone) return update?.version ?? null;
  return clone.behind && !clone.blocked ? t("app.commitsBehind", { count: clone.behind }) : null;
}

function traySummary(s: State): TraySummary {
  const summary = updateSummary(s.items);
  const readOnly = s.scope.agent !== "claude";
  const scope = [s.scope.agent === "all" ? t("agents.all") : clients[s.scope.agent],
    s.scope.project === "*" ? t("agents.projects") : s.scope.project || t("agents.global"),
    s.scope.filter === "any" ? "" : t(`agents.${s.scope.filter}`)].filter(Boolean).join(" · ");
  return {
    scope, readOnly,
    manual: summary.manual.length,
    incomplete: s.checkedAt ? summary.incomplete.length : 0,
    updates: summary.automatic.map((i) => [i.id, i.name]),
    checking: s.busy === "checking",
    tokens: !readOnly && s.items.length ? sessionTokens(s.items) : null,
    unused: !readOnly && s.usage ? s.items.filter((i) => isUnused(i, s.usage)).length : null,
    appUpdate: appUpdateLabel(),
    text: group("tray."),
  };
}
/**
 * A rescan asked for while a scan or check ran, or after an action finished. It runs once nothing is
 * busy and the queue has drained, checking if any caller asked for a check.
 */
let pending: { check?: boolean | "due" } | null = null;
const DAY_MS = 86_400_000;

export const useStore = create<State>((set, get) => {
  let claudeFilters = prefs.filters;
  const persist = () => {
    const { theme, palette, accent, language, sort, filters, columns, columnOrder, inventoryFields, favorites, filterPlacement, shortList, compactRows, detailWidth, panel, discoverHidden, discoverSeen } = get();
    if (get().scope.agent === "claude") claudeFilters = filters;
    savePrefs({ theme, palette, accent, language, sort, filters: claudeFilters, columns, columnOrder, inventoryFields, favorites, filterPlacement, shortList, compactRows, detailWidth, panel, discoverHidden, discoverSeen });
  };
  const runPending = () => {
    const s = get();
    if (!pending || s.busy !== "idle" || Object.values(s.jobs).some(isActive)) return;
    const opts = pending;
    pending = null;
    void s.refresh(opts);
  };

  return {
    ...prefs,
    raw: [],
    previewing: false,
    defer: (item, days) => {
      setDeferral(item, days);
      set((s) => ({ items: projectInventory(s.raw, s.inventory, s.scope), confirmation: null }));
    },
    scope: initialScope,
    setScope: (patch) => {
      set((s) => {
        const scope = { ...s.scope, ...patch };
        return { scope, items: projectInventory(s.raw, s.inventory, scope), selected: new Set<string>(), activeId: null,
          detailOpen: false, query: "", mcpQuery: "", filters: emptyFilters,
          confirmation: s.confirmation?.type === "command" ? s.confirmation : null };
      });
      persist();
      if (patch.agent === "claude" && !get().usageInfo) void get().loadUsage();
    },
    items: [],
    busy: "idle",
    scannedAt: null,
    checkedAt: null,
    warnings: [],
    error: null,
    checkBlocked: false,
    query: "",
    selected: new Set(),
    revealRequest: null,
    activeId: null,
    detailOpen: false,
    jobs: {},
    batchFrom: 0,
    usage: null,
    mcpUsage: null,
    usageProgress: null,
    usageInfo: null,
    usageWarning: null,
    mcp: null,
    mcpConfigured: null,
    connectors: {},
    connectorBusy: null,
    connectorErrors: {},
    mcpIndividual: {},
    mcpBusy: false,
    mcpError: null,
    catalog: null,
    catalogError: null,
    catalogRevision: 0,
    discoverQuery: "",
    mcpQuery: "",
    catalogNew: [],
    catalogLooked: {},
    restartNeeded: false,
    confirmation: null,
    settings: { pauseUsage: false, projects: [], autoCheck: true, checkInterval: "daily", closeToTray: true, notifications: true },
    screen: "library",
    settingsSection: "general",

    init: async () => {
      const syncTray = () => {
        const summary = traySummary(get());
        const json = JSON.stringify(summary);
        if (json === lastTray) return;
        lastTray = json;
        api.updateTray(summary).catch(() => {});
      };
      useStore.subscribe(syncTray);
      useAppUpdate.subscribe(syncTray);
      void api.onUsageProgress((usageProgress) => set({ usageProgress }));
      void api.onScheduledCheck(() => {
        void get().refresh({ check: true });
        void useAppUpdate.getState().check({ quiet: true });
      });
      void api.onTray((id) => {
        const s = get();
        if (id === "check") void s.refresh({ check: true });
        else if (id === "manual") showManualUpdates();
        else if (id === "incomplete") s.browse({ statuses: ["error", "unchecked", "unknown"] });
        else if (id === "review-all") {
          const items = updatable(s.items);
          if (items.length) s.confirm({ type: "update", items });
        }
        else if (id.startsWith("review:")) {
          const item = s.items.find((i) => i.id === id.slice("review:".length));
          if (item && updatable([item]).length) s.confirm({ type: "update", items: [item] });
        } else if (id === "overview" || id === "cleanup") s.setScreen(id);
        else if (id === "app-update") useAppUpdate.getState().setNotesOpen(true);
      });
      try {
        set({ settings: await api.getSettings() });
      } catch (e) {
        set({ error: errorText(e) });
      }
      await get().refresh({ check: "due" });
    },

    refresh: async (opts) => {
      if (get().busy !== "idle") {
        pending = { check: pending?.check || opts?.check };
        return;
      }
      set({ busy: "scanning", error: null });
      try {
        // The scan command already keeps the last check's verdicts (scan::keep_verdicts).
        const r = await api.scan();
        const view = scanView(r.items, r.inventory, get().scope, get().settings);
        const ids = new Set(view.items.map((i) => i.id));
        set((s) => ({
          ...(r.checkedAt !== s.checkedAt ? invalidateCatalog(s) : {}),
          ...(s.confirmation?.type === "update" ? { confirmation: keepReview(s, r.items) } : {}),
          ...view,
          mcpIndividual: {},
          ...(view.scope.agent !== s.scope.agent ? { filters: emptyFilters, query: "", detailOpen: false } : {}),
          warnings: r.warnings,
          scannedAt: r.scannedAt,
          checkedAt: r.checkedAt,
          selected: new Set([...s.selected].filter((id) => ids.has(id))),
          activeId: s.activeId && ids.has(s.activeId) ? s.activeId : null,
        }));
      } catch (e) {
        set({ error: errorText(e), busy: "idle" });
        runPending();
        return;
      }
      set({ busy: "idle" });
      if (get().scope.agent !== "claude") {
        runPending();
        return;
      }
      void get().loadUsage();
      // checkUpdates runs the pending rescan itself when it finishes.
      const { settings, checkedAt, items } = get();
      // An item new or changed since the last check (installed outside Kitkeeper, say) has no verdict to keep.
      const due =
        settings.autoCheck &&
        (Date.now() - (checkedAt ?? 0) >= (settings.checkInterval === "weekly" ? 7 : 1) * DAY_MS || items.some((i) => i.status === "unchecked"));
      if (opts?.check === "due" ? due : (opts?.check ?? settings.autoCheck)) await get().checkUpdates();
      else runPending();
    },

    loadConnectors: async (agent) => {
      const s = get();
      if (s.connectorBusy || s.mcpBusy || s.settings.excludedAgents?.includes(agent)) return;
      set({ connectorBusy: agent, connectorErrors: { ...s.connectorErrors, [agent]: false } });
      try {
        const rows = await api.listConnectors(agent);
        if (!get().settings.excludedAgents?.includes(agent)) {
          set((st) => ({ connectors: { ...st.connectors, [agent]: rows } }));
        }
      } catch {
        set((st) => ({
          connectors: { ...st.connectors, [agent]: undefined },
          connectorErrors: { ...st.connectorErrors, [agent]: true },
        }));
      } finally {
        set({ connectorBusy: null });
      }
    },
    loadMcp: async () => {
      if (get().mcpBusy || get().connectorBusy || get().scope.agent !== 'claude' || get().scope.project !== '*') return;
      set({ mcpBusy: true, mcpError: null });
      try {
        const mcp = await api.mcpStatus();
        if (get().settings.excludedAgents?.includes("claude")) return;
        set((s) => ({
          // A later connector refresh replaces the account snapshot independently of server health.
          mcp: { ...mcp, servers: mcp.servers.filter((row) => !row.claudeAi) },
          mcpIndividual: {},
          connectors: { ...s.connectors, claude: mcp.servers.filter((row) => row.claudeAi) },
          connectorErrors: { ...s.connectorErrors, claude: false },
        }));
      } catch (e) {
        set({ mcpError: errorText(e) });
      } finally {
        set({ mcpBusy: false });
      }
    },

    setMcp: (mcp) => set({ mcp }),

    loadCatalog: async () => {
      // Discover asks on every visit; the lists change only with a check (it refreshes the marketplaces).
      const { catalog, catalogRevision, busy } = get();
      if (catalog || busy === "checking") return;
      try {
        const catalog = await api.catalog();
        if (catalogRevision !== get().catalogRevision) return;
        const seen = get().discoverSeen;
        const known = new Set(seen);
        const fresh = seen ? catalog.filter((e) => !known.has(e.id)).map((e) => e.id) : [];
        set((s) => ({
          catalog,
          catalogError: null,
          catalogNew: [...new Set([...s.catalogNew, ...fresh])],
          discoverSeen: catalog.map((e) => e.id),
        }));
        persist();
      } catch (e) {
        if (catalogRevision === get().catalogRevision) set({ catalogError: errorText(e) });
      }
    },
    lookUpContents: async (id) => {
      const { catalogRevision } = get();
      const contents = await api.catalogContents(id);
      if (catalogRevision !== get().catalogRevision) return;
      set((s) => ({ catalogLooked: { ...s.catalogLooked, [id]: contents } }));
    },
    setDiscoverQuery: (discoverQuery) => set({ discoverQuery }),
    setMcpQuery: (mcpQuery) => set({ mcpQuery }),
    setHidden: (ids, on) => {
      set((s) => ({ discoverHidden: on ? [...new Set([...s.discoverHidden, ...ids])] : s.discoverHidden.filter((id) => !ids.includes(id)) }));
      persist();
    },

    resetUsage: async (rebuild) => {
      if (get().usageProgress) return;
      set({ usageProgress: { read: 0, total: 0 } });
      try {
        await api.clearUsage();
        set((s) => ({
          usageInfo: null, usage: null, mcpUsage: null, usageWarning: null,
          warnings: s.warnings.filter((warning) => warning !== s.usageWarning),
        }));
      } finally {
        set({ usageProgress: null });
      }
      if (rebuild) await get().loadUsage();
    },

    loadUsage: async () => {
      if (get().scope.agent !== "claude" || get().settings.pauseUsage || get().usageProgress) return;
      // Retrying the index must not duplicate errors or dismiss unrelated scan warnings.
      set((s) => ({
        usageProgress: { read: 0, total: 0 }, usageWarning: null,
        warnings: s.warnings.filter((warning) => warning !== s.usageWarning),
      }));
      try {
        const { byItem, byMcp, ...usageInfo } = await api.usage();
        const usable = usageInfo.coverage === "usable" && !get().settings.pauseUsage;
        set({ usageInfo, usage: usable ? byItem : null, mcpUsage: usable ? byMcp : null });
      } catch (e) {
        const usageWarning = t("app.usageFailed", { error: errorText(e) });
        set((s) => ({ usageInfo: null, usage: null, mcpUsage: null, usageWarning, warnings: [...s.warnings, usageWarning] }));
      } finally {
        set({ usageProgress: null });
      }
    },

    checkUpdates: async () => {
      if (get().busy !== "idle") return;
      if (get().scope.agent !== "claude") return get().refresh({ check: false });
      // The backend refuses a check while actions run; the rescan after the queue drains does it instead.
      if (Object.values(get().jobs).some(isActive)) {
        pending = { check: true };
        return;
      }
      set((s) => ({ ...invalidateCatalog(s), busy: "checking", error: null, checkBlocked: false }));
      try {
        const r = await api.checkUpdates();
        set((s) => ({
          ...scanView(r.items, s.inventory, s.scope, s.settings),
          checkedAt: r.checkedAt,
          confirmation: keepReview(s, r.items),
          warnings: [...new Set([...s.warnings, ...r.warnings])],
        }));
      } catch (e) {
        const text = errorText(e);
        set(text === ACTIONS_RUNNING ? { checkBlocked: true } : { error: text });
      } finally {
        set({ busy: "idle" });
        runPending();
      }
    },

    run: async (requests, submitted) => {
      const scope = get().scope;
      const current = get().confirmation;
      const review = current?.type === "update" && !current.plan && requests.every((r) => r.action === "update") ? current : null;
      const codex = scope.agent === "codex" && requests.every((r) => /^(codex|undo):/.test(r.itemId));
      const standalone = (scope.agent === "codex" || scope.agent === "cursor") && requests.every((r) =>
        r.action === "install" && r.itemId.startsWith("standalone:" + scope.agent + ":"));
      if (get().previewing || (scope.agent !== "claude" && !codex && !standalone) || requests.some((r) => r.itemId.startsWith("installation:"))) return;
      const active = Object.values(get().jobs).filter(isActive);
      requests = requests.filter((r) => !active.some((j) => j.itemId === r.itemId));
      if (!requests.length) {
        if (review) set({ confirmation: { ...review, error: t("review.busy") } });
        return;
      }
      set({ previewing: true });
      try {
        const plan = await api.previewActions(requests);
        // A scan, close or scope change can invalidate a review while its ticket is prepared.
        if (get().scope !== scope || get().confirmation !== review) return;
        set({ confirmation: review ? { ...review, plan, error: undefined } : { type: "preview", plan, submitted } });
      } catch (e) {
        if (review) {
          if (get().confirmation === review) set({ confirmation: { ...review, error: errorText(e) } });
        } else set({ error: errorText(e) });
      } finally {
        set({ previewing: false });
      }
    },

    applyPlan: async (plan) => {
      const current = get().confirmation;
      if ((current?.type !== "preview" && current?.type !== "update") || current.plan !== plan) return;
      if (current.type === "update" && get().busy !== "idle") return;
      set({ confirmation: null });
      try {
        const jobs = await api.runActions(plan.id);
        if (current.type === "preview") current.submitted?.(jobs);
        get().setPanel({ open: true, tab: "activity" });
      } catch (e) {
        set({ error: errorText(e) });
      }
    },

    stop: async () => {
      try {
        await api.stopActions();
      } catch (e) {
        set({ error: errorText(e) });
      }
    },

    onJob: (e) => {
      set((s) => {
        const prev = s.jobs[e.jobId];
        const idle = !Object.values(s.jobs).some(isActive);
        const batchFrom = !prev && idle ? e.jobId : s.batchFrom;
        const job: Job = prev ?? {
          jobId: e.jobId,
          itemId: e.itemId,
          itemName: e.itemName,
          action: e.action,
          state: "queued",
          logs: [],
          message: null,
          confirm: null,
          startedAt: Date.now(),
        };
        const next: Job =
          e.state === "log"
            ? { ...job, logs: [...job.logs, e.line ?? ""].slice(-500) }
            : { ...job, state: e.state, message: e.message ?? job.message, confirm: e.confirm ?? job.confirm };
        const item = s.raw.find((i) => i.id === e.itemId);
        // A plugin being installed isn't in the scan yet.
        const restartNeeded = s.restartNeeded || (e.state === "success" && (item?.kind === "plugin" || e.action === "install"));
        const confirmation =
          e.state === "needsConfirmation" && !s.confirmation ? ({ type: "command", job: next } as const) : s.confirmation;
        return { jobs: { ...s.jobs, [e.jobId]: next }, batchFrom, restartNeeded, confirmation };
      });

      // Only these change what a check would say; the rescan keeps every other verdict.
      if (["success", "failed", "cancelled"].includes(e.state))
        pending = { check: pending?.check || e.action === "update" || e.action === "install" || e.action === "reinstall" };
      runPending();
    },

    // Searching always shows the results, wherever you typed.
    setQuery: (query) => set({ query, screen: "library" }),
    setFilters: (f) => {
      set((s) => ({ filters: { ...s.filters, ...f } }));
      persist();
    },
    browse: (f) => {
      set({ filters: { ...emptyFilters, ...f }, query: "", screen: "library" });
      persist();
    },
    reveal: (id) => {
      get().browse({});
      set({ activeId: id, detailOpen: true, revealRequest: { id } });
    },
    clearFilters: () => {
      set({ filters: emptyFilters, query: "" });
      persist();
    },
    setSort: (key) => {
      set((s) => ({ sort: { key, desc: s.sort.key === key ? !s.sort.desc : false } }));
      persist();
    },
    moveColumn: (from, to) => {
      if (from === to) return;
      const columnOrder = [...get().columnOrder];
      const target = columnOrder.indexOf(to);
      columnOrder.splice(columnOrder.indexOf(from), 1);
      columnOrder.splice(target, 0, from);
      set({ columnOrder });
      persist();
    },
    resetColumnOrder: () => {
      set({ columnOrder: defaultColumnOrder });
      persist();
    },
    toggleColumn: (column) => {
      set((s) => {
        const key = s.scope.agent !== "claude" && (column === "source" || column === "location") ? "inventoryFields" : "columns";
        const current = s[key];
        return { [key]: current.includes(column) ? current.filter((c) => c !== column) : [...current, column] };
      });
      persist();
    },
    setTheme: (theme) => {
      applyTheme(theme, get().palette, get().accent);
      set({ theme });
      persist();
    },
    setPalette: (palette) => {
      applyTheme(get().theme, palette, get().accent);
      set({ palette });
      persist();
    },
    setAccent: (accent) => {
      applyTheme(get().theme, get().palette, accent);
      set({ accent });
      persist();
    },
    setLanguage: async (language) => {
      // The store changes once the text has loaded, so the tray (rebuilt on store changes) gets the new language.
      await applyLanguage(language);
      set({ language });
      persist();
    },
    setActive: (activeId, open = true) => set((s) => ({ activeId, detailOpen: open || s.detailOpen })),
    closeDetail: () => set({ detailOpen: false }),
    toggleSelected: (id) =>
      set((s) => {
        const selected = new Set(s.selected);
        if (selected.has(id)) selected.delete(id);
        else selected.add(id);
        return { selected };
      }),
    setSelected: (ids) => set({ selected: new Set(ids) }),
    setFavorite: (ids, on) => {
      set((s) => ({ favorites: on ? [...new Set([...s.favorites, ...ids])] : s.favorites.filter((id) => !ids.includes(id)) }));
      persist();
    },
    setFilterPlacement: (filterPlacement) => {
      set({ filterPlacement });
      persist();
    },
    setShortList: (shortList) => {
      set({ shortList });
      persist();
    },
    setCompactRows: (compactRows) => {
      set({ compactRows });
      persist();
    },
    setDetailWidth: (w) => {
      set({ detailWidth: Math.round(Math.max(detailWidths.min, Math.min(detailWidths.max, w))) });
      persist();
    },
    setPanel: (patch, save = true) => {
      set((s) => ({ panel: { ...s.panel, ...patch } }));
      if (save) persist();
    },
    clearFinishedJobs: () =>
      set((s) => ({
        jobs: Object.fromEntries(Object.entries(s.jobs).filter(([, j]) => isActive(j))),
      })),
    confirm: (confirmation) => set({ confirmation }),
    dismissRestart: () => set({ restartNeeded: false }),
    dismissWarnings: () => set({ warnings: [] }),
    setScreen: (screen) => set({ screen }),
    setSettingsSection: (settingsSection) => set({ settingsSection }),
    saveSettings: async (settings) => {
      if (settings.excludedAgents?.includes("codex")) settings = { ...settings, codexWrites: false, codexInstalls: false };
      if (settings.excludedAgents?.includes("cursor")) settings = { ...settings, cursorInstalls: false };
      if (settings.excludedAgents?.includes("claude")) settings = { ...settings, standaloneInstalls: false, presetWrites: false };
      const agentsChanged = settings.excludedAgents?.join() !== get().settings.excludedAgents?.join();
      const projectsChanged = settings.projects.join("\n") !== get().settings.projects.join("\n");
      await api.saveSettings(settings);
      const resumed = get().settings.pauseUsage && !settings.pauseUsage;
      set(settings.pauseUsage ? { settings, usage: null, mcpUsage: null } : { settings });
      if (agentsChanged) set({ connectors: {}, connectorErrors: {}, mcp: null });
      if (projectsChanged || agentsChanged) await get().refresh({ check: false });
      else if (resumed) await get().loadUsage();
    },
  };
});
