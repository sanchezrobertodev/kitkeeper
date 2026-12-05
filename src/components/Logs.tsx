import { Check, CircleAlert, Copy, Info, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { locale, useT } from "../i18n";
import { cx } from "../lib/cx";
import type { LogEntry, LogLevel } from "../types";
import { Button } from "./ui";

const levelStyle: Record<LogLevel, { icon: typeof Info; cls: string }> = {
  info: { icon: Info, cls: "text-muted" },
  warn: { icon: TriangleAlert, cls: "text-fg" },
  error: { icon: CircleAlert, cls: "text-danger" },
};

/** The log as plain text, oldest first, the way a bug report wants it. */
export function logText(entries: LogEntry[]): string {
  return [...entries]
    .reverse()
    .map((e) => `${e.time.slice(0, 19).replace("T", " ")}  ${e.level.toUpperCase().padEnd(5)}  ${e.area.padEnd(9)}  ${e.message}`)
    .join("\n");
}

export function CopyLogButton({ entries }: { entries: LogEntry[] }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size="sm"
      variant="ghost"
      className="h-7"
      disabled={!entries.length}
      onClick={() =>
        void navigator.clipboard.writeText(logText(entries)).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        })
      }
    >
      {copied ? <Check aria-hidden className="size-3.5" /> : <Copy aria-hidden className="size-3.5" />}
      {copied ? t("logs.copied") : t("logs.copyRecent")}
    </Button>
  );
}

/** Log entries, newest first, under a sticky header per day. */
export function LogList({ entries, empty }: { entries: LogEntry[]; empty: string }) {
  const t = useT();
  if (!entries.length) return <p className="px-4 py-6 text-center text-xs text-muted">{empty}</p>;
  const day = (iso: string) => new Date(iso).toLocaleDateString(locale(), { weekday: "long", month: "short", day: "numeric" });
  const time = (iso: string) => new Date(iso).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  return (
    <ol className="text-xs">
      {entries.map((e, i) => {
        const { icon: Icon, cls } = levelStyle[e.level];
        const newDay = i === 0 || day(entries[i - 1].time) !== day(e.time);
        return (
          <li key={e.time + i}>
            {newDay && (
              <p className="sticky top-0 border-b border-border bg-surface-2 px-4 py-1 text-[11px] font-medium text-muted">{day(e.time)}</p>
            )}
            <div className={cx("grid grid-cols-[6rem_7.5rem_1fr] gap-3 px-4 py-1.5", !newDay && "border-t border-border")}>
              <time dateTime={e.time} className="font-mono text-muted tabular-nums">
                {time(e.time)}
              </time>
              <span className={cx("inline-flex min-w-0 items-start gap-1.5 font-medium", cls)}>
                <Icon aria-hidden className="mt-px size-3.5 shrink-0" />
                <span className="sr-only">{t(`logs.level.${e.level}`)}: </span>
                <span className="truncate">{t(`logs.area.${e.area}`)}</span>
              </span>
              <span className={cx("min-w-0 break-words", e.message.startsWith("$ ") && "font-mono text-[11px] text-muted")}>{e.message}</span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
