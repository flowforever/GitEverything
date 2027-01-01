import { ChatCircleIcon, UserIcon } from "@phosphor-icons/react";
import { Fragment, useCallback, useEffect, useRef } from "react";
import { RepositoryLabel } from "@/components/repository-label";
import type { MyWorkItem } from "@/lib/git/types";
import { cn } from "@/lib/utils";
import "./work-item-labels.css";

type ItemMetadata = Pick<MyWorkItem, "authorLogin" | "labels" | "labelColors">;

export function WorkItemAuthor({ login }: { login?: string | null }) {
  if (!login) return null;
  return (
    <span
      className="inline-flex min-w-0 max-w-full items-center gap-1 text-[11px] text-muted-foreground"
      title={`Author: ${login}`}
    >
      <UserIcon className="size-3 shrink-0" aria-hidden />
      <span className="sr-only">Author: </span>
      <span className="truncate">@{login}</span>
    </span>
  );
}

export function WorkItemLabels({
  item,
  className,
  overflowRow = false,
}: {
  item: Pick<MyWorkItem, "labels" | "labelColors">;
  className?: string;
  /** Compact list rows opt in; ordinary metadata and todo cards still wrap. */
  overflowRow?: boolean;
}) {
  const labels = [...new Set(item.labels ?? [])];
  const ref = useRef<HTMLSpanElement>(null);
  const frame = useRef<number | null>(null);
  const stop = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
  }, []);
  const labelIdentity = JSON.stringify(labels);
  // Dispose ongoing movement when a recycled row receives different labels,
  // on hidden/unmounted rows, or when the compact presentation changes.
  useEffect(() => {
    if (!overflowRow || labelIdentity === "[]") return;
    if (ref.current) ref.current.scrollLeft = 0;
    return stop;
  }, [stop, labelIdentity, overflowRow]);

  const start = () => {
    const row = ref.current;
    if (!overflowRow || !row || row.clientWidth <= 0) return;
    stop();
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduced.matches || row.scrollWidth - row.clientWidth <= 1) return;
    const direction = getComputedStyle(row).direction === "rtl" ? -1 : 1;
    let distance = Math.max(0, row.scrollLeft * direction);
    let last: number | null = null;
    const tick = (now: number) => {
      frame.current = null;
      // Only one request per hovered strip. Geometry is read while animating
      // so resize and newly loaded fonts cannot strand a row.
      const max = row.scrollWidth - row.clientWidth;
      if (!row.isConnected || reduced.matches || max <= 1) return;
      if (last !== null) {
        // Retain fractional progress rather than accumulating rounded
        // scrollLeft values; clamp background-tab time to avoid a jump.
        distance = Math.min(max, distance + Math.min(now - last, 50) * 0.072);
        row.scrollLeft = distance * direction;
      }
      last = now;
      if (distance < max - 0.5) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  };

  const reset = () => {
    stop();
    if (ref.current) ref.current.scrollLeft = 0;
  };
  if (labels.length === 0) return null;
  return (
    <span
      ref={ref}
      className={cn(
        "inline-flex min-w-0 items-center gap-1",
        overflowRow ? "work-item-label-overflow" : "flex-wrap",
        className,
      )}
      title={labels.join(", ")}
      data-work-label-overflow={overflowRow || undefined}
      // This is inside an existing row option: no nested Tab stop or control
      // that would steal focus from the combobox. The full text stays in DOM.
      tabIndex={overflowRow ? -1 : undefined}
      onPointerEnter={
        overflowRow
          ? (event) => {
              if (event.pointerType === "mouse" || event.pointerType === "pen")
                start();
            }
          : undefined
      }
      onPointerLeave={overflowRow ? reset : undefined}
      onPointerDown={overflowRow ? stop : undefined}
      onWheel={
        overflowRow
          ? (event) => {
              // Do not cancel browser defaults or bubble suppression: native
              // horizontal touchpad/wheel scroll and vertical list scroll both work.
              if (event.deltaX !== 0 || (event.shiftKey && event.deltaY !== 0))
                stop();
            }
          : undefined
      }
    >
      {labels.map((label, index) => (
        <Fragment key={label}>
          <RepositoryLabel name={label} color={item.labelColors?.[label]} />
          {index < labels.length - 1 ? " " : null}
        </Fragment>
      ))}
    </span>
  );
}

/** List responses carry these fields; rows never fetch their own metadata. */
export function WorkItemMetadata({ item }: { item: ItemMetadata }) {
  if (!item.authorLogin && !item.labels?.length) return null;
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
      <WorkItemAuthor login={item.authorLogin} />
      <WorkItemLabels item={item} />
    </span>
  );
}

/** The Detail operation strip counts posted inline review threads — not the
 * Conversation tab's ordinary comments. Missing is a distinct, quiet unknown. */
export function WorkDiscussionCount({ count }: { count?: number }) {
  const label =
    count === undefined
      ? "Discussion threads: Not available"
      : `${count} discussion ${count === 1 ? "thread" : "threads"}`;
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className="inline-flex shrink-0 items-center gap-1 text-[11px] tabular-nums text-muted-foreground"
      data-discussion-count={count ?? "unknown"}
    >
      <ChatCircleIcon className="size-3 shrink-0" aria-hidden />
      <span aria-hidden>{count ?? "—"}</span>
    </span>
  );
}
