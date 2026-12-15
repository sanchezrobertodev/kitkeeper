import { ChevronRight, type Gauge, LoaderCircle } from "lucide-react";
import { useId, type ReactNode } from "react";
import { cx } from "../lib/cx";
import { card } from "./ui";

export function Tile({
  title,
  icon: Icon,
  children,
  actions,
  className,
}: {
  title: string;
  icon: typeof Gauge;
  children: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cx(card, "flex flex-col p-4", className)}>
      <h2 id={id} className="mb-3 flex items-center gap-2 text-[11px] font-semibold tracking-wider text-muted uppercase">
        <Icon aria-hidden className="size-4" />
        {title}
      </h2>
      <div className="flex-1">{children}</div>
      {actions && <div className="mt-4 flex flex-wrap gap-2">{actions}</div>}
    </section>
  );
}

export function Big({ value, label, tone }: { value: ReactNode; label: string; tone?: string }) {
  return (
    <p>
      <span className={cx("block text-3xl font-semibold tracking-tight tabular-nums", tone)}>{value}</span>
      <span className="text-[13px] text-muted">{label}</span>
    </p>
  );
}

export const spinner = <LoaderCircle aria-hidden className="my-1 size-6 animate-spin text-muted" />;

/** A number tile in the top row. With `onOpen`, the whole tile opens the place where you act on it. */
export function Stat({
  title,
  icon: Icon,
  value,
  tone,
  label,
  detail,
  onOpen,
}: {
  title: string;
  icon: typeof Gauge;
  value: ReactNode;
  tone?: string;
  label: string;
  detail?: ReactNode;
  onOpen?: () => void;
}) {
  const body = (
    <>
      {/* Titles wrap rather than cut off: at the minimum window a tile is about 156px wide. */}
      <span className="mb-2 flex items-start gap-2 text-[11px] font-semibold tracking-wider text-muted uppercase">
        <Icon aria-hidden className="size-4 shrink-0" />
        <span className="min-w-0 flex-1">{title}</span>
        {onOpen && <ChevronRight aria-hidden className="size-4 shrink-0" />}
      </span>
      <span className={cx("block text-2xl font-semibold tracking-tight tabular-nums", tone)}>{value}</span>
      <span className="block text-[13px] text-muted">{label}</span>
      {detail && <span className="mt-1 block text-xs text-muted">{detail}</span>}
    </>
  );
  const box = cx(card, "flex min-w-0 flex-col p-4 text-left");
  return onOpen ? (
    <button type="button" onClick={onOpen} className={cx(box, "transition-colors duration-100 hover:border-border-strong")}>
      {body}
    </button>
  ) : (
    <div className={box}>{body}</div>
  );
}
