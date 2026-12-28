import { Download, LoaderCircle, RefreshCw, Search, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { type TKey, useT } from "../i18n";
import { modKey, relativeTime } from "../lib/format";
import { type Screen, showManualUpdates, updateSummary, useStore } from "../store";
import { Button, IconButton, Kbd } from "./ui";
import { useMarketplace } from "./Discover";

const titles: Record<Screen, TKey> = {
  overview: "rail.overview",
  library: "rail.library",
  discover: "rail.discover",
  cleanup: "rail.cleanup",
  mcp: "rail.mcp",
  settings: "rail.settings",
};

export function Toolbar() {
  const t = useT();
  const screen = useStore((s) => s.screen);
  // Discover and Integrations have their own search fields.
  const previewing = useStore((s) => s.previewing);
  const agent = useStore((s) => s.scope.agent);
  const readOnly = useStore((s) => s.scope.agent !== "claude");
  const discover = screen === "discover";
  const marketplace = useMarketplace();
  const mcp = screen === "mcp";
  const query = useStore((s) => (discover ? s.discoverQuery : mcp ? s.mcpQuery : s.query));
  const setQuery = useStore((s) => (discover ? s.setDiscoverQuery : mcp ? s.setMcpQuery : s.setQuery));
  const busy = useStore((s) => s.busy);
  const checkedAt = useStore((s) => s.checkedAt);
  const items = useStore((s) => s.items);
  const checkUpdates = useStore((s) => s.checkUpdates);
  const refresh = useStore((s) => s.refresh);
  const confirm = useStore((s) => s.confirm);
  const search = useRef<HTMLInputElement>(null);

  const libraryShortcut = screen === "settings" || (readOnly && screen !== "library" && !mcp && !discover);
  const { automatic: toUpdate, manual, incomplete } = updateSummary(items);
  const browse = useStore((s) => s.browse);
  const deferred = items.filter((i) => i.deferred && i.status === "updateAvailable" && !i.readOnly).length;
  const showCoverage = (screen === "overview" || screen === "library") && checkedAt && (manual.length || incomplete.length || deferred);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"]')) {
        if (e.key === "F5" || ((e.ctrlKey || e.metaKey) && ["k", "r"].includes(e.key.toLowerCase()))) e.preventDefault();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (libraryShortcut) useStore.getState().setScreen("library");
        requestAnimationFrame(() => {
          search.current?.focus();
          search.current?.select();
        });
      }
      if (e.key === "F5" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "r")) {
        e.preventDefault();
        void refresh();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [refresh, libraryShortcut]);

  const status =
    previewing ? t("detail.loading") : busy === "scanning"
      ? t("toolbar.scanning")
      : busy === "checking"
        ? t("toolbar.checking")
        : readOnly ? discover ? "" : t(agent === "codex" && screen === "library" ? "plan.codex" : "tray.readOnly") : checkedAt
          ? t("toolbar.checked", { time: relativeTime(checkedAt) })
          : t("toolbar.notChecked");

  return (
    <>
      <header className="flex h-16 shrink-0 items-center gap-3 px-5">
        <h1 className="shrink-0 text-lg font-semibold tracking-tight">{t(titles[screen])}</h1>
        <span className="shrink-0 text-xs whitespace-nowrap text-muted max-lg:sr-only" aria-live="polite">
          {status}
        </span>

        {libraryShortcut ? (
          <Button className="ml-auto" onClick={() => {
            useStore.getState().setScreen("library");
            requestAnimationFrame(() => search.current?.focus());
          }}>
            <Search aria-hidden className="size-4" />{t("toolbar.searchLibrary")} <Kbd>{modKey()} K</Kbd>
          </Button>
        ) : <div className="relative ml-auto w-full max-w-sm min-w-0">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
          <input
            ref={search}
            id="toolbar-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setQuery("");
            }}
            placeholder={t(discover ? marketplace ? "toolbar.searchDiscover" : "discover.searchSkills" : mcp ? "toolbar.searchMcp" : screen === "library" ? "toolbar.searchPlaceholder" : "toolbar.searchLibrary")}
            aria-label={t("toolbar.search")}
            className="h-9 w-full rounded-lg border border-border bg-surface pr-16 pl-9 text-sm shadow-card placeholder:text-muted focus-visible:outline-2 [&::-webkit-search-cancel-button]:appearance-none"
          />
          <div className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-1">
            {query ? (
              <IconButton label={t("toolbar.clearSearch")} className="size-7" onClick={() => setQuery("")}>
                <X className="size-3.5" />
              </IconButton>
            ) : (
              <Kbd>{modKey()} K</Kbd>
            )}
          </div>
        </div>}

        <Button onClick={() => void checkUpdates()} disabled={busy !== "idle"} title={t(readOnly ? "agents.rescan" : "toolbar.checkTitle")}>
          {busy === "checking" ? (
            <LoaderCircle aria-hidden className="size-4 animate-spin" />
          ) : (
            <RefreshCw aria-hidden className="size-4" />
          )}
          {t(readOnly ? "agents.rescan" : "toolbar.check")}
        </Button>
        {!readOnly && <Button variant="update" disabled={!toUpdate.length} onClick={() => confirm({ type: "update", items: toUpdate })}>
          <Download aria-hidden className="size-4" />
          {toUpdate.length
            ? t("toolbar.review", { count: toUpdate.length })
            : busy === "idle" && checkedAt && !manual.length && !incomplete.length && !deferred
              ? t("toolbar.noUpdates")
              : t("toolbar.reviewUpdates")}
        </Button>}
      </header>
      {!!showCoverage && (
        <div className="mx-5 mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-border bg-surface px-3 py-2 text-xs">
          {!!deferred && <button className="text-accent hover:underline" onClick={() => useStore.getState().defer()}>{t("plan.reset")} · {deferred}</button>}
          {!!manual.length && (
            <button className="font-medium text-accent hover:underline" onClick={showManualUpdates}>
              {t("tray.manual", { count: manual.length })}
            </button>
          )}
          {!!incomplete.length && (
            <>
              <button className="font-medium text-warn hover:underline" onClick={() => browse({ statuses: ["error", "unknown", "unchecked"] })}>
                {t("tray.incomplete", { count: incomplete.length })}
              </button>
              <button className="ml-auto font-medium text-accent hover:underline disabled:text-muted" disabled={busy !== "idle"} onClick={() => void checkUpdates()}>
                {t("review.tryAgain")}
              </button>
            </>
          )}
        </div>
      )}
    </>
  );
}
