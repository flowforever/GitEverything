import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
import { useState } from "react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { copyText } from "@/lib/clipboard";
import { suppressContextMenu } from "@/lib/context-menu";
import { useT } from "@/lib/i18n/runtime";
import { BlameDialog } from "./BlameDialog";
import { historyOid, historyPath } from "./diff-history-request";
import { FileHistoryDialog } from "./FileHistoryDialog";

/**
 * Wraps a file-row list with a right-click menu offering **View file history…**
 * and **Blame…**, plus the two dialogs those items open. One shared component so
 * the commit drill-ins, PR Files pane, and Compare list don't each duplicate the
 * menu + dialog wiring (mirrors ChangesPanel's richer version, minus the
 * staging/discard items those surfaces don't have).
 *
 * The rows must carry `data-path={file.path}`; the capture-phase handler resolves
 * which one was hit before the menu opens. Right-clicking blank space (no
 * `data-path` under the cursor) opens no menu — same as ChangesPanel falling back
 * to its global target, but here there's simply nothing to show.
 *
 * `blameRev` pins Blame at that revision (a commit sha or a branch name): the
 * dialog blames the file *as of* that rev and titles it `@ <rev>`. When it's
 * absent the Blame item is hidden — a worktree blame on these historical surfaces
 * would show the wrong (current) content.
 *
 * Composition: the list's existing scroll-inner container is re-created here via
 * the `render` prop of `ContextMenuTrigger`, so callers hand over the container's
 * props (`className`, `onKeyDown`) and their rows as `children`. That keeps each
 * surface's arrow-key navigation (`onKeyDown`) intact on the same element.
 */
export function FileRowActions({
  repoPath,
  blameRev,
  historyLens = "origin",
  copyPath = false,
  className,
  onKeyDown,
  children,
}: {
  repoPath?: string;
  /** Revision to pin Blame at (commit sha or branch). Omit to hide Blame. */
  blameRev?: string;
  historyLens?: "origin" | "upstream";
  /** Copies the Git path; historical files need not exist in the checkout. */
  copyPath?: boolean;
  /** Passed to the wrapped container element. */
  className?: string;
  /** The list's arrow-key handler — preserved on the container. */
  onKeyDown?: (e: KeyboardEvent) => void;
  /** The file rows (each carrying `data-path`). */
  children: ReactNode;
}) {
  const t = useT();
  // The path under the cursor when the menu opened, or null for blank space.
  const [menuPath, setMenuPath] = useState<string | null>(null);
  const [menuFolder, setMenuFolder] = useState(false);
  const [historyTarget, setHistoryTarget] = useState<{
    repoPath: string;
    path: string;
    kind: "file" | "folder";
    revision: string;
    lens: "origin" | "upstream";
  } | null>(null);
  const [blamePath, setBlamePath] = useState<string | null>(null);

  // Capture phase, so it runs before the menu opens and records the hit row.
  function handleContextMenu(e: MouseEvent) {
    const row = (e.target as HTMLElement).closest(
      "[data-history-folder-path],[data-path]",
    );
    const folder = row?.getAttribute("data-history-folder-path");
    const path = folder ?? row?.getAttribute("data-path");
    setMenuFolder(!!folder);
    if (!historyPath(path)) {
      setMenuPath(null);
      suppressContextMenu(e);
      return;
    }
    setMenuPath(path);
  }

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger
          render={
            <div
              className={className}
              onKeyDown={onKeyDown}
              onContextMenuCapture={handleContextMenu}
            />
          }
        >
          {children}
        </ContextMenuTrigger>
        {menuPath && (
          <ContextMenuContent className="min-w-56">
            {copyPath && (
              <ContextMenuItem
                onClick={() => void copyText(menuPath, t("Path copied"))}
              >
                {t(menuFolder ? "Copy folder path" : "Copy file path")}
              </ContextMenuItem>
            )}
            {repoPath && historyOid(blameRev) && (
              <ContextMenuItem
                onClick={() =>
                  setHistoryTarget({
                    repoPath,
                    path: menuPath,
                    kind: menuFolder ? "folder" : "file",
                    revision: blameRev,
                    lens: historyLens,
                  })
                }
              >
                {t(menuFolder ? "View folder history…" : "View file history…")}
              </ContextMenuItem>
            )}
            {repoPath && blameRev && !menuFolder && (
              <ContextMenuItem onClick={() => setBlamePath(menuPath)}>
                Blame…
              </ContextMenuItem>
            )}
          </ContextMenuContent>
        )}
      </ContextMenu>

      {historyTarget &&
        historyTarget.repoPath === repoPath &&
        historyTarget.revision === blameRev &&
        historyTarget.lens === historyLens && (
          <FileHistoryDialog
            {...historyTarget}
            open
            onOpenChange={(o) => {
              if (!o) setHistoryTarget(null);
            }}
          />
        )}
      {blamePath && repoPath && (
        <BlameDialog
          repoPath={repoPath}
          path={blamePath}
          rev={blameRev}
          lens={historyLens}
          open
          onOpenChange={(o) => {
            if (!o) setBlamePath(null);
          }}
        />
      )}
    </>
  );
}
