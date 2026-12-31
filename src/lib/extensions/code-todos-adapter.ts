import { useMemo } from "react";
import { DEFAULT_MARKERS, TODO_SCAN_CAP } from "@/features/code-todos/markers";
import {
  useBlame,
  useFileText,
  useTodoScan,
  useTodoScanInvalidate,
} from "@/lib/git/queries";

/** Internal, trusted built-in. This registry does not admit manifest code,
 * arbitrary search expressions, filesystem paths or native IPC commands. The
 * Core still owns the current checkout and the list-selected file identity. */
export const CODE_TODOS_ID = "ge.code-todos" as const;
export const CODE_TODOS_CONTRIBUTION = Object.freeze({
  id: CODE_TODOS_ID,
  authority: "host-read-only-current-checkout-comments" as const,
  contributes: Object.freeze([
    "repo.codeTodos.list",
    "repo.codeTodos.detail",
  ] as const),
  markers: Object.freeze([...DEFAULT_MARKERS]),
  maxHits: TODO_SCAN_CAP,
});

export const hostCodeTodos = Object.freeze({
  resolve(id: string) {
    if (id !== CODE_TODOS_ID)
      throw new Error("Unsupported host Code TODO contribution");
    return CODE_TODOS_CONTRIBUTION;
  },
  markers(enabled: ReadonlySet<string>) {
    // Built-in markers only; stable canonical order regardless of chip order.
    return CODE_TODOS_CONTRIBUTION.markers.filter((marker) =>
      enabled.has(marker),
    );
  },
});

/** The existing Core cache, scan cap and active-tab gate are the authority.
 * Discovery does not run a scan, and an empty set never triggers a scan or
 * an explicit refetch through the contribution's rescan operation. */
export function useCodeTodosContribution(
  repoPath: string,
  enabledMarkers: ReadonlySet<string>,
  active: boolean,
) {
  const provider = hostCodeTodos.resolve(CODE_TODOS_ID);
  const markers = useMemo(
    () => hostCodeTodos.markers(enabledMarkers),
    [enabledMarkers],
  );
  const noMarkers = markers.length === 0;
  const enabled = active && !noMarkers;
  const scan = useTodoScan(repoPath, markers, provider.maxHits, enabled);
  const rescan = () => {
    if (enabled && repoPath) return scan.refetch();
  };
  return { markers, noMarkers, scan, rescan };
}

/** Detail is mounted only for the host's selected item. Keep the original
 * blame-at-worktree query and only fall back to raw file text when no blame
 * data loaded and blame failed. A failed refresh with cached attribution
 * must not silently replace it with a new disk read. */
export function useCodeTodoDetailContribution(repoPath: string, path: string) {
  hostCodeTodos.resolve(CODE_TODOS_ID);
  const blame = useBlame(repoPath, path);
  const untracked = blame.isError && blame.data === undefined;
  const fileText = useFileText(repoPath, path, untracked);
  const rescan = useTodoScanInvalidate(repoPath);
  return { blame, untracked, fileText, rescan };
}
