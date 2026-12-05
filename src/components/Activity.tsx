import { CircleAlert, CircleCheck, CircleSlash, Clock, LoaderCircle, ShieldQuestion, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { type TKey, useT } from "../i18n";
import { cx } from "../lib/cx";
import { isActive, useStore } from "../store";
import type { Action, Job } from "../types";
import { Button } from "./ui";

const actionLabel: Record<Action, TKey> = {
  update: "queue.action.update",
  enable: "queue.action.enable",
  disable: "queue.action.disable",
  uninstall: "queue.action.uninstall",
  reinstall: "queue.action.reinstall",
  install: "queue.action.install",
};

const stateMeta: Record<Job["state"], { label: TKey; icon: typeof Clock; cls: string }> = {
  queued: { label: "queue.state.queued", icon: Clock, cls: "text-muted" },
  running: { label: "queue.state.running", icon: LoaderCircle, cls: "text-info" },
  success: { label: "queue.state.success", icon: CircleCheck, cls: "text-accent" },
  failed: { label: "queue.state.failed", icon: CircleAlert, cls: "text-danger" },
  needsConfirmation: { label: "queue.state.needsConfirmation", icon: ShieldQuestion, cls: "text-warn" },
  cancelled: { label: "queue.state.cancelled", icon: CircleSlash, cls: "text-muted" },
};

function JobRow({ job }: { job: Job }) {
  const t = useT();
  const [open, setOpen] = useState(job.state === "failed");
  const confirm = useStore((s) => s.confirm);
  const log = useRef<HTMLPreElement>(null);
  const meta = stateMeta[job.state];
  const Icon = meta.icon;

  useEffect(() => {
    if (job.state === "failed") setOpen(true);
  }, [job.state]);
  useEffect(() => {
    if (open && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [open, job.logs.length]);

  return (
    <li className="border-b border-border last:border-b-0">
      <div className="flex h-10 items-center gap-3 px-4 text-[13px]">
        <Icon aria-hidden className={cx("size-4 shrink-0", meta.cls, job.state === "running" && "animate-spin")} />
        <span className="w-20 shrink-0 text-muted">{t(actionLabel[job.action])}</span>
        <span className="min-w-0 flex-1 truncate font-medium">{job.itemName}</span>
        <span className={cx("hidden max-w-[40%] truncate text-xs sm:inline", job.state === "failed" ? "text-danger" : "text-muted")} title={job.message ?? undefined}>
          {job.message ?? t(meta.label)}
        </span>
        {job.state === "needsConfirmation" && (
          <Button size="sm" onClick={() => confirm({ type: "command", job })}>
            {t("queue.review")}
          </Button>
        )}
        {job.logs.length > 0 && (
          <button
            type="button"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            className="rounded px-1.5 py-0.5 text-xs text-muted hover:text-fg"
          >
            {open ? t("queue.hideLog") : t("queue.log")}
          </button>
        )}
      </div>
      {open && job.logs.length > 0 && (
        <pre
          ref={log}
          className="mx-4 mb-3 max-h-40 overflow-auto rounded-md border border-border bg-bg p-2 font-mono text-[11px] leading-4 whitespace-pre-wrap text-muted"
        >
          {job.logs.join("\n")}
        </pre>
      )}
    </li>
  );
}

/** The jobs, failed and waiting ones first, with their counts and the current batch. */
export function useActivity() {
  const jobs = useStore((s) => s.jobs);
  const batchFrom = useStore((s) => s.batchFrom);
  const attention = (j: Job) => (j.state === "failed" || j.state === "needsConfirmation" ? 0 : 1);
  const list = Object.values(jobs).sort((a, b) => attention(a) - attention(b) || b.jobId - a.jobId);
  const batch = list.filter((j) => j.jobId >= batchFrom);
  return {
    list,
    active: list.filter(isActive).length,
    failed: list.filter((j) => j.state === "failed").length,
    done: list.filter((j) => j.state === "success").length,
    batch: batch.length,
    batchDone: batch.length - batch.filter(isActive).length,
  };
}

/** In the panel's tab strip: what's left, done and failed, and the batch's progress. */
export function ActivitySummary() {
  const t = useT();
  const { active, done, failed, batch, batchDone } = useActivity();
  return (
    <>
      <span className="flex shrink-0 items-center gap-3 text-xs text-muted" aria-live="polite">
        {active > 0 && (
          <span className="flex items-center gap-1 text-info">
            <LoaderCircle aria-hidden className="size-3.5 animate-spin" />
            {t("queue.left", { count: active })}
          </span>
        )}
        {done > 0 && <span>{t("queue.done", { count: done })}</span>}
        {failed > 0 && <span className="text-danger">{t("queue.failed", { count: failed })}</span>}
      </span>
      {active > 0 && batch > 1 && (
        <div className="flex min-w-0 flex-1 items-center gap-2 text-xs text-muted">
          <span className="shrink-0 tabular-nums">{t("queue.position", { current: Math.min(batchDone + 1, batch), total: batch })}</span>
          <div
            role="progressbar"
            aria-label={t("queue.progress")}
            aria-valuemin={0}
            aria-valuemax={batch}
            aria-valuenow={batchDone}
            aria-valuetext={t("queue.finished", { count: batchDone, total: batch })}
            className="h-1.5 max-w-48 flex-1 overflow-hidden rounded-full bg-border"
          >
            <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${(batchDone / batch) * 100}%` }} />
          </div>
        </div>
      )}
    </>
  );
}

export function ActivityControls() {
  const t = useT();
  const clear = useStore((s) => s.clearFinishedJobs);
  const stop = useStore((s) => s.stop);
  const { list, active } = useActivity();
  return (
    <>
      {active > 0 && (
        <Button size="sm" variant="secondary" className="h-7" onClick={() => void stop()}>
          <Square aria-hidden className="size-3 fill-current" />
          {t("queue.stop")}
        </Button>
      )}
      <Button size="sm" variant="ghost" className="h-7" disabled={active === list.length} onClick={clear}>
        {t("queue.clearFinished")}
      </Button>
    </>
  );
}

export function ActivityList() {
  const t = useT();
  const { list } = useActivity();
  return list.length ? (
    <ul>
      {list.map((j) => (
        <JobRow key={j.jobId} job={j} />
      ))}
    </ul>
  ) : (
    <p className="px-4 py-6 text-center text-xs text-muted">{t("panel.noJobs")}</p>
  );
}
