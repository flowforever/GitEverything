import { LoadingBlock } from "@/components/workspace-loading";
import { cn } from "@/lib/utils";

/**
 * One row placeholder: the same flush `border-b px-3 py-2` box and per-line
 * rhythm as the real rows, so real rows replace skeletons without shifting the
 * list. Neutral bars vary in length, rather than painting a wall of gray. With
 * `indent` (the default) lines after the first sit where icon-led rows put
 * their meta lines (≈ their `pl-4`/`pl-5`); lists whose lines share one left
 * edge (avatar-column or chip-led) pass `indent={false}`.
 * `lines` must match the real row's line count (1 = single-line rows such as the
 * work inbox, 2 = issue / commit / tag / finding rows, 3 = PR / workflow-run /
 * Jira / discussion rows); `indent` is moot at 1, which has no later lines.
 * Callers render `ListRowSkeletons` instead — it wraps this one with the busy
 * announcement a loading region owes readers.
 */
function ListRowSkeleton({
  lines,
  indent,
}: {
  lines: 1 | 2 | 3;
  indent: boolean;
}) {
  return (
    <div className="ge-loading-grid-row px-3 py-2">
      {/* Index key: a fixed static list that never reorders. */}
      {Array.from({ length: lines }, (_, i) => (
        <LoadingBlock
          key={i}
          className={cn(
            "h-4",
            i === 0 ? "w-3/4" : i === 1 ? "w-2/5" : "w-1/2",
            i > 0 && "mt-0.5",
            i > 0 && indent && "ml-4",
          )}
        />
      ))}
    </div>
  );
}

/**
 * A loading section's rows, announced once for the whole group rather than per
 * row. `name` names the content as a reader hears it — "Loading pull requests…".
 */
export function ListRowSkeletons({
  rows,
  lines,
  name,
  indent = true,
}: {
  rows: number;
  lines: 1 | 2 | 3;
  name: string;
  indent?: boolean;
}) {
  return (
    <>
      {/* Outside the aria-busy subtree: busy suppresses descendant live-region
          announcements until it flips false, and this container unmounts
          instead of flipping. */}
      <span role="status" className="sr-only">
        Loading {name}…
      </span>
      <div aria-busy data-workspace-loading="">
        <div aria-hidden className="contents">
          {Array.from({ length: rows }, (_, i) => (
            <ListRowSkeleton key={i} lines={lines} indent={indent} />
          ))}
        </div>
      </div>
    </>
  );
}
