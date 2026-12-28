import { ChevronDown, ChevronUp, CircleAlert, FolderOpen, TriangleAlert } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { type TKey, useT } from "../i18n";
import { cx } from "../lib/cx";
import { modKey } from "../lib/format";
import { panelHeights, type PanelTab } from "../lib/prefs";
import { useStore } from "../store";
import type { LogEntry } from "../types";
import { ActivityControls, ActivityList, ActivitySummary } from "./Activity";
import { CopyLogButton, LogList } from "./Logs";
import { Button, card, IconButton } from "./ui";

/** As many as the backend sends at start (logs.rs `SHOWN`); the files keep the rest. */
const MAX_LOGS = 2000;

/** The tab strip's height (h-9): what's left of the panel when it's closed. */
const STRIP = 36;
/** The tallest the panel may be: the window less the toolbar and a few rows of the list. */
const maxHeight = () => Math.max(panelHeights.min, window.innerHeight - 220);
const logKey = (e: LogEntry) => `${e.time} ${e.level} ${e.area} ${e.message}`;

const tabs: { id: PanelTab; label: TKey }[] = [
  { id: "activity", label: "queue.activity" },
  { id: "log", label: "panel.log" },
];

/** The panel's top edge: drag it to resize, or down to close and up to open, as in VS Code. */
function Edge({ maxH }: { maxH: number }) {
  const t = useT();
  const { open, height } = useStore((s) => s.panel);
  const setPanel = useStore((s) => s.setPanel);
  const shown = open ? Math.min(height, maxH) : 0;
  // Below half the minimum it snaps shut; otherwise it stays between the minimum and the maximum.
  const resize = (h: number, save = true) =>
    setPanel(h < panelHeights.min / 2 ? { open: false } : { open: true, height: Math.max(panelHeights.min, Math.min(maxH, h)) }, save);
  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label={t("panel.resize")}
      aria-valuemin={0}
      aria-valuemax={maxH}
      aria-valuenow={shown}
      tabIndex={0}
      onPointerDown={(e) => {
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        const y0 = e.clientY;
        const h0 = open ? shown : STRIP;
        const at = (ev: PointerEvent) => h0 + y0 - ev.clientY;
        const move = (ev: PointerEvent) => resize(at(ev), false);
        const up = (ev: PointerEvent) => {
          el.removeEventListener("pointermove", move);
          // Closed by dragging, it reopens at the height it had before.
          if (at(ev) < panelHeights.min / 2) setPanel({ open: false, height });
          else resize(at(ev));
        };
        el.addEventListener("pointermove", move);
        el.addEventListener("pointerup", up, { once: true });
      }}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 64 : 16;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          setPanel({ open: !open });
          return;
        }
        const next = {
          ArrowUp: open ? shown + step : height,
          ArrowDown: shown - step < panelHeights.min ? 0 : shown - step,
          Home: 0,
          End: maxH,
        }[e.key];
        if (next === undefined) return;
        e.preventDefault();
        if (next === 0) setPanel({ open: false });
        else resize(next);
      }}
      className="absolute inset-x-0 top-0 z-10 h-1.5 cursor-row-resize touch-none transition-colors duration-150 hover:bg-accent/40 focus-visible:bg-accent/60 focus-visible:outline-none"
    />
  );
}

/** VS Code's bottom panel for Kitkeeper: the job queue and the log, behind one tab strip that stays on screen. */
export function BottomPanel({ libraryLimit }: { libraryLimit?: number }) {
  const t = useT();
  const id = useId();
  const { open, tab, height, logSeen } = useStore((s) => s.panel);
  const setPanel = useStore((s) => s.setPanel);
  const docked = useStore((s) => s.screen === "library" || s.screen === "settings");
  const [windowLimit, setMaxH] = useState(maxHeight);
  const maxH = Math.min(windowLimit, libraryLimit ?? windowLimit);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [problems, setProblems] = useState(false);
  const key = `${modKey()}+J`;
  const region = useRef<HTMLElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(open);

  useLayoutEffect(() => {
    if (open === wasOpen.current) return;
    wasOpen.current = open;
    const active = document.activeElement;
    if (open) {
      opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
    } else {
      // Escape can remove the focused log control. Never pull focus away from another view.
      if (active === document.body || region.current?.contains(active)) {
        const previous = opener.current;
        const fallback = document.getElementById(`${id}-${tab}`);
        (previous?.isConnected && previous.getClientRects().length && !previous.matches(":disabled,[tabindex='-1']")
          ? previous : fallback)?.focus();
      }
      opener.current = null;
    }
  }, [open, id, tab]);

  useEffect(() => {
    const onResize = () => setMaxH(maxHeight());
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        if (document.querySelector('[role="dialog"]')) return;
        const s = useStore.getState();
        s.setPanel({ open: !s.panel.open });
      }
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  useEffect(() => {
    // Listen before reading the history, so entries written meanwhile aren't lost; drop the ones it also has.
    let early: LogEntry[] | null = [];
    let mounted = true;
    const off = api.onLog((e) => (early ? early.push(e) : setLogs((l) => [e, ...l].slice(0, MAX_LOGS))));
    void off
      .then(() => api.logs())
      .catch(() => [] as LogEntry[])
      .then((past) => {
        if (!mounted) return;
        const seen = new Set(past.map(logKey));
        setLogs([...(early ?? []).filter((e) => !seen.has(logKey(e))).reverse(), ...past]);
        early = null;
      });
    return () => {
      mounted = false;
      void off.then((f) => f());
    };
  }, []);

  const reading = open && tab === "log";
  const newest = logs[0]?.time ?? "";
  useEffect(() => {
    if (reading && newest > logSeen) setPanel({ logSeen: newest });
  }, [reading, newest, logSeen, setPanel]);

  const newErrors = reading ? 0 : logs.filter((e) => e.level === "error" && e.time > logSeen).length;
  const shown = useMemo(() => (problems ? logs.filter((e) => e.level !== "info") : logs), [problems, logs]);

  return (
    <>
      {/* Reserve the panel's actual height in Library and Settings. */}
      <div aria-hidden className="mb-4 shrink-0" style={{ height: docked && open ? Math.min(height, maxH) : STRIP + 2 }} />
      <section
        ref={region}
        aria-label={t("panel.label")}
        className={cx(card, "absolute inset-x-5 bottom-4 z-30 flex flex-col overflow-hidden", open && "border-border-strong shadow-2xl")}
        style={open ? { height: Math.min(height, maxH) } : undefined}
        onKeyDown={(e) => {
          if (e.key === "Escape" && open) {
            e.stopPropagation();
            setPanel({ open: false });
          }
        }}
      >
        <Edge maxH={maxH} />
        <div className="flex h-9 shrink-0 items-center gap-4 pr-1.5 pl-2">
          <div role="tablist" aria-label={t("panel.tabs")} className="flex h-full shrink-0 items-stretch">
            {tabs.map((tb, index) => {
              const selected = tab === tb.id;
              return (
                <button
                  key={tb.id}
                  type="button"
                  role="tab"
                  id={`${id}-${tb.id}`}
                  tabIndex={selected ? 0 : -1}
                  aria-selected={selected}
                  aria-controls={`${id}-panel`}
                  onKeyDown={(e) => {
                    if (e.altKey || e.ctrlKey || e.metaKey) return;
                    const next = {
                      ArrowLeft: (index + tabs.length - 1) % tabs.length,
                      ArrowRight: (index + 1) % tabs.length,
                      Home: 0,
                      End: tabs.length - 1,
                    }[e.key];
                    if (next === undefined) return;
                    e.preventDefault();
                    const target = tabs[next].id;
                    document.getElementById(`${id}-${target}`)?.focus();
                    setPanel({ tab: target, open: true });
                  }}
                  onClick={() => setPanel({ tab: tb.id, open: true })}
                  className={cx(
                    "relative inline-flex items-center gap-1.5 px-2.5 text-[13px] transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                    selected && open ? "font-medium text-fg" : "text-muted hover:text-fg",
                  )}
                >
                  {t(tb.label)}
                  {tb.id === "log" && newErrors > 0 && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-danger/12 px-1.5 text-[11px] font-medium text-danger tabular-nums">
                      <CircleAlert aria-hidden className="size-3" />
                      <span aria-hidden>{newErrors}</span>
                      <span className="sr-only">{t("panel.newErrors", { count: newErrors })}</span>
                    </span>
                  )}
                  {selected && open && <span aria-hidden className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-accent" />}
                </button>
              );
            })}
          </div>
          <ActivitySummary />
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {open &&
              (tab === "activity" ? (
                <ActivityControls />
              ) : (
                <>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-pressed={problems}
                    className={cx("h-7", problems && "bg-nav-active text-nav-active-fg")}
                    onClick={() => setProblems(!problems)}
                  >
                    <TriangleAlert aria-hidden className="size-3.5" />
                    {t("logs.problemsOnly")}
                  </Button>
                  <CopyLogButton entries={logs} />
                  <Button size="sm" variant="ghost" className="h-7" onClick={() => void api.openLogDir()}>
                    <FolderOpen aria-hidden className="size-3.5" />
                    {t("logs.openFolder")}
                  </Button>
                </>
              ))}
            <IconButton
              label={t(open ? "panel.hide" : "panel.show", { key })}
              aria-expanded={open}
              aria-controls={`${id}-panel`}
              className="size-7"
              onClick={() => setPanel({ open: !open })}
            >
              {open ? <ChevronDown className="size-4" /> : <ChevronUp className="size-4" />}
            </IconButton>
          </div>
        </div>
        <div
          role="tabpanel"
          id={`${id}-panel`}
          aria-labelledby={`${id}-${tab}`}
          hidden={!open}
          tabIndex={0}
          className="min-h-0 flex-1 overflow-auto border-t border-border"
        >
          {open && (tab === "activity" ? (
            <ActivityList />
          ) : (
            <LogList entries={shown} empty={t(problems && logs.length ? "logs.noProblems" : "logs.empty")} />
          ))}
        </div>
      </section>
    </>
  );
}
