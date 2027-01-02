import {
  CaretDownIcon,
  CaretRightIcon,
  GitBranchIcon,
} from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  FileTreeFileGlyph,
  FileTreeFolderGlyph,
  FileTreeGuides,
  FileTreeName,
  fileTreeMaxDepth,
  fileTreeRowClass,
  fileTreeRowStyle,
} from "@/components/file-tree-row";
import { Button } from "@/components/ui/button";
import { DiffContent } from "@/features/diff/DiffSurfaceLazy";
import { recordDiagnostic } from "@/lib/diagnostics";
import { gitDiffFile } from "@/lib/git/api";
import { repoKeys } from "@/lib/git/queries/core";
import type { FileEntry } from "@/lib/git/types";
import { readViewDiff } from "@/lib/git/whitespace-diff";
import { useT } from "@/lib/i18n/runtime";
import { flattenPathTree, pathBasename } from "@/lib/path-tree";
import { useHideWhitespace } from "@/lib/settings/hide-whitespace";
import { type MrLocalWorktree, readMrLocalStatus } from "./mr-local-worktree";

export function MrLocalWorktreeIndicator({
  worktree,
}: {
  worktree: MrLocalWorktree;
}) {
  const t = useT();
  return (
    <span
      title={worktree.path}
      className="inline-flex min-w-0 items-center gap-1 rounded-md bg-muted/50 px-1.5 py-0.5 text-xs text-muted-foreground"
    >
      <GitBranchIcon aria-hidden className="size-3.5 shrink-0 text-primary" />
      <span className="truncate">{t("Local worktree linked")}</span>
    </span>
  );
}

/** Local rows are never passed into the MR tree's remote review actions. Their
 * path and selection exist in a separate namespace, even for same-name files. */
export function MrLocalChangesTree({
  worktree,
  selected,
  onSelect,
  disabled,
}: {
  worktree: MrLocalWorktree;
  selected: string | null;
  onSelect: (path: string) => void;
  disabled: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(true);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const entries = worktree.status.entries;
  const rows = useMemo(
    () => flattenPathTree(entries, (row) => row.path, collapsed),
    [entries, collapsed],
  );
  const depth = useMemo(() => fileTreeMaxDepth(rows), [rows]);
  if (!entries.length) return null;
  return (
    <section
      aria-label={t("Local Changes")}
      className="min-h-0 min-w-0 shrink-0 pb-1"
    >
      <button
        type="button"
        className="ge-file-tree-heading flex w-full items-center gap-1.5 text-left focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
        aria-expanded={open}
        title={worktree.path}
        onClick={() => {
          recordDiagnostic(
            open
              ? "mr_local_tree_collapse_started"
              : "mr_local_tree_expand_started",
          );
          setOpen(!open);
          recordDiagnostic("mr_local_tree_toggled");
        }}
      >
        {open ? (
          <CaretDownIcon aria-hidden className="size-3 shrink-0" />
        ) : (
          <CaretRightIcon aria-hidden className="size-3 shrink-0" />
        )}
        <span className="min-w-0 flex-1 truncate">
          {t("Local Changes")} ({entries.length})
        </span>
        <GitBranchIcon aria-hidden className="size-3.5 shrink-0 text-primary" />
      </button>
      {open && (
        <div
          className="@container/review-file-tree max-h-[min(14rem,32vh)] overflow-y-auto"
          aria-label={t("Local changed files")}
        >
          {rows.map((row) => {
            const folder = row.kind === "folder";
            const path = folder ? row.path : row.item.path;
            const expanded = folder && !collapsed.has(path);
            const active = !folder && selected === path;
            return (
              <button
                type="button"
                key={`${folder ? "folder" : "file"}:${path}`}
                className={fileTreeRowClass(active)}
                style={fileTreeRowStyle(row.depth, depth)}
                title={path}
                aria-label={
                  folder
                    ? `${row.label} (${row.fileCount})`
                    : `${t("Local change")}: ${path}`
                }
                aria-expanded={folder ? expanded : undefined}
                aria-current={active ? "true" : undefined}
                disabled={!folder && disabled}
                onClick={() => {
                  if (folder) {
                    recordDiagnostic(
                      expanded
                        ? "mr_local_tree_collapse_started"
                        : "mr_local_tree_expand_started",
                    );
                    setCollapsed((old) => {
                      const next = new Set(old);
                      if (expanded) next.add(path);
                      else next.delete(path);
                      return next;
                    });
                    recordDiagnostic("mr_local_tree_toggled");
                  } else onSelect(path);
                }}
              >
                <FileTreeGuides depth={row.depth} maxDepth={depth} />
                {folder ? (
                  <>
                    <FileTreeFolderGlyph expanded={expanded} />
                    <FileTreeName label={row.label} />
                  </>
                ) : (
                  <>
                    <FileTreeFileGlyph path={path} tree />
                    <FileTreeName label={pathBasename(path)} />
                    <span className="shrink-0 text-2xs text-muted-foreground">
                      {row.item.staged && "S"}
                      {row.item.unstaged && "W"}
                    </span>
                  </>
                )}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

function availableSide(entry: FileEntry, side: "staged" | "unstaged") {
  return side === "staged" ? Boolean(entry.staged) : Boolean(entry.unstaged);
}

/** Local changes are displayed as staged or unstaged diffs. There are no MR
 * anchor/line widgets, review callbacks, or staging mutations in this surface.
 * No repoPath or anchorCommit is given to DiffContent: binary and whole-file
 * reads would require independently verified index/worktree-side provenance. */
export function MrLocalFileDiff({
  worktree,
  entry,
  onClose,
}: {
  worktree: MrLocalWorktree;
  entry: FileEntry;
  onClose: () => void;
}) {
  const t = useT();
  const [preferred, setPreferred] = useState<"staged" | "unstaged">("unstaged");
  const side = availableSide(entry, preferred)
    ? preferred
    : preferred === "staged"
      ? "unstaged"
      : "staged";
  const hide = useHideWhitespace();
  const untracked = side === "unstaged" && entry.unstaged === "untracked";
  const scope = JSON.stringify([
    worktree.path,
    worktree.status.branch.oid,
    worktree.source,
    entry.path,
    side,
    untracked,
  ]);
  const modeScope = JSON.stringify([scope, hide]);
  const file = useQuery({
    queryKey: [
      ...repoKeys.diff(worktree.path, entry.path, side === "staged"),
      "mr-local-diff",
      scope,
      hide,
    ],
    queryFn: async () => {
      // A checkout can disappear or change branches while a diff is requested.
      // Refuse the answer unless the verified status belongs to this exact head.
      const verify = async () => {
        const status = await readMrLocalStatus(worktree.source, worktree.path);
        if (
          !status ||
          status.branch.oid !== worktree.status.branch.oid ||
          !status.entries.some(
            (row) =>
              row.path === entry.path &&
              availableSide(row, side) &&
              (side !== "unstaged" ||
                (row.unstaged === "untracked") === untracked),
          )
        )
          throw new Error("Local file or worktree changed.");
      };
      await verify();
      const diff = await readViewDiff(hide, (iw) =>
        gitDiffFile(
          worktree.path,
          entry.path,
          side === "staged",
          untracked,
          iw,
        ),
      );
      await verify();
      return diff;
    },
    networkMode: "always",
    retry: false,
    refetchInterval: (query) => (query.state.status === "error" ? false : 5000),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: "always",
  });
  const last = useRef({ scope: "", outcome: "" });
  const status = file.isError ? "error" : file.isSuccess ? "success" : "";
  useEffect(() => {
    if (last.current.scope !== modeScope) {
      last.current = { scope: modeScope, outcome: "" };
      recordDiagnostic("mr_local_diff_started");
    }
    if (status && status !== last.current.outcome) {
      last.current.outcome = status;
      recordDiagnostic(
        status === "success" ? "mr_local_diff_loaded" : "mr_local_diff_failed",
      );
    }
  }, [modeScope, status]);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-mr-local-diff="">
      <div
        data-review-file-header
        className="review-workbench-file-controls flex min-w-0 shrink-0 items-center gap-2 px-2.5"
      >
        <span className="shrink-0 rounded-md bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary">
          {t("Local Changes")}
        </span>
        <span className="min-w-0 flex-1" aria-hidden />
        <div
          role="group"
          aria-label={t("Local diff side")}
          className="flex shrink-0 gap-0.5"
        >
          {(["staged", "unstaged"] as const).map((kind) => (
            <Button
              key={kind}
              size="xs"
              variant={side === kind ? "secondary" : "ghost"}
              aria-pressed={side === kind}
              disabled={!availableSide(entry, kind)}
              onClick={() => {
                if (kind === side) return;
                recordDiagnostic("mr_local_diff_side_started");
                setPreferred(kind);
                recordDiagnostic("mr_local_diff_side_selected");
              }}
            >
              {kind === "staged" ? t("Staged") : t("Unstaged")}
            </Button>
          ))}
        </div>
        <Button size="xs" variant="ghost" onClick={onClose}>
          {t("Back to MR changes")}
        </Button>
      </div>
      <div className="review-workbench-code min-h-0 min-w-0 flex-1 overflow-auto">
        <DiffContent
          key={scope}
          filePath={entry.path}
          repoPath={worktree.path}
          presentationScope={JSON.stringify(["worktree", worktree.path])}
          historyRevision={worktree.status.branch.oid}
          contentRevs={
            untracked
              ? { newRev: null }
              : side === "staged"
                ? { oldRev: worktree.status.branch.oid ?? "HEAD", newRev: ":0" }
                : { oldRev: ":0", newRev: null }
          }
          data={file.isError ? undefined : file.data}
          isPending={file.isPending}
          isError={file.isError}
          isFetching={file.isFetching}
          onRetry={() => void file.refetch()}
          whitespaceControl
        />
      </div>
    </div>
  );
}
