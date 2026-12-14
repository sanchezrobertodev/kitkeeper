import { Bindings, DiskStatus } from "./Agents";
import { Bot, Copy, Download, ExternalLink, FolderOpen, Hammer, Info, Plug, Power, PowerOff, RotateCcw, ScrollText, SquareTerminal, Star, Trash2, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { api, errorText } from "../api";
import { type TKey, useT } from "../i18n";
import { showsChangelog } from "../lib/changelog";
import { cx } from "../lib/cx";
import { canReinstall, canToggle, canUninstall, canUpdate, fullDate, kindLabel, knownVersion, originLabel, sourceHelp, sourceLabel } from "../lib/format";
import { alsoIn } from "../lib/insights";
import { detailWidths } from "../lib/prefs";
import { isActive, useStore } from "../store";
import type { Child, Item } from "../types";
import { ChangelogPanel } from "./Changelog";
import { CostSection, IssueList, LastRunSection, ReadmeSection, UpstreamNote, UsageSection } from "./DetailSections";
import { AnthropicMark, Button, card, IconButton, KindIcon, StatusBadge } from "./ui";

const childMeta: Record<Child["kind"], { label: TKey; icon: typeof Bot }> = {
  skill: { label: "detail.children.skill", icon: ScrollText },
  command: { label: "detail.children.command", icon: SquareTerminal },
  agent: { label: "detail.children.agent", icon: Bot },
  mcp: { label: "detail.children.mcp", icon: Plug },
  hook: { label: "detail.children.hook", icon: Hammer },
};

function Fact({ label, children, mono }: { label: string; children: React.ReactNode; mono?: boolean }) {
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd className={cx("min-w-0 break-words", mono && "font-mono text-xs leading-5")}>{children}</dd>
    </>
  );
}

/** About four lines, with Show more when the text runs longer. Keyed by item, so it starts collapsed for each one. */
function Description({ text }: { text: string }) {
  const t = useT();
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && !open) setLong(el.scrollHeight > el.clientHeight + 1);
  }, [text, open]);
  return (
    <div className="mb-5">
      <p ref={ref} className={cx("text-[13px] leading-relaxed", !open && "line-clamp-4")}>
        {text}
      </p>
      {long && (
        <Button size="sm" variant="ghost" className="mt-1 -ml-2.5 text-muted" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? t("detail.showLess") : t("detail.showMore")}
        </Button>
      )}
    </div>
  );
}

/** The panel's left edge: drag it, or focus it and use the arrow keys, to make the panel wider or narrower. */
function ResizeHandle() {
  const t = useT();
  const width = useStore((s) => s.detailWidth);
  const setDetailWidth = useStore((s) => s.setDetailWidth);
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t("detail.resize")}
      aria-valuemin={detailWidths.min}
      aria-valuemax={detailWidths.max}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={(e) => {
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        const x0 = e.clientX;
        // The panel grows leftwards; it saves once, on release.
        const at = (ev: PointerEvent) => width + x0 - ev.clientX;
        const move = (ev: PointerEvent) => useStore.setState({ detailWidth: Math.max(detailWidths.min, Math.min(detailWidths.max, at(ev))) });
        const up = (ev: PointerEvent) => {
          el.removeEventListener("pointermove", move);
          setDetailWidth(at(ev));
        };
        el.addEventListener("pointermove", move);
        el.addEventListener("pointerup", up, { once: true });
      }}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 64 : 16;
        const next = { ArrowLeft: width + step, ArrowRight: width - step, Home: detailWidths.min, End: detailWidths.max }[e.key];
        if (next === undefined) return;
        e.preventDefault();
        setDetailWidth(next);
      }}
      className="absolute inset-y-0 left-0 z-10 w-1.5 cursor-col-resize touch-none transition-colors duration-150 hover:bg-accent/40 focus-visible:bg-accent/60 focus-visible:outline-none"
    />
  );
}

function CompareCopy({ skill, plugin, running }: { skill: Item; plugin: Item; running: boolean }) {
  const t = useT();
  const reveal = useStore((s) => s.reveal);
  const confirm = useStore((s) => s.confirm);
  const [result, setResult] = useState<"idle" | "loading" | "identical" | "variant" | "unknown">("idle");
  const compare = async () => {
    setResult("loading");
    const same = await api.compareSkill(skill.id, plugin.id).catch(() => null);
    setResult(same == null ? "unknown" : same ? "identical" : "variant");
  };
  return (
    <div className="space-y-2">
      <p>{t("detail.twice", { count: 1, plugins: plugin.name })}</p>
      {result !== "idle" && <p role="status" className="font-medium">{t(`detail.${result}`)}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => reveal(plugin.id)}>{t("detail.showPlugin")}</Button>
        <Button size="sm" disabled={running || result === "loading"} onClick={() => void compare()}>{t("detail.compare")}</Button>
        {result === "identical" && canUninstall(skill) && (
          <Button size="sm" variant="danger" disabled={running} onClick={() => confirm({ type: "uninstall", items: [skill] })}>
            <Trash2 aria-hidden className="size-3.5" />
            {t("detail.uninstallCopy")}
          </Button>
        )}
      </div>
    </div>
  );
}

export function DetailPanel({ item, overlay }: { item: Item; overlay: boolean }) {
  const t = useT();
  const busy = useStore((s) => s.busy);
  const run = useStore((s) => s.run);
  const confirm = useStore((s) => s.confirm);
  const closeDetail = useStore((s) => s.closeDetail);
  const width = useStore((s) => s.detailWidth);
  const starred = useStore((s) => s.favorites.includes(item.id));
  const setFavorite = useStore((s) => s.setFavorite);
  const items = useStore((s) => s.items);
  const scannedAt = useStore((s) => s.scannedAt);
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!overlay) return;
    panel.current?.focus({ preventScroll: true });
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector('[role="dialog"]')) closeDetail();
    };
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("keydown", escape);
      const restore = panel.current?.contains(document.activeElement);
      if (restore) requestAnimationFrame(() => document.getElementById("library-grid")?.focus({ preventScroll: true }));
    };
  }, [overlay, closeDetail]);
  const alsoBy = item.readOnly ? [] : alsoIn(item, items);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Counts, so a line of job output doesn't re-render the panel.
  const running = useStore((s) => Object.values(s.jobs).some((j) => j.itemId === item.id && isActive(j)));
  const finished = useStore((s) => Object.values(s.jobs).filter((j) => j.itemId === item.id && !isActive(j)).length);

  const attempt = (fn: () => Promise<void>) => {
    setError(null);
    fn().catch((e) => setError(errorText(e)));
  };

  const copyPath = async () => {
    if (!item.path) return;
    try {
      await navigator.clipboard.writeText(item.path);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setError(t("detail.copyFailed"));
    }
  };

  return (
    <aside
      aria-label={t("detail.label", { name: item.name })}
      ref={panel}
      tabIndex={-1}
      style={overlay ? { width: "100%" } : { width, maxWidth: "calc(100% - 510px)" }}
      className={cx("flex max-w-full shrink-0 flex-col overflow-hidden", card, overlay ? "absolute inset-y-0 right-0 z-30 shadow-2xl" : "relative")}
    >
      {!overlay && <ResizeHandle />}
      <div className="flex items-start gap-3 border-b border-border px-5 py-4">
        <KindIcon kind={item.kind} className="mt-1 size-5" />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <h2 className="line-clamp-2 text-base font-semibold break-words" title={item.name}>
              {item.name}
            </h2>
            {item.byAnthropic && <AnthropicMark className="size-4" />}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            {item.readOnly ? <DiskStatus item={item} /> : <StatusBadge status={item.status} checking={busy === "checking"} />}
            {item.enabled === false && <span className="text-xs text-muted">{t("detail.disabled")}</span>}
          </div>
        </div>
        <IconButton
          label={t(starred ? "menu.unfavorite" : "menu.favorite")}
          onClick={() => setFavorite([item.id], !starred)}
          className="-mt-1"
        >
          {/* On the icon: IconButton's own text-muted would win over a text-accent on the button. */}
          <Star className={cx("size-4", starred && "fill-current text-accent")} />
        </IconButton>
        <IconButton label={t("detail.close")} onClick={closeDetail} className="-mt-1 -mr-2">
          <X className="size-4" />
        </IconButton>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-4">
        {item.statusDetail && item.status !== "upToDate" && !item.upstream && (
          <p className="mb-3 text-[13px] text-muted">{item.statusDetail}</p>
        )}
        <UpstreamNote item={item} onError={setError} />

        {!item.readOnly && <div className="mb-5 flex flex-wrap gap-2">
          {canUpdate(item) && (
            <Button
              size="sm"
              variant={item.status === "updateAvailable" ? "update" : "secondary"}
              disabled={running}
              onClick={() => confirm({ type: "update", items: [item] })}
            >
              <Download aria-hidden className="size-3.5" />
              {item.status === "updateAvailable" ? t("detail.updateTo", { version: item.latest ?? t("detail.latestVersion") }) : t("detail.update")}
            </Button>
          )}
          {canReinstall(item) && (
            <Button size="sm" variant="primary" disabled={running} onClick={() => void run([{ itemId: item.id, action: "reinstall" }])}>
              <RotateCcw aria-hidden className="size-3.5" />
              {t("detail.reinstall")}
            </Button>
          )}
          {canToggle(item) && (
            <Button
              size="sm"
              disabled={running}
              onClick={() => void run([{ itemId: item.id, action: item.enabled ? "disable" : "enable" }])}
            >
              {item.enabled ? <PowerOff aria-hidden className="size-3.5" /> : <Power aria-hidden className="size-3.5" />}
              {item.enabled ? t("detail.disable") : t("detail.enable")}
            </Button>
          )}
          {item.path && (
            <Button size="sm" onClick={() => attempt(() => api.openFolder(item.id))}>
              <FolderOpen aria-hidden className="size-3.5" />
              {t("detail.openFolder")}
            </Button>
          )}
          {item.repoUrl && (
            <Button size="sm" onClick={() => attempt(() => api.openRepo(item.id))}>
              <ExternalLink aria-hidden className="size-3.5" />
              {t("detail.repo")}
            </Button>
          )}
          {canUninstall(item) && (
            <Button size="sm" variant="danger" disabled={running} onClick={() => confirm({ type: "uninstall", items: [item] })}>
              <Trash2 aria-hidden className="size-3.5" />
              {t("detail.uninstall")}
            </Button>
          )}
        </div>}
        {item.status === "updateAvailable" && item.latest && !item.readOnly && !item.deferred && <div className="mb-4 flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" onClick={() => useStore.getState().defer(item)}>{t("plan.skip")}</Button>
            <Button size="sm" variant="ghost" onClick={() => useStore.getState().defer(item, 7)}>{t("plan.snooze")}</Button>
        </div>}
        <Bindings item={item} />
        {error && (
          <p role="alert" className="mb-4 rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-[13px] text-danger">
            {error}
          </p>
        )}

        {/* For a pending update, what changed comes first. */}
        {!item.readOnly && item.status === "updateAvailable" && <ChangelogPanel item={item} />}

        {item.description && <Description key={item.id} text={item.description} />}

        {item.notes.length > 0 && (
          <ul className="mb-5 space-y-2">
            {item.notes.map((n) => (
              <li key={n} className="flex gap-2 rounded-md border border-info/30 bg-info/10 px-3 py-2 text-[13px]">
                <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-info" />
                {n}
              </li>
            ))}
          </ul>
        )}

        {alsoBy.length > 0 && (
          <div className="mb-5 flex gap-2 rounded-md border border-info/30 bg-info/10 px-3 py-2 text-[13px]">
            <Copy aria-hidden className="mt-0.5 size-4 shrink-0 text-info" />
            <div className="min-w-0 flex-1 space-y-3">
              {alsoBy.map((plugin) => (
                <CompareCopy key={JSON.stringify([scannedAt, plugin.id, plugin.version, plugin.updatedAt, item.version, item.updatedAt])}
                  skill={item} plugin={plugin} running={running} />
              ))}
            </div>
          </div>
        )}

        <IssueList item={item} />

        <CostSection item={item} />
        {!item.readOnly && <UsageSection item={item} />}

        <dl className="mb-6 grid grid-cols-[104px_1fr] gap-x-3 gap-y-2 text-[13px]">
          <Fact label={t("detail.type")}>{kindLabel[item.kind]}</Fact>
          {(!item.installation || !item.readOnly) && (
            <>
              <Fact label={t("detail.source")}>
                <span title={item.readOnly ? undefined : sourceHelp[item.source]}>{sourceLabel[item.source]}</span>
              </Fact>
              {item.origin && <Fact label={item.kind === "plugin" ? t("source.marketplace") : t("detail.from")} mono>{originLabel(item)}</Fact>}
              {item.scope && <Fact label={t("detail.scope")}>{item.scope}</Fact>}
            </>
          )}
          <Fact label={t("detail.version")} mono>
            {knownVersion(item.version) ?? "—"}
          </Fact>
          {item.latest && <Fact label={t("detail.latest")} mono>{item.latest}</Fact>}
          {item.installedAt && <Fact label={t("detail.installed")}>{fullDate(item.installedAt)}</Fact>}
          {item.updatedAt && item.updatedAt !== item.installedAt && <Fact label={t("detail.updated")}>{fullDate(item.updatedAt)}</Fact>}
          {!item.readOnly && Object.entries(item.meta).map(([k, v]) => (
            <Fact key={k} label={k} mono>
              {v}
            </Fact>
          ))}
        </dl>

        {item.path && (
          <div className="mb-6">
            <h3 className="mb-1.5 text-[11px] font-semibold tracking-wider text-muted uppercase">{t("detail.location")}</h3>
            <div className="flex items-start gap-1 rounded-md border border-border bg-bg p-2">
              <code className="min-w-0 flex-1 font-mono text-xs leading-5 break-all">{item.path}</code>
              <IconButton label={copied ? t("detail.copied") : t("detail.copyPath")} className="size-7" onClick={() => void copyPath()}>
                <Copy className="size-3.5" />
              </IconButton>
            </div>
          </div>
        )}

        {!item.readOnly && <ReadmeSection item={item} />}
        <LastRunSection item={item} finished={finished} />

        {!item.readOnly && item.status !== "updateAvailable" && showsChangelog(item) && <ChangelogPanel item={item} />}

        <ChildGroups items={item.children} />
      </div>
    </aside>
  );
}

/** A plugin's skills, commands, agents, MCP servers and hooks, one list per kind. */
export function ChildGroups({ items }: { items: Child[] }) {
  const t = useT();
  const groups = (Object.keys(childMeta) as Child["kind"][])
    .map((k) => ({ kind: k, list: items.filter((c) => c.kind === k) }))
    .filter((g) => g.list.length);
  return groups.map(({ kind, list }) => {
    const { label, icon: Icon } = childMeta[kind];
    return (
      <section key={kind} className="mb-5">
        <h3 className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-muted uppercase">
          <Icon aria-hidden className="size-3.5" />
          {t(label)} <span className="font-mono">{list.length}</span>
        </h3>
        <ul className="divide-y divide-border rounded-md border border-border">
          {list.map((c) => (
            <li key={c.name} className="px-3 py-2">
              <div className="font-mono text-xs font-medium">{c.name}</div>
              {c.description && <p className="mt-0.5 line-clamp-2 text-xs text-muted">{c.description}</p>}
            </li>
          ))}
        </ul>
      </section>
    );
  });
}
