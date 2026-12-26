import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import "./workspace-loading.css";

/** Neutral geometry, never a fake state badge, data value, icon or action. */
export function LoadingBlock({ className }: { className?: string }) {
  return (
    <Skeleton
      aria-hidden
      className={cn(
        "ge-loading-block min-w-0 motion-reduce:animate-none",
        className,
      )}
    />
  );
}

/** Announce separately from the busy region (busy descendants' live updates
 * may be suppressed). All drawn placeholders are hidden from assistive tech. */
export function LoadingRegion({
  name,
  className,
  children,
}: {
  name: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <>
      <span role="status" className="sr-only">
        Loading {name}…
      </span>
      <div
        data-workspace-loading=""
        aria-busy="true"
        className={cn("min-w-0", className)}
      >
        <div aria-hidden className="contents">
          {children}
        </div>
      </div>
    </>
  );
}

/** Rows use the real table's responsive grid and rhythm; blanks vary in length
 * without implying status, counts, names, or other values. */
export function LoadingGridRows({
  columns,
  className,
  cellClasses,
  rows = 5,
}: {
  columns: string;
  className?: string;
  cellClasses: readonly string[];
  rows?: number;
}) {
  return (
    <div aria-hidden data-loading-grid="">
      {Array.from({ length: rows }, (_, row) => (
        <div
          className={cn(columns, className, "ge-loading-grid-row")}
          key={row}
        >
          {cellClasses.map((cell, col) => (
            <div className={cn("min-w-0", cell)} key={col}>
              <LoadingBlock
                className={cn(
                  "h-3",
                  col === 0 ? "w-4/5" : row % 2 ? "w-3/5" : "w-4/5",
                )}
              />
              {col === 0 && <LoadingBlock className="mt-1 h-2.5 w-2/5" />}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Code loading shows only neutral, aligned geometry — no invented line
 * numbers, syntax, diff signs or actual repository contents. */
export function LoadingCodeRows({
  rows = 24,
  split = false,
}: {
  rows?: number;
  split?: boolean;
}) {
  const widths = [28, 49, 37, 67, 45, 24, 59, 41, 34, 53];
  return (
    <div
      className={cn("ge-loading-code", split && "ge-loading-code-split")}
      aria-hidden
    >
      {Array.from({ length: split ? 2 : 1 }, (_, side) => (
        <div key={side} className="ge-loading-code-side">
          {Array.from({ length: rows }, (_, i) => (
            <div className="ge-loading-code-row" key={i}>
              <div className="ge-loading-code-gutter">
                <LoadingBlock className="h-2.5 w-3" />
              </div>
              <div className="flex min-w-0 flex-1 items-center px-3">
                <div
                  style={{
                    width: `${widths[(i + side * 2) % widths.length]}%`,
                    paddingInlineStart: i % 5 === 0 ? 0 : (i % 3) * 12,
                  }}
                >
                  <LoadingBlock className="h-2.5 w-full" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export function LoadingFileRows({ rows = 8 }: { rows?: number }) {
  return (
    <div className="ge-loading-file-rows" aria-hidden>
      {Array.from({ length: rows }, (_, i) => (
        <div
          className="flex h-7 items-center gap-2 px-2"
          key={i}
          style={{ paddingInlineStart: i % 4 === 0 ? 10 : 23 }}
        >
          <LoadingBlock className="size-3 shrink-0" />
          <LoadingBlock className={cn("h-3", i % 2 ? "w-3/5" : "w-2/5")} />
        </div>
      ))}
    </div>
  );
}
