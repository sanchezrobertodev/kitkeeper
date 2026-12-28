import { AgentDashboard, ScopeBar } from "./components/Agents";
import { CircleAlert, Info, RotateCcw, TriangleAlert, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import { useAppUpdate } from "./appUpdate";
import { AppUpdateBanner, ReleaseNotesDialog } from "./components/AppUpdate";
import { BottomPanel } from "./components/BottomPanel";
import { CleanUp } from "./components/CleanUp";
import { DetailPanel } from "./components/DetailPanel";
import { ConfirmDialogs } from "./components/Dialogs";
import { Discover } from "./components/Discover";
import { FilterBar } from "./components/FilterBar";
import { FilterSidebar } from "./components/FilterSidebar";
import { ItemList } from "./components/ItemList";
import { McpServers } from "./components/McpServers";
import { AgentOverview } from "./components/AgentOverview";
import { Overview } from "./components/Overview";
import { Rail } from "./components/Rail";
import { Settings } from "./components/Settings";
import { Toolbar } from "./components/Toolbar";
import { IconButton } from "./components/ui";
import { useT } from "./i18n";
import { cx } from "./lib/cx";
import { matches, sortItems } from "./lib/filter";
import { loadsTwice } from "./lib/insights";
import { applyTheme, onSystemThemeChange } from "./lib/prefs";
import { useStore } from "./store";

function Banner({
  tone,
  children,
  onDismiss,
  icon: custom,
}: {
  tone: "warn" | "danger" | "info";
  children: React.ReactNode;
  onDismiss?: () => void;
  icon?: typeof CircleAlert;
}) {
  const Icon = custom ?? (tone === "danger" ? CircleAlert : tone === "warn" ? TriangleAlert : RotateCcw);
  const cls = { warn: "border-warn/35 bg-warn/10", danger: "border-danger/40 bg-danger/10", info: "border-info/35 bg-info/10" }[tone];
  const icon = { warn: "text-warn", danger: "text-danger", info: "text-info" }[tone];
  const t = useT();
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={`mx-5 mb-3 flex items-start gap-2 rounded-lg border px-3 py-2 text-[13px] ${cls}`}>
      <Icon aria-hidden className={`mt-0.5 size-4 shrink-0 ${icon}`} />
      <div className="min-w-0 flex-1">{children}</div>
      {onDismiss && (
        <IconButton label={t("common.dismiss")} className="-my-1 size-7" onClick={onDismiss}>
          <X className="size-3.5" />
        </IconButton>
      )}
    </div>
  );
}

let started = false;

export default function App() {
  const items = useStore((s) => s.items);
  const filters = useStore((s) => s.filters);
  const sort = useStore((s) => s.sort);
  const query = useStore((s) => s.query);
  const activeId = useStore((s) => s.activeId);
  const detailOpen = useStore((s) => s.detailOpen);
  const warnings = useStore((s) => s.warnings);
  const error = useStore((s) => s.error);
  const showSetup = useStore((s) => !!s.scannedAt && !s.settings.setupSeen && s.screen === "library");
  const setup = async (open: boolean) => {
    const s = useStore.getState();
    try {
      await s.saveSettings({ ...s.settings, setupSeen: true });
      if (open) { s.setSettingsSection("agents"); s.setScreen("settings"); }
    } catch (e) { useStore.setState({ error: String(e) }); }
  };
  const restartNeeded = useStore((s) => s.restartNeeded);
  const checkBlocked = useStore((s) => s.checkBlocked);
  const theme = useStore((s) => s.theme);
  const palette = useStore((s) => s.palette);
  const accent = useStore((s) => s.accent);
  const t = useT();
  const screen = useStore((s) => s.screen);
  const usage = useStore((s) => s.scope.agent === "claude" ? s.usage : null);
  const favorites = useStore((s) => s.favorites);
  const agent = useStore((s) => s.scope.agent);
  const readOnly = agent !== "claude";
  const top = useStore((s) => s.filterPlacement) === "top";
  const shortList = useStore((s) => s.shortList);
  const workspace = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  const [panelLimit, setPanelLimit] = useState<number>();
  useLayoutEffect(() => {
    if (!workspace.current) return;
    const observer = new ResizeObserver(([entry]) => {
      setWide(entry.contentRect.width >= 960);
      // Keep room for the bulk toolbar, sticky header, a full row and the footer
      // even when banners above the Library change its starting position.
      const space = window.innerHeight - entry.target.getBoundingClientRect().top;
      setPanelLimit(Math.max(80, Math.floor(space) - 32 - 190));
    });
    observer.observe(workspace.current);
    return () => observer.disconnect();
  }, [screen]);

  useEffect(() => {
    const s = useStore.getState();
    // Once, even when StrictMode runs effects twice.
    if (!started) {
      started = true;
      void s.init();
      void useAppUpdate.getState().check({ quiet: true });
    }
    const unlisten = api.onJob(s.onJob);
    return () => {
      void unlisten.then((f) => f());
    };
  }, []);

  useEffect(
    () => (theme === "system" ? onSystemThemeChange(() => applyTheme("system", palette, accent)) : undefined),
    [theme, palette, accent],
  );

  const twice = useMemo(() => loadsTwice(readOnly ? [] : items), [items, readOnly]);
  const project = useStore((s) => s.scope.project);
  const rows = useMemo(
    () => sortItems(items.filter((i) => matches(i, filters, query, { usage, favorites, twice })), sort.key, sort.desc, usage, project),
    [items, filters, query, sort, usage, favorites, twice, project],
  );
  const active = detailOpen ? rows.find((i) => i.id === activeId) : undefined;
  useLayoutEffect(() => {
    const visible = new Set(rows.map((i) => i.id));
    const { selected, activeId } = useStore.getState();
    const kept = new Set([...selected].filter((id) => visible.has(id)));
    if (kept.size !== selected.size) useStore.setState({ selected: kept });
    if (activeId && !visible.has(activeId)) useStore.setState({ activeId: null, detailOpen: false });
  }, [rows]);

  return (
    <div className="flex h-full">
      <Rail />
      <main className="relative flex min-w-0 flex-1 flex-col">
        <Toolbar />
        {screen !== "settings" && <ScopeBar />}
        {showSetup && <Banner tone="info" icon={Info} onDismiss={() => void setup(false)}>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <p className="min-w-56 flex-1">{t("beta.start")}</p>
            <button className="font-semibold text-accent hover:underline" onClick={() => void setup(true)}>{t("beta.choose")}</button>
          </div>
        </Banner>}
        <AppUpdateBanner />
        {error && (
          <Banner tone="danger" onDismiss={() => useStore.setState({ error: null })}>
            {error}
          </Banner>
        )}
        {checkBlocked && (
          <Banner tone="info" icon={Info} onDismiss={() => useStore.setState({ checkBlocked: false })}>
            {t("app.checkBlocked")}
          </Banner>
        )}
        {restartNeeded && (
          <Banner tone="info" onDismiss={() => useStore.getState().dismissRestart()}>
            {t("app.restartNeeded")}
          </Banner>
        )}
        {warnings.length > 0 && (
          <Banner tone="warn" onDismiss={() => useStore.getState().dismissWarnings()}>
            {warnings.map((w) => (
              <div key={w}>{w}</div>
            ))}
          </Banner>
        )}
        {screen === "library" ? (
          <div className={cx("flex min-h-0 flex-1 gap-3 pb-4", top ? "flex-col px-5" : "pr-5")}>
            {top ? <FilterBar /> : <FilterSidebar />}
            <div ref={workspace} className="relative flex min-h-0 min-w-0 flex-1 gap-3">
              <ItemList covered={!!active && !wide} rows={rows} twice={twice} short={shortList && !!active && wide} />
              {active && <DetailPanel key={active.id} item={active} overlay={!wide} />}
            </div>
          </div>
        ) : screen === "overview" && (agent === "desktop" || agent === "codex") ? (
          <AgentOverview />
        ) : readOnly && (screen === "overview" || screen === "cleanup") ? (
          <AgentDashboard />
        ) : screen === "overview" ? (
          <Overview />
        ) : screen === "discover" ? (
          <Discover />
        ) : screen === "cleanup" ? (
          <CleanUp />
        ) : screen === "mcp" ? (
          <McpServers />
        ) : (
          <Settings />
        )}
        <BottomPanel libraryLimit={screen === "library" ? panelLimit : undefined} />
      </main>
      <ConfirmDialogs />
      <ReleaseNotesDialog />
    </div>
  );
}
