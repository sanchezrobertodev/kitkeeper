// Mirrors src-tauri/src/model.rs and actions.rs.

export type Kind = "plugin" | "skill";
export type Source = "marketplace" | "synced" | "desktop" | "skillsCli" | "local" | "project";
export type Status =
  | "unchecked"
  | "upToDate"
  | "updateAvailable"
  | "unknown"
  | "managed"
  | "builtIn"
  | "untracked"
  | "error"
  | "moved"
  | "removed";

export interface Child {
  kind: "skill" | "command" | "agent" | "mcp" | "hook";
  name: string;
  description: string | null;
}

export type Agent = "claude" | "codex" | "cursor";
export interface Binding {
  incomplete?: boolean;
  agent: Agent;
  client: "code" | "codex" | "cursor";
  path: string;
  origin: "shared" | "native" | "compat" | "admin";
  project: string | null;
  itemId: string | null;
  observation: { at: number; result: "found" | "disabled" | "unknown"; coverage: "disk" };
}
export interface Installation {
  id: string;
  name: string;
  description: string | null;
  version: string | null;
  bindings: Binding[];
}
export interface Inventory {
  desktop?: boolean;
  detected: Agent[];
  installations: Installation[];
  diagnostics: { agent: Agent; path: string; issue: "config" | "unresolved" | "limited" }[];
}

export type DiskState = Binding["observation"]["result"] | "mixed";

export interface Item {
  cursorIncomplete?: boolean;
  diskState?: DiskState;
  desktopCode?: boolean;
  installation?: Installation;
  readOnly?: boolean;
  deferred?: boolean;
  id: string;
  kind: Kind;
  source: Source;
  name: string;
  description: string | null;
  version: string | null;
  latest: string | null;
  status: Status;
  statusDetail: string | null;
  scope: string | null;
  enabled: boolean | null;
  path: string | null;
  repoUrl: string | null;
  origin: string | null;
  installedAt: string | null;
  updatedAt: string | null;
  children: Child[];
  notes: string[];
  meta: Record<string, string>;
  /** Plugins only: size of the plugin's saved data folder; null when it's missing or empty. */
  dataBytes: number | null;
  /** A Claude Code mod: a plugin whose hooks/hooks.json loads UI modules. */
  isMod: boolean;
  /** Made by Anthropic: built in, a skill from Anthropic's GitHub, or a plugin naming Anthropic as author that is synced or from a marketplace there. */
  byAnthropic: boolean;
  /** Rough tokens added to every session while it's on (skill, command and agent listings). */
  cost: Cost | null;
  issues: Issue[];
  /** Set when status is "moved" or "removed". */
  upstream: Upstream | null;
}

export interface Cost {
  total: number;
  parts: { kind: "skill" | "command" | "agent"; name: string; tokens: number }[];
}

export interface Issue {
  code:
    | "codex-metadata"
    | "no-frontmatter"
    | "bad-frontmatter"
    | "no-description"
    | "long-description"
    | "link-replaced"
    | "duplicate-name";
  /** English; the UI shows its own text for `code`, filled from `params`. */
  message: string;
  params?: Record<string, string>;
}

export interface Upstream {
  /** owner/repo the skill lives in now. */
  repo: string;
  folder: string | null;
  /** The commit that deleted it ("removed"). */
  commit: ChangelogEntry | null;
}

export interface ScanResult {
  inventory?: Inventory;
  items: Item[];
  warnings: string[];
  scannedAt: number;
  /** When the verdicts the scan kept were checked, also in an earlier run; null before the first check. */
  checkedAt: number | null;
}

export interface CheckResult {
  items: Item[];
  warnings: string[];
  checkedAt: number;
}

export type Action = "update" | "enable" | "disable" | "uninstall" | "reinstall" | "install";

export interface PreviewRow {
  id: string;
  name: string;
  action: Action;
  scope: string;
  path: string | null;
  clients: Agent[];
  version: string | null;
  next: string | null;
  archive?: string | null;
  effect: "scan" | "cli" | "unlink" | "toggle" | "undo" | "add" | "trash" | "archive";
  deleteData: boolean;
}
export interface Preview { id: number; rows: PreviewRow[] }
export interface SkillCandidate { id: string; name: string; source: string; content: string; revision: string }
export interface Operation { id: string; name: string; action: Action; scope: string; state: Exclude<JobState, "log">; at: number; path: string | null; archive?: string | null }
export interface ActionRequest {
  itemId: string;
  action: Action;
  acceptCommand?: string;
  expectedEnabled?: boolean;
  /** Uninstall only: also delete the plugin's saved data. */
  deleteData?: boolean;
}

export type JobState = "queued" | "running" | "log" | "success" | "failed" | "needsConfirmation" | "cancelled";

export interface JobEvent {
  jobId: number;
  itemId: string;
  itemName: string;
  action: Action;
  state: JobState;
  line: string | null;
  message: string | null;
  confirm: { command: string; sha256: string } | null;
}

export interface Job {
  jobId: number;
  itemId: string;
  itemName: string;
  action: Action;
  state: Exclude<JobState, "log">;
  logs: string[];
  message: string | null;
  confirm: { command: string; sha256: string } | null;
  startedAt: number;
}

export interface Settings {
  excludedAgents?: Agent[];
  setupSeen?: boolean;
  codexWrites?: boolean;
  standaloneInstalls?: boolean;
  codexInstalls?: boolean;
  cursorInstalls?: boolean;
  presetWrites?: boolean;
  pauseUsage: boolean;
  projects: string[];
  /** Off: check only when asked. */
  autoCheck: boolean;
  checkInterval: "daily" | "weekly";
  /** Closing the window hides it to the tray instead of quitting. */
  closeToTray: boolean;
  notifications: boolean;
}

export interface Environment {
  claudeDir: string;
  claude: string | null;
  npx: string | null;
  git: string | null;
  gh: string | null;
  os: string;
  version: string;
  /** There's a tray icon to hide to. */
  tray: boolean;
  autostart: boolean;
}

// Mirrors src-tauri/src/logs.rs.

export type LogLevel = "info" | "warn" | "error";

/** "app": starting; "appUpdate": Kitkeeper updating itself; "scan", "check"; "usage": reading session
 * transcripts; the rest are jobs, by action. */
export type LogArea = "app" | "appUpdate" | "scan" | "check" | "usage" | "mcp" | Action;

export interface LogEntry {
  /** UTC, ISO 8601. */
  time: string;
  level: LogLevel;
  area: LogArea;
  message: string;
}

// Mirrors src-tauri/src/updates/changelog.rs.

export interface ChangelogEntry {
  sha: string;
  date: string | null;
  message: string;
  url: string | null;
}

export interface ChangelogSection {
  version: string | null;
  title: string;
  /** Markdown. */
  body: string;
}

export interface Changelog {
  label: string;
  entries: ChangelogEntry[];
  total: number;
  sections: ChangelogSection[];
  sectionsLabel: string | null;
  moreUrl: string | null;
  note: string | null;
  /** A request failed; don't cache, so reopening the item tries again. */
  retryable: boolean;
  /** What the update adds or changes that runs without asking; null when it couldn't be checked. */
  risks: Risk[] | null;
  /** The commit the installed version matches, when known. */
  installed: ChangelogEntry | null;
}

export interface Risk {
  kind: "hooks" | "mcp" | "scripts" | "allowedTools";
  /** Relative to the plugin or skill folder. */
  files: string[];
  /** English; the UI shows its own text for `kind`. */
  why: string;
  /** Allowed tools: what the update adds and removes. */
  added?: string[];
  removed?: string[];
}

// Mirrors src-tauri/src/catalog.rs.

/** A plugin listed in a marketplace you've added. */
export interface CatalogEntry {
  /** `name@marketplace`, also the install job's item id. */
  id: string;
  name: string;
  marketplace: string;
  description: string | null;
  version: string | null;
  category: string | null;
  author: string | null;
  /** Names Anthropic as its author, in a marketplace from Anthropic's GitHub. */
  byAnthropic: boolean;
  /** Its keywords and tags, for search. */
  keywords: string[];
  /** Its homepage or repository (https). */
  page: string | null;
  /** local | github | url | git-subdir | npm | command */
  source: string;
  /** Where its files come from when they aren't in the marketplace copy. */
  from: string | null;
  /** From its files in the marketplace copy; null when they come from elsewhere. */
  contents: CatalogContents | null;
}

export interface CatalogContents {
  children: Child[];
  cost: Cost | null;
  risks: Risk[];
}

// Mirrors src-tauri/src/mcp.rs.

export type ConnectorAgent = "claude" | "codex";
/** `checking` is an untested server. `available` means the account has access to a Codex app. */
export type McpState = "available" | "connected" | "needsAuth" | "failed" | "notConfigured" | "pending" | "disabled" | "rejected" | "unknown" | "checking";

export interface McpInventory {
  servers: McpServer[];
  warnings: { agent: Agent; file: string }[];
  projects: { folder: string; root: string; trusted: boolean | null }[];
}

export interface McpServer {
  readOnly?: boolean;
  projectState?: "untrusted" | "trustUnknown" | "overridden";
  agent?: Agent;
  source?: string;
  project?: string | null;
  disabled?: boolean;
  /** The plugin that ships it. */
  plugin: string | null;
  /** Stable identity for a Codex app, even when display names collide. */
  appId?: string;
  /** A claude.ai connector. */
  claudeAi: boolean;
  name: string;
  /** The URL's host or the command's program name; never the full URL or arguments. */
  target: string | null;
  transport: string | null;
  state: McpState;
  reason: string | null;
  /** Where a server you added is configured; null for plugins' servers and connectors. */
  scope: McpScope | null;
  /** The folder a local or project server belongs to; `~` is the home folder. */
  folder: string | null;
}

export type McpScope = "user" | "local" | "project";

export interface McpReport {
  servers: McpServer[];
  checkedAt: number;
}

/** One server checked again with `claude mcp get`. */
export type McpCheck = Pick<McpServer, "state" | "reason">;

// Mirrors src-tauri/src/usage.rs.

export interface Usage {
  /** Uses in the last 30 days. */
  uses: number;
  lastUsed: string | null;
  /** 30 days, oldest first, ending today (UTC). */
  daily: number[];
}

export interface UsageReport {
  coverage: "unavailable" | "partial" | "usable";
  skipped: number;
  firstDay: number | null;
  lastDay: number | null;
  byItem: Record<string, Usage>;
  /** Each MCP server by the name its tools carry: `plugin_<plugin>_<server>`, or its own name. */
  byMcp: Record<string, Usage>;
  files: number;
  indexedAt: number;
}

export interface UsageProgress {
  read: number;
  total: number;
}

export interface Readme {
  file: string;
  /** The folder it's in: relative images and videos resolve against it. */
  dir: string;
  /** Markdown, without front matter. */
  text: string;
  truncated: boolean;
}

/** What the tray menu and window title show; sent to the backend whenever it changes. */
export interface TraySummary {
  scope: string;
  readOnly: boolean;
  manual: number;
  incomplete: number;
  /** [item id, name] of each pending update. */
  updates: [string, string][];
  checking: boolean;
  tokens: number | null;
  unused: number | null;
  appUpdate: string | null;
  /** The `tray.` texts in the UI's language, for the menu, title and notifications. */
  text: Record<string, string>;
}

export interface LastRun {
  action: Action;
  state: Exclude<JobState, "log" | "queued" | "running">;
  message: string | null;
  lines: string[];
  finishedAt: number;
}

/** Kitkeeper running from its git clone, compared with origin's default branch (mirrors selfupdate.rs). */
export interface CloneStatus {
  dir: string;
  branch: string;
  defaultBranch: string;
  behind: number;
  /** Newest first, "<short sha> <subject>". */
  commits: string[];
  /** Why updating is refused: another branch, local commits or uncommitted changes. */
  blocked: string | null;
}

/** A newer Kitkeeper release found by the updater. */
export interface AppUpdate {
  version: string;
  currentVersion: string;
  date: string | null;
  /** Release notes (the CHANGELOG section for that version, as Markdown). */
  notes: string | null;
}

export interface DownloadProgress {
  downloaded: number;
  total: number | null;
}
