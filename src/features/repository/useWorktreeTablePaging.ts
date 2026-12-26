import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useLayoutEffect,
  useRef,
} from "react";
import { recordDiagnostic } from "@/lib/diagnostics";

export const WORKTREE_PAGE_SIZE = 8;
const PREFETCH_PX = 48;

/** One batch per rendered limit. The scroll viewport is retained across refreshes;
 * short initial lists fill taller windows without requiring a scroll gesture. */
export function useWorktreeTablePaging({
  limit,
  total,
  setLimit,
  global = false,
}: {
  limit: number;
  total: number;
  setLimit: Dispatch<SetStateAction<number>>;
  global?: boolean;
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const requested = useRef<number | null>(null);
  const loadNearBottom = useCallback(() => {
    const pane = viewportRef.current;
    if (
      !pane ||
      pane.clientHeight <= 0 ||
      limit >= total ||
      requested.current === limit ||
      pane.scrollHeight - pane.scrollTop - pane.clientHeight > PREFETCH_PX
    )
      return;
    requested.current = limit;
    recordDiagnostic(
      global ? "all_worktrees_more_shown" : "repo_worktrees_more_shown",
    );
    setLimit((current) =>
      current === limit
        ? Math.min(total, current + WORKTREE_PAGE_SIZE)
        : current,
    );
  }, [global, limit, total, setLimit]);

  useLayoutEffect(() => {
    if (requested.current !== limit) requested.current = null;
    loadNearBottom();
    const pane = viewportRef.current;
    if (!pane || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(loadNearBottom);
    observer.observe(pane);
    return () => observer.disconnect();
  }, [limit, loadNearBottom]);

  const reset = () => {
    requested.current = null;
    if (viewportRef.current) viewportRef.current.scrollTop = 0;
    setLimit(WORKTREE_PAGE_SIZE);
  };
  return { viewportRef, loadNearBottom, reset };
}
