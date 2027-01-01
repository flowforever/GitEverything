import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import {
  FileListLayoutToggle,
  FileListScopeIcon,
} from "@/components/file-list-layout-toggle";
import { openedFileFallback, useOpenedFiles } from "@/components/opened-files";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  type PrFileListLayout,
  PrFilesTree,
  type PrTreeFile,
} from "@/features/pulls/PrFilesTree";
import { recordDiagnostic } from "@/lib/diagnostics";
import { gitListFilesAtCommit } from "@/lib/git/api/workingtree";
import { FULL_OID_RE } from "@/lib/git/oid";
import type { DiffStatEntry, PathListingEntry } from "@/lib/git/types";
import { useT } from "@/lib/i18n/runtime";

type CommitRailFile = DiffStatEntry;

export function commitTreeFiles(
  changes: CommitRailFile[],
  snapshot: readonly PathListingEntry[] = [],
): PrTreeFile[] {
  const paths = new Set(changes.map((file) => file.path));
  return [
    ...changes.map((file) => ({
      path: file.path,
      additions: file.added,
      deletions: file.deleted,
      binaryKind: file.binaryKind,
    })),
    ...snapshot.flatMap((file, index) =>
      file.undecodable || !paths.has(file.path)
        ? [
            {
              path: file.path,
              sourceOnly: true as const,
              undecodable: file.undecodable,
              entryId: file.undecodable ? String(index) : undefined,
            },
          ]
        : [],
    ),
  ];
}

export function CommitFilesRail({
  repoPath,
  hash,
  files,
  effectivePath,
  onDiff,
  onSource,
  onHoverPath,
  className,
  available = true,
  embedded = false,
}: {
  repoPath: string;
  hash: string;
  files: CommitRailFile[];
  effectivePath: string | null;
  onDiff: (path: string) => void;
  onSource: (path: string | null) => void;
  onHoverPath?: (path: string) => void;
  className?: string;
  available?: boolean;
  embedded?: boolean;
}) {
  const t = useT();
  const [layout, setLayout] = useState<PrFileListLayout>("tree");
  const scope = JSON.stringify([repoPath, hash]);
  const [allFilesScope, setAllFilesScope] = useState<string | null>(null);
  // A global search can open an unchanged file directly. Reveal the inventory
  // for that selected source without requiring a separate All files click.
  const sourceSelected =
    !!effectivePath && !files.some((file) => file.path === effectivePath);
  const opened = useOpenedFiles(scope, sourceSelected ? effectivePath : null);
  if (sourceSelected && allFilesScope !== scope) setAllFilesScope(scope);
  const allFiles = allFilesScope === scope || sourceSelected;
  const [sourceReveal, setSourceReveal] = useState<{
    scope: string;
    path: string | null;
    id: number;
  }>({ scope, path: null, id: 0 });
  const revealPath = sourceSelected ? effectivePath : null;
  if (sourceReveal.scope !== scope || sourceReveal.path !== revealPath)
    setSourceReveal({ scope, path: revealPath, id: sourceReveal.id + 1 });
  const canList = available && FULL_OID_RE.test(hash);
  const snapshot = useQuery({
    queryKey: ["repo", repoPath, "commit-inventory", hash],
    queryFn: () => gitListFilesAtCommit(repoPath, hash),
    enabled: allFiles && canList,
    networkMode: "always",
    staleTime: Infinity,
    retry: false,
  });
  const showingAll = allFiles && canList;
  const rows = useMemo(
    () => commitTreeFiles(files, showingAll ? snapshot.data : undefined),
    [files, showingAll, snapshot.data],
  );
  const changed = useMemo(
    () => new Set(files.map((file) => file.path)),
    [files],
  );
  const binaryPaths = useMemo(
    () =>
      new Set(files.filter((file) => file.isBinary).map((file) => file.path)),
    [files],
  );
  const allFilesLabel = t("All files");
  return (
    <PrFilesTree
      key={scope}
      embedded={embedded}
      files={rows}
      repoPath={repoPath}
      blameRev={hash}
      effectivePath={effectivePath}
      layout={layout}
      allFiles={showingAll}
      revealRequest={
        sourceReveal.path &&
        sourceReveal.scope === scope &&
        rows.some(
          (file) =>
            file.path === sourceReveal.path &&
            !(file.sourceOnly && file.undecodable),
        )
          ? { path: sourceReveal.path, id: sourceReveal.id }
          : undefined
      }
      binaryPaths={binaryPaths}
      openedFiles={{
        paths: opened.paths,
        current: sourceSelected ? effectivePath : null,
        disabled: !canList,
        onSelect: onSource,
        onClose: (path) => {
          opened.close(path);
          if (sourceSelected && effectivePath === path)
            onSource(openedFileFallback(opened.paths, path));
        },
      }}
      onHoverPath={onHoverPath}
      className={className}
      onSelectPath={(path) => {
        if (changed.has(path)) {
          onSource(null);
          onDiff(path);
        } else if (showingAll) onSource(path);
      }}
      header={(treeActions) => (
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={allFilesLabel}
                  aria-pressed={showingAll}
                  disabled={!canList}
                  onClick={() => {
                    recordDiagnostic(
                      showingAll
                        ? "file_scope_changes_started"
                        : "file_scope_all_started",
                    );
                    onSource(null);
                    setAllFilesScope(showingAll ? null : scope);
                    recordDiagnostic("file_scope_selected");
                  }}
                >
                  <FileListScopeIcon allFiles={showingAll} />
                </Button>
              }
            />
            <TooltipContent>
              {canList
                ? t(showingAll ? "Show changes only" : "Show all files")
                : t("All files requires a local copy of this commit")}
            </TooltipContent>
          </Tooltip>
          <FileListLayoutToggle
            tree={layout === "tree"}
            onToggle={() =>
              setLayout((current) => (current === "tree" ? "flat" : "tree"))
            }
          />
          {treeActions}
        </div>
      )}
      notice={
        showingAll &&
        !snapshot.data &&
        (snapshot.isError ? (
          <div className="flex items-center gap-2 px-2 py-1 text-xs">
            <span role="alert">
              {t("Could not load files at this commit.")}
            </span>
            <Button
              size="xs"
              variant="outline"
              onClick={() => void snapshot.refetch()}
            >
              {t("Retry")}
            </Button>
          </div>
        ) : (
          <p role="status" className="px-2 py-1 text-xs text-muted-foreground">
            {t("Loading repository files…")}
          </p>
        ))
      }
    />
  );
}
