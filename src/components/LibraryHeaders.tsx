import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { useRef, useState, type PointerEvent, type ReactNode } from "react";
import { useT } from "../i18n";
import { cx } from "../lib/cx";
import type { GridColumn, SortKey } from "../lib/prefs";
import { useStore } from "../store";

type Header = { label: string; sort: SortKey };
type Props = {
  shown: GridColumn[];
  header: (column: Exclude<GridColumn, "actions">) => Header;
  actions: ReactNode;
};

/** Use pointer capture so moving a column also works in the desktop webview. */
export function LibraryHeaders({ shown, header, actions }: Props) {
  const t = useT();
  const sort = useStore((s) => s.sort);
  const setSort = useStore((s) => s.setSort);
  const moveColumn = useStore((s) => s.moveColumn);
  const start = useRef<{ id: number; x: number } | null>(null);
  const dragged = useRef(false);
  const [drag, setDrag] = useState<{ from: GridColumn; to?: GridColumn } | null>(null);

  function destination(e: PointerEvent<HTMLDivElement>) {
    const row = e.currentTarget.parentElement!;
    const bounds = row.getBoundingClientRect();
    if (e.clientY < bounds.top - 16 || e.clientY > bounds.bottom + 16) return;
    const cells = row.querySelectorAll<HTMLElement>("[data-column]");
    const target = Array.from(cells).find((cell) => e.clientX <= cell.getBoundingClientRect().right) ?? cells[cells.length - 1];
    return target?.dataset.column as GridColumn | undefined;
  }

  function cancel() {
    start.current = null;
    setDrag(null);
  }

  return shown.map((column, index) => {
    const info = column === "actions" ? null : header(column);
    const sorted = info?.sort === sort.key;
    const Icon = sorted ? (sort.desc ? ArrowDown : ArrowUp) : ArrowUpDown;
    const marker = drag?.to === column && drag.from !== column;
    return (
      <div
        key={column}
        data-column={column}
        role="columnheader"
        title={t("list.moveColumn")}
        aria-sort={sorted ? (sort.desc ? "descending" : "ascending") : info ? "none" : undefined}
        className={cx(
          "relative flex h-full touch-none select-none items-center",
          column === "actions" && "justify-center",
          drag?.from === column ? "cursor-grabbing bg-accent/10" : "cursor-grab",
        )}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0 || !e.currentTarget.contains(e.target as Node)) return;
          dragged.current = false;
          start.current = { id: e.pointerId, x: e.clientX };
          // Keep ordinary clicks on their original sort or menu button.
          const button = (e.target as Element).closest("button");
          (button ?? e.currentTarget).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (start.current?.id !== e.pointerId) return;
          if (!dragged.current && Math.abs(e.clientX - start.current.x) < 5) return;
          dragged.current = true;
          const to = destination(e);
          if (drag?.from !== column || drag.to !== to) setDrag({ from: column, to });
        }}
        onPointerUp={(e) => {
          if (start.current?.id !== e.pointerId) return;
          const to = destination(e);
          if (dragged.current && to) moveColumn(column, to);
          cancel();
        }}
        onLostPointerCapture={cancel}
        onPointerCancel={cancel}
        onClickCapture={(e) => {
          if (dragged.current && e.detail && e.currentTarget.contains(e.target as Node)) e.stopPropagation();
        }}
        onKeyDown={(e) => {
          if (!e.currentTarget.contains(e.target as Node)) return;
          if (e.key === "Escape" && start.current) {
            e.stopPropagation();
            cancel();
            return;
          }
          if (!e.altKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
          e.preventDefault();
          e.stopPropagation();
          const to = shown[index + (e.key === "ArrowLeft" ? -1 : 1)];
          if (!to) return;
          const button = e.target as HTMLElement;
          moveColumn(column, to);
          requestAnimationFrame(() => button.focus());
        }}
      >
        {marker && (
          <span aria-hidden className={cx("absolute inset-y-1 w-0.5 bg-accent", shown.indexOf(drag.from) < index ? "-right-1.5" : "-left-1.5")} />
        )}
        {info ? (
          <button
            type="button"
            onClick={() => setSort(info.sort)}
            className={cx(
              "-mx-1.5 inline-flex h-7 cursor-inherit items-center gap-1 rounded px-1.5 text-xs font-semibold tracking-wide uppercase transition-colors hover:text-fg",
              sorted ? "text-fg" : "text-muted",
            )}
          >
            {info.label}
            <Icon aria-hidden className={cx("size-3.5", !sorted && "opacity-50")} />
          </button>
        ) : actions}
      </div>
    );
  });
}
