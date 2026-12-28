import { AgentIcon } from "./AgentIcon";
import { agentsOf, clients, itemClients } from "../lib/inventory";
import { ChevronRight, Download, FileCode, LoaderCircle, Plug, ShieldCheck, Webhook, Wrench } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useId, useRef, useState } from "react";
import { api, errorText } from "../api";
import { type TKey, tx, useT } from "../i18n";
import { changelogCounts, isEmpty, newestChange, useChangelog } from "../lib/changelog";
import { cx } from "../lib/cx";
import { modKey, relativeTime, riskText } from "../lib/format";
import { useStore } from "../store";
import type { Item, Preview, Risk } from "../types";
import { PreviewRows } from "./Operations";
import { Button, KindIcon, Modal } from "./ui";

/** Only the first ten are automatic. Subsequent lookups are opt-in and run in small groups. */
const LOOKUPS = 10;
const BATCH_SIZE = 4;
const FILES_SHOWN = 8;

const riskMeta: Record<Risk["kind"], { label: TKey; icon: typeof Webhook }> = {
  hooks: { label: "review.risk.hooks", icon: Webhook },
  mcp: { label: "review.risk.mcp", icon: Plug },
  scripts: { label: "review.risk.scripts", icon: FileCode },
  allowedTools: { label: "review.risk.allowedTools", icon: Wrench },
};

/**
 * A flag with its reason and files, shown on hover or keyboard focus. Fixed position so the sheet's scroll area can't clip it.
 * Orange belongs to updates, so a plugin you're about to install gets the info tint, and its scripts the muted one.
 */
export function RiskChip({ risk, tone = "warn", iconOnly, text }: { risk: Risk; tone?: "warn" | "info" | "muted"; iconOnly?: boolean; text?: string }) {
  const t = useT();
  const id = useId();
  const btn = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const { label, icon: Icon } = riskMeta[risk.kind];
  const name = text ?? t(label);
  const show = () => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - 328));
    setAt(r.bottom + 200 > window.innerHeight ? { left, bottom: window.innerHeight - r.top + 4 } : { left, top: r.bottom + 4 });
  };
  const hide = () => setAt(null);
  return (
    <>
      <button
        ref={btn}
        type="button"
        aria-describedby={id}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        onClick={() => (at ? hide() : show())}
        aria-label={iconOnly ? name : undefined}
        className={cx(
          iconOnly
            ? "inline-flex size-6 items-center justify-center rounded-md text-info hover:bg-surface-hover"
            : "inline-flex h-6 items-center gap-1 rounded-full border px-2 text-xs font-medium",
          !iconOnly &&
            { warn: "border-warn/35 bg-warn/12 text-warn", info: "border-info/30 bg-info/10 text-info", muted: "border-border-strong text-muted" }[tone],
        )}
      >
        <Icon aria-hidden className={iconOnly ? "size-4" : "size-3.5"} />
        {!iconOnly && name}
      </button>
      <span
        id={id}
        role="tooltip"
        style={at ?? undefined}
        className={cx("fixed z-50 w-80 rounded-lg border border-border bg-surface p-3 text-xs shadow-card", !at && "hidden")}
      >
        <span className="block text-fg">{riskText(risk)}</span>
        <ul className="mt-1.5 space-y-0.5 font-mono text-[11px] text-muted">
          {risk.files.slice(0, FILES_SHOWN).map((f) => (
            <li key={f} className="truncate">
              {f}
            </li>
          ))}
          {risk.files.length > FILES_SHOWN && <li>{t("review.moreFiles", { count: risk.files.length - FILES_SHOWN })}</li>}
        </ul>
      </span>
    </>
  );
}

const labels = {
  clear: "review.checked", flagged: "review.flagged", pending: "review.pending",
  unchecked: "review.unchecked", failed: "review.failed", unknown: "review.unverified",
} as const;
type Result = keyof typeof labels;

function Changes({ item, wanted, batch, onError, report }: {
  item: Item;
  wanted: boolean;
  batch: boolean;
  onError: (e: string) => void;
  report: (id: string, result: Result) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const { state, retry } = useChangelog(item, wanted);

  const result: Result = !wanted ? "unchecked" : state.status === "error" ? "failed"
    : state.status !== "ready" ? "pending"
    : state.log.risks?.length ? "flagged"
    : state.log.retryable ? "failed" : state.log.risks === null ? "unknown" : "clear";
  useLayoutEffect(() => report(item.id, result), [item.id, report, result]);

  // The lookup button disappears while loading. Keep keyboard focus in its row.
  const check = (button: HTMLButtonElement) => {
    button.closest("li")?.focus({ preventScroll: true });
    if (wanted) retry();
    else report(item.id, "pending");
  };

  if (!wanted && batch) return <p className="text-xs text-muted">{t("queue.state.queued")}</p>;
  if (!wanted)
    return (
      <div className="flex items-center gap-2 text-xs text-muted">
        {t("review.unchecked")}
        <Button size="sm" variant="ghost" onClick={(e) => check(e.currentTarget)}>
          {t("review.lookUp")}
        </Button>
      </div>
    );
  if (state.status === "idle" || state.status === "loading")
    return (
      <p className="flex items-center gap-1.5 text-xs text-muted">
        <LoaderCircle aria-hidden className="size-3 animate-spin" />
        {t("review.lookingUp")}
      </p>
    );
  if (state.status === "error")
    return (
      <p className="flex items-center gap-2 text-xs text-muted">
        {t("review.lookupFailed")}
        <button type="button" onClick={(e) => check(e.currentTarget)} className="rounded font-medium text-accent hover:underline">
          {t("review.tryAgain")}
        </button>
      </p>
    );

  const log = state.log;
  const counts = changelogCounts(log);
  const newest = newestChange(log);
  return (
    <div className="space-y-1.5">
      {(counts || log.installed) && (
        <p className="text-xs text-muted">
          {counts}
          {counts && log.installed && " · "}
          {log.installed && tx("review.sinceVersion", { sha: <span className="font-mono">{log.installed.sha.slice(0, 7)}</span> })}
        </p>
      )}
      {isEmpty(log) && <p className="text-xs text-muted">{log.note ?? t("review.noChangelog")}</p>}
      {newest && (
        <p className="line-clamp-1 text-xs" title={newest}>
          {t("review.latest", { change: newest })}
        </p>
      )}
      {result === "unknown" || result === "failed" ? (
        <p className="text-xs text-muted">{t("review.risksFailed")}{" "}
          {log.retryable && <button className="text-accent hover:underline" onClick={(e) => check(e.currentTarget)}>{t("review.tryAgain")}</button>}
        </p>
      ) : log.risks?.length ? (
        <ul aria-label={t("review.risksLabel")} className="flex flex-wrap gap-1.5">
          {log.risks.map((r) => (
            <li key={r.kind}>
              <RiskChip risk={r} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="flex items-center gap-1 text-xs text-muted">
          <ShieldCheck aria-hidden className="size-3.5" />
          {t("review.noRisks")}
        </p>
      )}
      {log.entries.length > 0 && (
        <>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="-ml-1 flex items-center gap-1 rounded px-1 text-xs font-medium text-muted hover:text-fg"
          >
            <ChevronRight aria-hidden className={cx("size-3.5 transition-transform duration-150", open && "rotate-90")} />
            {open ? t("review.hideCommits") : t("review.showCommits", { count: log.entries.length })}
          </button>
          {open && (
            <ol className="max-h-48 space-y-1 overflow-y-auto rounded-md border border-border bg-bg p-2">
              {log.entries.map((e) => (
                <li key={e.sha} className="flex gap-2 text-xs">
                  {e.url ? (
                    <button
                      type="button"
                      onClick={() => api.openChangelogLink(item.id, e.url!).catch((err) => onError(errorText(err)))}
                      className="shrink-0 rounded font-mono text-accent hover:underline"
                      aria-label={t("review.openCommit", { sha: e.sha.slice(0, 7) })}
                    >
                      {e.sha.slice(0, 7)}
                    </button>
                  ) : (
                    <span className="shrink-0 font-mono text-muted">{e.sha.slice(0, 7)}</span>
                  )}
                  <span className="min-w-0 flex-1 truncate" title={e.message}>
                    {e.message}
                  </span>
                  {e.date && <span className="shrink-0 text-muted">{relativeTime(e.date)}</span>}
                </li>
              ))}
              {log.total > log.entries.length && (
                <li className="text-xs text-muted">{t("review.andMore", { count: log.total - log.entries.length })}</li>
              )}
            </ol>
          )}
        </>
      )}
    </div>
  );
}

/** Confirms updates: untick to skip, with what changed and what now runs without asking for each. */
export function ReviewSheet({ items, plan, error: planError }: { items: Item[]; plan?: Preview; error?: string }) {
  const t = useT();
  const confirm = useStore((s) => s.confirm);
  const run = useStore((s) => s.run);
  const refreshing = useStore((s) => s.busy !== "idle");
  const preparing = useStore((s) => s.previewing);
  const applyPlan = useStore((s) => s.applyPlan);
  const [results, setResults] = useState(() => new Map<string, Result>(items.map((item, idx) =>
    [item.id, item.status !== "updateAvailable" ? "unknown" : idx < LOOKUPS ? "pending" : "unchecked"])));
  const report = useCallback((id: string, result: Result) => {
    setResults((old) => old.get(id) === result ? old : new Map(old).set(id, result));
  }, []);
  const [batch, setBatch] = useState(false);
  const batchButton = useRef<HTMLButtonElement>(null);
  const master = useRef<HTMLInputElement>(null);
  const totals = { clear: 0, flagged: 0, pending: 0, unchecked: 0, failed: 0, unknown: 0 };
  for (const result of results.values()) totals[result]++;
  // Refill only free slots. Stopping or closing leaves requests already in flight to finish.
  useEffect(() => {
    if (!batch) return;
    if (!totals.unchecked && !totals.pending) {
      if (document.activeElement === batchButton.current) master.current?.focus();
      setBatch(false);
      return;
    }
    if (totals.pending >= BATCH_SIZE || !totals.unchecked) return;
    setResults((old) => {
      let slots = BATCH_SIZE - [...old.values()].filter((s) => s === "pending").length;
      if (slots <= 0) return old;
      const next = new Map(old);
      for (const [id, result] of next) {
        if (result !== "unchecked") continue;
        next.set(id, "pending");
        if (--slots === 0) break;
      }
      return next;
    });
  }, [batch, totals.pending, totals.unchecked]);

  // A choice is valid for the result the user saw, or a later clean check.
  // In particular, selecting an unchecked row never accepts a newly discovered flag.
  const [choices, setChoices] = useState(new Map<string, Result | false>());
  const [error, setError] = useState<string | null>(null);
  const close = () => confirm(null);
  const many = items.length > 1;
  const checked = (id: string) => {
    const result = results.get(id);
    const choice = choices.get(id);
    return result !== "pending" && choice !== false && (result === "clear" || choice === result);
  };
  const chosen = items.filter((i) => checked(i.id));
  const affected = [...new Set(chosen.flatMap((i) => agentsOf(i.installation)).filter((a) => a !== "claude"))];
  const toggle = (id: string) => setChoices(new Map(choices).set(id, checked(id) ? false : results.get(id)!));
  const all = chosen.length > 0 && chosen.length === items.length - totals.pending;
  useLayoutEffect(() => {
    if (master.current) master.current.indeterminate = chosen.length > 0 && !all;
  }, [all, chosen.length, plan]);
  const selectAll = () => setChoices(new Map(results));
  const clear = () => setChoices(new Map(items.map((item) => [item.id, false as const])));
  const extra = chosen.filter((i) => results.get(i.id) !== "clear").length;
  // The action queue can exclude busy items. Only summarize the actual ticket.
  const warnings = new Map<string, string>();
  for (const row of plan?.rows ?? []) {
    const result = results.get(row.id) ?? "unknown";
    if (result !== "clear") warnings.set(row.id, t(labels[result]));
  }

  return (
    <Modal
      focusTitle
      wide
      title={plan ? t("plan.title") : many ? t("review.title", { count: items.length }) : t("review.titleOne", { name: items[0].name })}
      onClose={close}
      onKeyDown={(e) => {
        if (many && !plan && !preparing && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "a") {
          e.preventDefault();
          selectAll();
        }
      }}
      toolbar={!plan && many && (
        <div inert={preparing} className="shrink-0 border-b border-border px-5 py-2">
          <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
            <label className="flex h-8 cursor-pointer items-center gap-2 pl-[13px] pr-2 text-[13px] font-medium" title={modKey() + "+A"}>
              <input type="checkbox" checked={all} aria-keyshortcuts="Control+A Meta+A" ref={master}
                disabled={totals.pending === items.length}
                onChange={all ? clear : selectAll} className="size-4 cursor-pointer accent-[var(--accent)]" />
              {t("cleanup.selectAll")}
            </label>
            <Button size="sm" variant="ghost" onClick={() => setChoices(new Map())}>
              {t("review.onlyClear")}
            </Button>
            <Button size="sm" variant="ghost" onClick={clear}>{t("list.clearSelection")}</Button>
            {(totals.unchecked > 0 || batch) && (
              <Button size="sm" className="ml-auto" onClick={(event) => {
                batchButton.current = event.currentTarget;
                setBatch(!batch);
              }}>
                {batch && <LoaderCircle aria-hidden className="size-4 animate-spin" />}
                {batch ? t("queue.stop") : t("review.remaining", { count: totals.unchecked })}
              </Button>
            )}
          </div>
          <p className="mt-1 pl-[13px] text-xs text-muted">
            {t("review.selection")} {items.length > LOOKUPS && t("review.limit", { count: LOOKUPS })}
          </p>
        </div>
      )}
      footer={plan ? (
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          <div role="status" className="mr-auto min-w-44 flex-1 text-xs font-medium">
            <p>{t("list.selected", { count: plan.rows.length })}</p>
            {warnings.size > 0 && <p className="text-warn">{t("review.extra", { count: warnings.size })}</p>}
          </div>
          <Button onClick={() => confirm({ type: "update", items })}>{t("review.back")}</Button>
          <Button onClick={close}>{t("common.cancel")}</Button>
          <Button variant="primary" disabled={refreshing || !plan.rows.length} onClick={() => void applyPlan(plan)}>
            {t("review.apply", { count: plan.rows.length })}
          </Button>
        </div>
      ) : (
        <>
          <div role="status" className="mr-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium">
            {many && <span className="sr-only">{t("list.selected", { count: chosen.length })}</span>}
            {planError && <p role="alert" className="w-full text-danger">{planError}</p>}
            {affected.length > 0 && <p role="alert" className="w-full text-xs text-warn">
              {affected.map((a) => <AgentIcon key={a} agent={a} className="mr-1.5 size-4" />)}
              {t("agents.affected", { names: affected.map((a) => clients[a]).join(", ") })}
            </p>}
            {extra > 0 && <p className="w-full text-warn">{t("review.extra", { count: extra })}</p>}
            {(Object.keys(labels) as Result[]).map((key) => totals[key] > 0 && (
              <span key={key} className={key === "flagged" || key === "failed" ? "text-warn" : "text-muted"}>
                {t(labels[key])} {totals[key]}
              </span>
            ))}
          </div>
          <Button onClick={close}>{t("common.cancel")}</Button>
          <Button
            variant="update"
            disabled={refreshing || preparing || batch || !chosen.length}
            onClick={() => {
              void run(chosen.map((i) => ({ itemId: i.id, action: "update" as const })));
            }}
          >
            <Download aria-hidden className="size-4" />
            {!many
              ? t("review.update")
              : chosen.length === items.length
                ? t("review.updateAll", { count: items.length })
                : t("review.updateSome", { done: chosen.length, total: items.length })}
          </Button>
        </>
      )}
    >
      {plan && <PreviewRows plan={plan} warnings={warnings} />}
      {/* Keep individual lookups, exclusions and expanded changelogs intact on Back. */}
      {!many && !plan && <p className="mb-3 text-[13px] text-muted">{t("review.selection")}</p>}
      <ul hidden={!!plan} inert={preparing || !!plan} className="divide-y divide-border rounded-md border border-border">
        {items.map((i) => (
          <li key={i.id} tabIndex={-1} className={cx("flex gap-3 px-3 py-2.5", results.get(i.id) === "flagged" && "bg-warn/5")}>
            <input
              type="checkbox"
              aria-label={t("review.updateItem", { name: i.name })}
              disabled={results.get(i.id) === "pending"}
              checked={checked(i.id)}
              onChange={() => toggle(i.id)}
              className="mt-0.5 size-4 shrink-0 cursor-pointer accent-[var(--accent)]"
            />
            <KindIcon kind={i.kind} className="mt-0.5 size-4" />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-baseline gap-x-2 text-[13px] font-medium">
                <span className="truncate">{i.name}</span>
                {itemClients(i, "*").map((a) => (
                  <span key={a} className="self-center text-muted" title={clients[a]}>
                    <AgentIcon agent={a} className="size-4" /><span className="sr-only">{clients[a]}</span>
                  </span>
                ))}
                <span className="font-mono text-xs font-normal text-muted">
                  {i.version ?? "?"} → {i.latest ?? t("review.latestVersion")}
                </span>
              </div>
              {i.status === "updateAvailable" ? (
                <Changes report={report} item={i} wanted={results.get(i.id) !== "unchecked"} batch={batch} onError={setError} />
              ) : (
                <p className="text-xs text-muted">{t("review.noUpdate")}</p>
              )}
            </div>
          </li>
        ))}
      </ul>
      {!plan && items.some((i) => i.kind === "plugin") && (
        <p className="mt-3 text-xs text-muted">{t("review.restart")}</p>
      )}
      {!plan && error && (
        <p role="alert" className="mt-3 text-[13px] text-danger">
          {error}
        </p>
      )}
    </Modal>
  );
}
