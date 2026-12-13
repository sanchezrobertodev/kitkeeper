import { dateFormat, useT } from "../i18n";
import { useStore } from "../store";

/** No cleanup recommendations until the index covers the observation window. */
export function useUsageNotice() {
  const t = useT();
  const paused = useStore((s) => s.settings.pauseUsage);
  const coverage = useStore((s) => s.usageInfo?.coverage);
  const busy = useStore((s) => !!s.usageProgress);
  if (paused) return t("usage.paused");
  if (busy || coverage === "usable") return null;
  return t(coverage === "partial" ? "usage.partial" : "usage.unavailable");
}

export function UsageInfo() {
  const t = useT();
  const info = useStore((s) => s.usageInfo);
  const notice = useUsageNotice();
  const date = (day: number) => dateFormat({ dateStyle: "medium", timeZone: "UTC" }).format(day * 86400000);
  return (
    <div className="text-xs text-muted" role="status">
      {notice && <p className="text-fg">{notice}</p>}
      {info && <p>
        {t("usage.coverage", { files: info.files, skipped: info.skipped })}
        {info.firstDay !== null && info.lastDay !== null && ` · ${date(info.firstDay)} – ${date(info.lastDay)}`}
      </p>}
    </div>
  );
}
