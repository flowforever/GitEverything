import { ScrollArea as Primitive } from "@base-ui/react/scroll-area";
import type { ReactNode, Ref } from "react";
import { ScrollBar } from "@/components/ui/scroll-area";

/** The painted panel never scrolls. Both axes, sticky heading, paging and
 * keyboard focus share a single viewport with quiet, draggable edge tracks. */
export function WorktreeTableViewport({
  viewportRef,
  onScroll,
  label,
  children,
}: {
  viewportRef: Ref<HTMLDivElement>;
  onScroll: () => void;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="ge-worktrees-table min-h-0 min-w-0 flex-1">
      <Primitive.Root className="ge-worktrees-scroll-root">
        <Primitive.Viewport
          ref={viewportRef}
          onScroll={onScroll}
          data-worktree-table-scroll=""
          role="region"
          aria-label={label}
          className="ge-worktrees-scroll-viewport"
        >
          {children}
        </Primitive.Viewport>
        <ScrollBar />
        <ScrollBar orientation="horizontal" />
        <Primitive.Corner />
      </Primitive.Root>
    </div>
  );
}
