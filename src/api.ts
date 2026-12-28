import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import type {
  ActionRequest,
  Preview, Operation, SkillCandidate,
  AppUpdate,
  CatalogContents,
  CatalogEntry,
  Changelog,
  CheckResult,
  DownloadProgress,
  Environment,
  JobEvent,
  LastRun,
  LogArea,
  LogEntry,
  LogLevel,
  ConnectorAgent,
  McpCheck,
  McpInventory,
  McpReport,
  McpScope,
  McpServer,
  Readme,
  ScanResult,
  CloneStatus,
  Settings,
  TraySummary,
  UsageProgress,
  UsageReport,
} from "./types";

/** The update found by the last check, kept for installing. */
let pendingUpdate: Update | null = null;

const tauriApi = {
  exportSetup: (contents: string) => invoke<boolean>("export_setup", { contents }),
  scan: () => invoke<ScanResult>("scan"),
  checkUpdates: () => invoke<CheckResult>("check_updates"),
  /** Queues the jobs; they report through `onJob`. */
  previewActions: (requests: ActionRequest[]) => invoke<Preview>("preview_actions", { requests }),
  undoTarget: () => invoke<string | null>("undo_target"),
  operationHistory: () => invoke<Operation[]>("operation_history"),
  standaloneSkills: (url: string) => invoke<SkillCandidate[]>("standalone_skills", { url }),
  runActions: (planId: number) => invoke<Record<string, number>>("run_actions", { planId }),
  openFolder: (itemId: string) => invoke<void>("open_item_folder", { itemId }),
  openRepo: (itemId: string) => invoke<void>("open_item_repo", { itemId }),
  changelog: (itemId: string) => invoke<Changelog>("item_changelog", { itemId }),
  openChangelogLink: (itemId: string, url: string) => invoke<void>("open_changelog_link", { itemId, url }),
  openProjectPage: (page: ProjectPage) => invoke<void>("open_project_page", { page }),
  /** Connects to every MCP server through `claude mcp list`; as slow as the slowest server. */
  mcpStatus: () => invoke<McpReport>("mcp_status"),
  /** Explicitly test personal servers using the Codex CLI. */
  codexMcpStatus: () => invoke<McpServer[] | null>("codex_mcp_status"),
  listConnectors: (agent: ConnectorAgent) => invoke<McpServer[]>("list_connectors", { agent }),
  mcpInventory: () => invoke<McpInventory>("mcp_configured"),
  mcpConfigured: async () => (await invoke<McpInventory>("mcp_configured")).servers,
  mcpCheck: (name: string, scope: McpScope | null, folder: string | null) => invoke<McpCheck>("mcp_check", { name, scope, folder }),
  /** `claude mcp remove` for a server you added, in its folder. */
  mcpRemove: (name: string, scope: McpScope, folder: string | null) => invoke<void>("mcp_remove", { name, scope, folder }),
  /** Plugins your marketplaces list, from their catalogs on disk. */
  catalog: () => invoke<CatalogEntry[]>("catalog"),
  /** What a listed plugin whose files are on GitHub ships, read from GitHub. */
  catalogContents: (id: string) => invoke<CatalogContents>("catalog_contents", { id }),
  openCatalogPage: (id: string) => invoke<void>("open_catalog_page", { id }),
  /** Counts uses from local transcripts (only what was appended since the last run). */
  compareSkill: (itemId: string, pluginId: string) => invoke<boolean | null>("compare_skill", { itemId, pluginId }),
  clearUsage: () => invoke<void>("clear_usage"),
  usage: () => invoke<UsageReport>("usage"),
  onUsageProgress: (cb: (p: UsageProgress) => void): Promise<UnlistenFn> =>
    listen<UsageProgress>("usage-progress", (e) => cb(e.payload)),
  readme: (itemId: string) => invoke<Readme | null>("item_readme", { itemId }),
  /** Opens an https link that this item's README contains. */
  openReadmeLink: (itemId: string, url: string) => invoke<void>("open_readme_link", { itemId, url }),
  lastRuns: () => invoke<Record<string, LastRun>>("last_runs"),
  /** Null unless Kitkeeper runs from its git clone. */
  cloneStatus: () => invoke<CloneStatus | null>("clone_status"),
  /** Pulls and rebuilds the clone, then the app restarts as the new build. Resolves only on failure. */
  cloneUpdate: async (onLine: (line: string) => void) => {
    const unlisten = await listen<string>("clone-update-log", (e) => onLine(e.payload));
    try {
      await invoke<void>("clone_update");
    } finally {
      unlisten();
    }
  },
  /** The last 7 days of the log, newest first. */
  logs: () => invoke<LogEntry[]>("recent_logs"),
  /** New log entries as they are written. */
  onLog: (cb: (e: LogEntry) => void): Promise<UnlistenFn> => listen<LogEntry>("log", (e) => cb(e.payload)),
  /** For what only the UI sees, such as the release updater. */
  writeLog: (level: LogLevel, area: LogArea, message: string) => invoke<void>("write_log", { level, area, message }),
  openLogDir: () => invoke<void>("open_log_dir"),
  /** Cancels the running job and skips the queued ones. */
  stopActions: () => invoke<void>("stop_actions"),
  updateTray: (summary: TraySummary) => invoke<void>("update_tray", { summary }),
  /** Tray menu clicks that need the window: "check", "review-all", "review:<item id>", "overview", "cleanup", "app-update". */
  onTray: (cb: (id: string) => void): Promise<UnlistenFn> => listen<string>("tray", (e) => cb(e.payload)),
  /** Once a day after the last check, while the app runs (also when hidden to the tray). */
  onScheduledCheck: (cb: () => void): Promise<UnlistenFn> => listen("scheduled-check", () => cb()),
  getSettings: () => invoke<Settings>("get_settings"),
  saveSettings: (settings: Settings) => invoke<void>("save_settings", { settings }),
  environment: () => invoke<Environment>("environment"),
  setAutostart: (on: boolean) => invoke<void>("set_autostart", { on }),
  pickFolder: async () => {
    const picked = await open({ directory: true, multiple: false, title: "Choose a project folder" });
    return typeof picked === "string" ? picked : null;
  },
  onJob: (cb: (e: JobEvent) => void): Promise<UnlistenFn> => listen<JobEvent>("job", (e) => cb(e.payload)),
  checkAppUpdate: async (): Promise<AppUpdate | null> => {
    const update = await check();
    void pendingUpdate?.close().catch(() => {});
    pendingUpdate = update;
    if (!update) return null;
    return { version: update.version, currentVersion: update.currentVersion, date: update.date ?? null, notes: update.body ?? null };
  },
  /** Downloads and installs the pending update, then restarts the app. On Windows the installer closes the app itself. */
  installAppUpdate: async (onProgress: (p: DownloadProgress) => void) => {
    if (!pendingUpdate) throw new Error("No update to install. Check for updates first.");
    const progress: DownloadProgress = { downloaded: 0, total: null };
    await pendingUpdate.downloadAndInstall((e) => {
      if (e.event === "Started") progress.total = e.data.contentLength ?? null;
      else if (e.event === "Progress") progress.downloaded += e.data.chunkLength;
      onProgress({ ...progress });
    });
    await relaunch();
  },
};

// Outside Tauri in dev (plain `npm run dev` in a browser), use the mock backend.
const mock = !("__TAURI_INTERNALS__" in window) && import.meta.env.DEV ? import("./dev/mock").then((m) => m.mockApi) : null;

type Api = typeof tauriApi;
export const api: Api = mock
  ? (Object.fromEntries(
      Object.keys(tauriApi).map((k) => [k, async (...args: unknown[]) => ((await mock) as any)[k](...args)]),
    ) as Api)
  : tauriApi;

/** A URL the webview can load a local file from; only folders the backend allowed (an opened README's) work. The browser mock has none. */
export const fileSrc = (path: string) => ("__TAURI_INTERNALS__" in window ? convertFileSrc(path) : path);

/** Kitkeeper's own pages on GitHub (see `open_project_page`). */
export type ProjectPage = "repo" | "issues" | "changelog" | "license" | "translate";

/** check_updates' error while updates or installs run (lib.rs); the UI shows its own text for it. */
export const ACTIONS_RUNNING = "actions-running";

export function errorText(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  return JSON.stringify(e);
}
