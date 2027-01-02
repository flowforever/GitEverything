import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import { defaultRangeExtractor, useVirtualizer } from "@tanstack/react-virtual";
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { DetailRail } from "@/components/detail-rail";
import { DiffStatSlot } from "@/components/diff-stat";
import {
  FileTreeChangedCount,
  FileTreeDirectoryActions,
  FileTreeFileGlyph,
  FileTreeFolderGlyph,
  FileTreeGuides,
  FileTreeName,
  fileTreeMaxDepth,
  fileTreeRowClass,
  fileTreeRowStyle,
} from "@/components/file-tree-row";
import type { OpenedFilesModel } from "@/components/opened-files";
import { usePanelActive } from "@/components/panel-portal";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { FileRowActions } from "@/features/history/FileRowActions";
import { copyText } from "@/lib/clipboard";
import { recordDiagnostic } from "@/lib/diagnostics";
import type { BinaryKind } from "@/lib/git/types";
import { hasChordModifier } from "@/lib/hotkeys/binding";
import { useHotkeyAction } from "@/lib/hotkeys/hotkeys";
import { useT } from "@/lib/i18n/runtime";
import { listKeyboardNav } from "@/lib/list-keyboard-nav";
import {
  changedAncestorCounts,
  flattenPathTree,
  type PathTreeFolderRow,
  type PathTreeRow,
  pathBasename,
} from "@/lib/path-tree";
import { cn } from "@/lib/utils";

export type PrTreeFile =
  | {
      path: string;
      additions: number;
      deletions: number;
      binaryKind?: BinaryKind | null;
      statsUnknown?: boolean;
      sourceOnly?: false;
    }
  | { path: string; sourceOnly: true; undecodable?: boolean; entryId?: string };
type PrFile = PrTreeFile;
type FileTreeRow = PathTreeRow<PrFile>;
export type PrFileListLayout = "flat" | "tree";
type FolderState = {
  allFiles: boolean;
  defaultCollapsed: boolean;
  expanded: ReadonlyMap<string, boolean>;
};

function folderExpanded(state: FolderState, path: string): boolean {
  return state.expanded.get(path) ?? !state.defaultCollapsed;
}

function visibleTreeRows(
  rows: FileTreeRow[],
  folders: FolderState,
): FileTreeRow[] {
  const visible: FileTreeRow[] = [];
  let closedDepth = Number.POSITIVE_INFINITY;
  for (const row of rows) {
    if (row.depth > closedDepth) continue;
    closedDepth = Number.POSITIVE_INFINITY;
    visible.push(row);
    if (row.kind === "folder" && !folderExpanded(folders, row.path))
      closedDepth = row.depth;
  }
  return visible;
}

function rowKey(row: FileTreeRow): string {
  if (row.kind === "folder") return `folder:${row.path}`;
  return row.item.sourceOnly && row.item.undecodable
    ? `unreadable:${row.item.entryId ?? row.item.path}`
    : `file:${row.item.path}`;
}

/** The changed-file rail keeps directory state while its sidebar is collapsed. */
export function PrFilesTree({
  files,
  binaryPaths,
  effectivePath,
  onSelectPath,
  onHoverPath,
  className,
  repoPath,
  blameRev,
  historyLens,
  header,
  notice,
  allFiles = false,
  layout = "tree",
  sourceLabel = "Unchanged",
  revealRequest,
  defaultWidth,
  openedFiles,
  extraSections,
  embedded = false,
  aiFindingCounts,
}: {
  aiFindingCounts?: ReadonlyMap<
    string,
    { count: number; severity: "high" | "medium" | "low" }
  >;
  files: PrFile[];
  binaryPaths?: ReadonlySet<string>;
  effectivePath: string | null;
  onSelectPath: (path: string) => void;
  onHoverPath?: (path: string) => void;
  className?: string;
  repoPath?: string;
  blameRev?: string;
  historyLens?: "origin" | "upstream";
  header?: ReactNode | ((treeActions: ReactNode) => ReactNode);
  notice?: ReactNode;
  allFiles?: boolean;
  layout?: PrFileListLayout;
  sourceLabel?: string;
  revealRequest?: { path: string; id: number };
  defaultWidth?: number;
  openedFiles?: OpenedFilesModel;
  extraSections?: ReactNode;
  embedded?: boolean;
}) {
  const t = useT();
  const [filter, setFilter] = useState("");
  const query = filter.trim().toLowerCase();
  const [searchFolders, setSearchFolders] = useState<FolderState>(() => ({
    allFiles,
    defaultCollapsed: false,
    expanded: new Map(),
  }));
  const [folders, setFolders] = useState<FolderState>(() => ({
    allFiles,
    defaultCollapsed: allFiles,
    expanded: new Map(),
  }));
  const [cursor, setCursor] = useState<{
    selectedPath: string | null;
    key: string;
  } | null>(null);
  const treeRef = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<string | null>(null);
  const lastRevealId = useRef<number | undefined>(undefined);
  const pendingReveal = useRef<{
    key: string;
    allFiles: boolean;
  } | null>(null);
  if (folders.allFiles !== allFiles) {
    setFolders({ allFiles, defaultCollapsed: true, expanded: new Map() });
    setCursor(null);
    setFilter("");
    setSearchFolders({
      allFiles,
      defaultCollapsed: false,
      expanded: new Map(),
    });
  }
  // Compaction stays independent of expansion so each child folder keeps its
  // own expansion choice when its parent opens.
  const allRows = useMemo(
    () => flattenPathTree(files, (file) => file.path, new Set<string>()),
    [files],
  );
  const matchingFiles = useMemo(
    () =>
      query
        ? files.filter((file) => file.path.toLowerCase().includes(query))
        : files,
    [files, query],
  );
  const matchingRows = useMemo(
    () =>
      query
        ? flattenPathTree(matchingFiles, (file) => file.path, new Set<string>())
        : allRows,
    [matchingFiles, query, allRows],
  );
  const shownFolders = query ? searchFolders : folders;
  const maxDepth = useMemo(
    () => fileTreeMaxDepth(matchingRows),
    [matchingRows],
  );
  const changedCount = files.filter((file) => !file.sourceOnly).length;
  const currentIndex = files.findIndex((file) => file.path === effectivePath);
  function changeFilter(next: string) {
    const wasFiltered = Boolean(query);
    const isFiltered = Boolean(next.trim());
    if (!wasFiltered && isFiltered) {
      recordDiagnostic("file_tree_filter_started");
      setSearchFolders({
        allFiles,
        defaultCollapsed: false,
        expanded: new Map(),
      });
    } else if (wasFiltered && !isFiltered) {
      recordDiagnostic("file_tree_filter_cleared");
    }
    setFilter(next);
    if (!wasFiltered && isFiltered)
      recordDiagnostic("file_tree_filter_applied");
  }

  const statStyle = useMemo(
    () => reviewFileStatStyle(files, binaryPaths),
    [files, binaryPaths],
  );
  const rows = useMemo(
    () =>
      layout === "tree"
        ? visibleTreeRows(matchingRows, shownFolders)
        : matchingRows.flatMap((row) =>
            row.kind === "leaf" ? [{ ...row, depth: 0 }] : [],
          ),
    [matchingRows, shownFolders, layout],
  );
  const changedFolders = useMemo(
    () =>
      changedAncestorCounts(
        allFiles
          ? files.filter((file) => !file.sourceOnly).map((file) => file.path)
          : [],
      ),
    [allFiles, files],
  );
  const activeKey =
    cursor?.selectedPath === effectivePath &&
    (layout === "tree" || !cursor.key.startsWith("folder:"))
      ? cursor.key
      : effectivePath !== null
        ? `file:${effectivePath}`
        : null;
  const activeIndex = rows.findIndex((row) => rowKey(row) === activeKey);
  const focusIndex = activeIndex === -1 ? 0 : activeIndex;
  const virtual = rows.length > 200;

  const findRevealTarget = useCallback(
    (path: string) =>
      allRows.find(
        (row) =>
          row.kind === "leaf" &&
          row.item.path === path &&
          !(row.item.sourceOnly && row.item.undecodable),
      ),
    [allRows],
  );
  const revealPath = useCallback(
    (path: string) => {
      pendingReveal.current = null;
      pendingFocus.current = null;
      const target = findRevealTarget(path);
      if (!target) return;
      if (query) {
        setFilter("");
        recordDiagnostic("file_tree_filter_cleared");
      }
      if (layout === "tree") {
        setFolders((previous) => {
          const expanded = new Map(previous.expanded);
          for (
            let separator = path.indexOf("/");
            separator !== -1;
            separator = path.indexOf("/", separator + 1)
          )
            expanded.set(path.slice(0, separator), true);
          return { ...previous, expanded };
        });
      }
      const key = rowKey(target);
      pendingReveal.current = { key, allFiles };
      setCursor({ selectedPath: effectivePath, key });
    },
    [allFiles, effectivePath, findRevealTarget, layout, query],
  );

  useLayoutEffect(() => {
    if (!revealRequest || Object.is(lastRevealId.current, revealRequest.id))
      return;
    lastRevealId.current = revealRequest.id;
    revealPath(revealRequest.path);
  }, [revealPath, revealRequest]);

  function rememberCursor(row: FileTreeRow) {
    setCursor({ selectedPath: effectivePath, key: rowKey(row) });
  }

  function activate(row: FileTreeRow) {
    pendingReveal.current = null;
    rememberCursor(row);
    if (row.kind === "leaf" && !(row.item.sourceOnly && row.item.undecodable))
      onSelectPath(row.item.path);
  }

  function focusRow(row: FileTreeRow) {
    activate(row);
    pendingFocus.current = rowKey(row);
  }

  function toggleFolder(row: PathTreeFolderRow) {
    pendingReveal.current = null;
    (query ? setSearchFolders : setFolders)((previous) => {
      const expanded = new Map(previous.expanded);
      expanded.set(row.path, !folderExpanded(previous, row.path));
      return { ...previous, expanded };
    });
    // A click may leave focus on a hidden child, so every toggle lands focus on
    // its folder after the new visible rows commit.
    const key = rowKey(row);
    setCursor({ selectedPath: effectivePath, key });
    pendingFocus.current = key;
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: cursor commits mount a virtual row before pending focus lands.
  useLayoutEffect(() => {
    const key = pendingFocus.current;
    if (key === null) return;
    pendingFocus.current = null;
    if (!rows.some((row) => rowKey(row) === key)) return;
    const element = treeRef.current?.querySelector<HTMLElement>(
      `[data-file-tree-key="${CSS.escape(key)}"]`,
    );
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [rows, cursor]);

  const revealPending = useCallback(() => {
    const request = pendingReveal.current;
    if (request === null) return;
    if (request.allFiles !== allFiles) {
      pendingReveal.current = null;
      return;
    }
    if (
      cursor?.key !== request.key ||
      !rows.some((row) => rowKey(row) === request.key)
    )
      return;
    const element = treeRef.current?.querySelector<HTMLElement>(
      `[data-file-tree-key="${CSS.escape(request.key)}"]`,
    );
    if (!element) return;
    pendingReveal.current = null;
    element.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [allFiles, rows, cursor]);

  useLayoutEffect(() => {
    if (!virtual) revealPending();
  }, [virtual, revealPending]);

  const onListKeyDown = listKeyboardNav({
    items: rows,
    activeIndex,
    onActivate: focusRow,
    rowKey,
    rowAttr: "data-file-tree-key",
  });

  function onKeyDown(event: KeyboardEvent) {
    if (event.defaultPrevented) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      if (layout === "flat" || hasChordModifier(event)) return;
      const row = rows[focusIndex];
      if (!row) return;
      event.preventDefault();
      if (event.key === "ArrowRight") {
        if (row.kind !== "folder") return;
        if (!folderExpanded(shownFolders, row.path)) toggleFolder(row);
        else {
          const child = rows[focusIndex + 1];
          if (child && child.depth > row.depth) focusRow(child);
        }
      } else if (
        row.kind === "folder" &&
        folderExpanded(shownFolders, row.path)
      ) {
        toggleFolder(row);
      } else {
        for (let index = focusIndex - 1; index >= 0; index--) {
          if (rows[index].depth < row.depth) {
            focusRow(rows[index]);
            break;
          }
        }
      }
      return;
    }
    if (event.key === "Home" || event.key === "End") {
      if (hasChordModifier(event)) return;
      const row = rows[event.key === "Home" ? 0 : rows.length - 1];
      if (row) {
        event.preventDefault();
        focusRow(row);
      }
      return;
    }
    onListKeyDown(event);
  }

  function renderRow(row: FileTreeRow, index: number, style?: CSSProperties) {
    const unreadable =
      row.kind === "leaf" && row.item.sourceOnly && row.item.undecodable;
    const selected =
      !unreadable && row.kind === "leaf" && row.item.path === effectivePath;
    const expanded =
      row.kind === "folder" && folderExpanded(shownFolders, row.path);
    const folderChanges =
      row.kind === "folder" ? (changedFolders.get(row.path) ?? 0) : 0;
    const label =
      row.kind === "folder"
        ? row.label
        : layout === "flat"
          ? row.item.path
          : pathBasename(row.item.path);
    return (
      <Tooltip key={rowKey(row)}>
        <TooltipTrigger
          render={
            <button
              type="button"
              role="treeitem"
              aria-level={row.depth + 1}
              aria-expanded={row.kind === "folder" ? expanded : undefined}
              aria-selected={selected}
              aria-current={selected || undefined}
              aria-disabled={unreadable || undefined}
              aria-label={row.kind === "folder" ? row.label : undefined}
              aria-description={
                folderChanges > 0
                  ? `${t("Changed files")}: ${folderChanges}`
                  : undefined
              }
              data-file-tree-key={rowKey(row)}
              data-history-folder-path={
                row.kind === "folder" ? row.path : undefined
              }
              data-path={
                row.kind === "leaf" && !unreadable ? row.item.path : undefined
              }
              tabIndex={index === focusIndex ? 0 : -1}
              className={fileTreeRowClass(selected)}
              style={{ ...fileTreeRowStyle(row.depth, maxDepth), ...style }}
              onFocus={() => rememberCursor(row)}
              onMouseEnter={
                row.kind === "leaf" && !row.item.sourceOnly && onHoverPath
                  ? () => onHoverPath(row.item.path)
                  : undefined
              }
              onClick={() =>
                row.kind === "folder" ? toggleFolder(row) : activate(row)
              }
            >
              <FileTreeGuides depth={row.depth} maxDepth={maxDepth} />
              {row.kind === "folder" ? (
                <>
                  <FileTreeFolderGlyph expanded={expanded} />
                  <FileTreeName
                    label={label}
                    className={cn(
                      "font-medium",
                      folderChanges > 0 && "text-primary",
                    )}
                  />
                  <FileTreeChangedCount count={folderChanges} />
                </>
              ) : (
                <>
                  <FileTreeFileGlyph
                    path={row.item.path}
                    tree={layout === "tree"}
                  />
                  <span className="sr-only">
                    {layout === "tree"
                      ? row.item.path.slice(
                          0,
                          row.item.path.lastIndexOf("/") + 1,
                        )
                      : null}
                    <span>{label}</span>
                  </span>
                  <FileTreeName label={label} />
                  {(aiFindingCounts?.get(row.item.path)?.count ?? 0) > 0 && (
                    <span
                      className="review-finding-badge shrink-0"
                      data-review-severity={
                        aiFindingCounts?.get(row.item.path)?.severity
                      }
                      aria-label={
                        (aiFindingCounts?.get(row.item.path)?.count ?? 0) +
                        " AI findings"
                      }
                    >
                      {aiFindingCounts?.get(row.item.path)?.count}
                    </span>
                  )}
                  <PrFileStatus
                    file={row.item}
                    isBinary={binaryPaths?.has(row.item.path) ?? false}
                    sourceLabel={sourceLabel}
                    statStyle={statStyle}
                  />
                </>
              )}
            </button>
          }
        />
        <TooltipContent
          role="tooltip"
          side="right"
          align="start"
          className="max-w-sm rounded-md [overflow-wrap:anywhere]"
        >
          {row.kind === "folder" ? row.path : row.item.path}
        </TooltipContent>
      </Tooltip>
    );
  }

  const tree = virtual ? (
    <VirtualPrTreeRows
      rows={rows}
      focusIndex={focusIndex}
      treeRef={treeRef}
      onKeyDown={onKeyDown}
      renderRow={renderRow}
      onLayoutReady={revealPending}
    />
  ) : (
    <div
      ref={treeRef}
      className="@container/review-file-tree w-full min-w-0 py-1"
      onKeyDown={onKeyDown}
    >
      {rows.map((row, index) => renderRow(row, index))}
    </div>
  );
  const content = (
    <FileRowActions
      key={JSON.stringify([repoPath, blameRev, historyLens, allFiles])}
      repoPath={repoPath}
      blameRev={blameRev}
      historyLens={historyLens}
      copyPath
      className={virtual ? "flex min-h-0 flex-1 flex-col" : undefined}
    >
      {tree}
    </FileRowActions>
  );

  const hasFolders = matchingRows.some((row) => row.kind === "folder");
  const canCollapse = rows.some(
    (row) => row.kind === "folder" && folderExpanded(shownFolders, row.path),
  );
  const toggleDirectories = () => {
    pendingReveal.current = null;
    pendingFocus.current = null;
    (query ? setSearchFolders : setFolders)({
      allFiles,
      defaultCollapsed: canCollapse,
      expanded: new Map(),
    });
  };
  const panelActive = usePanelActive();
  const canReveal = !!effectivePath && !!findRevealTarget(effectivePath);
  useHotkeyAction(
    "focus-file-tree",
    () => {
      treeRef.current
        ?.querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]')
        ?.focus({ preventScroll: true });
    },
    panelActive && rows.length > 0,
  );
  useHotkeyAction(
    "toggle-file-directories",
    toggleDirectories,
    panelActive && layout === "tree" && hasFolders,
  );
  useHotkeyAction(
    "reveal-current-file",
    () => {
      if (effectivePath) revealPath(effectivePath);
    },
    panelActive && canReveal,
  );
  useHotkeyAction(
    "copy-current-file-path",
    () => {
      if (effectivePath) void copyText(effectivePath, "Path copied");
    },
    panelActive && !!effectivePath,
  );
  const actions = (
    <FileTreeDirectoryActions
      tree={layout === "tree"}
      hasFolders={hasFolders}
      canCollapse={canCollapse}
      onToggle={toggleDirectories}
      canReveal={canReveal}
      onReveal={() => {
        if (effectivePath) revealPath(effectivePath);
      }}
    />
  );

  return (
    <DetailRail
      ariaLabel={allFiles ? "All files" : "Changed files"}
      role="tree"
      className={cn("min-w-0", className)}
      defaultWidth={defaultWidth}
      openedFiles={openedFiles}
      extraSections={extraSections}
      embedded={embedded}
      flyoutScope={JSON.stringify([repoPath, blameRev])}
      header={typeof header === "function" ? header(actions) : header}
      headerClassName="flex-1 pl-0"
      beforeList={
        <div className="ge-file-tree-filter">
          <div className="ge-file-tree-filter-field relative">
            <MagnifyingGlassIcon
              className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              aria-label={t("Filter files by path")}
              placeholder={t("Filter files by path")}
              value={filter}
              onChange={(event) => changeFilter(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape" && filter) {
                  event.preventDefault();
                  event.stopPropagation();
                  changeFilter("");
                }
              }}
              className="ge-file-tree-filter-input pl-7"
            />
          </div>
        </div>
      }
      beforeTree={
        <div className="ge-file-tree-filter">
          <div className="ge-file-tree-heading">
            <span>
              {allFiles ? t("All files") : t("Changes")} (
              {allFiles ? files.length : changedCount})
            </span>
            {query && (
              <span className="font-normal text-muted-foreground">
                {matchingFiles.length} / {files.length}
              </span>
            )}
          </div>
        </div>
      }
      afterList={
        <div className="ge-file-tree-footer">
          <span>
            {changedCount} {t("Changed files").toLowerCase()}
          </span>
          {currentIndex >= 0 && (
            <span>
              {currentIndex + 1} / {files.length}
            </span>
          )}
        </div>
      }
    >
      {notice}
      {virtual ? (
        content
      ) : (
        <ScrollArea className="min-h-0 min-w-0 flex-1 overflow-hidden">
          {content}
        </ScrollArea>
      )}
    </DetailRail>
  );
}

function PrFileStatus({
  file,
  isBinary,
  sourceLabel,
  statStyle,
}: {
  file: PrTreeFile;
  isBinary: boolean;
  sourceLabel: string;
  statStyle: CSSProperties;
}) {
  const t = useT();
  return (
    <span
      data-file-tree-status
      className="shrink-0 text-right tabular-nums"
      style={statStyle}
    >
      {file.sourceOnly && (
        <span className="sr-only">
          {file.undecodable ? "Unreadable name" : sourceLabel}
        </span>
      )}
      {!file.sourceOnly && file.statsUnknown && !isBinary ? (
        <span
          aria-label={t("Diff line counts unavailable")}
          className="text-muted-foreground"
        >
          —
        </span>
      ) : (
        <DiffStatSlot
          stat={
            file.sourceOnly
              ? undefined
              : {
                  added: file.additions,
                  deleted: file.deletions,
                  isBinary,
                  binaryKind: file.binaryKind,
                }
          }
          format={reviewFileCount}
          className={cn(
            "w-full min-w-0 text-right",
            !file.sourceOnly &&
              !isBinary &&
              "grid grid-cols-[var(--review-stat-added)_var(--review-stat-deleted)] gap-x-1",
          )}
        />
      )}
    </span>
  );
}

const compactFileCount = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 1,
});

function reviewFileCount(count: number) {
  return count < 10000 ? String(count) : compactFileCount.format(count);
}

function reviewFileStatStyle(
  files: PrTreeFile[],
  binaryPaths?: ReadonlySet<string>,
): CSSProperties {
  let added = 3;
  let deleted = 3;
  for (const file of files) {
    if (file.sourceOnly || file.statsUnknown || binaryPaths?.has(file.path))
      continue;
    // One extra character for the sign; the entire list shares column widths.
    added = Math.max(added, reviewFileCount(file.additions).length + 1);
    deleted = Math.max(deleted, reviewFileCount(file.deletions).length + 1);
  }
  return {
    width: `calc(${added + deleted}ch + 0.25rem)`,
    "--review-stat-added": `${added}ch`,
    "--review-stat-deleted": `${deleted}ch`,
  } as CSSProperties;
}

/** Large repository trees keep only the viewport and roving tab stop mounted. */
function VirtualPrTreeRows({
  rows,
  focusIndex,
  treeRef,
  onKeyDown,
  renderRow,
  onLayoutReady,
}: {
  rows: FileTreeRow[];
  focusIndex: number;
  treeRef: RefObject<HTMLDivElement | null>;
  onKeyDown: (event: KeyboardEvent) => void;
  renderRow: (
    row: FileTreeRow,
    index: number,
    style?: CSSProperties,
  ) => ReactNode;
  onLayoutReady: () => void;
}) {
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
  const getItemKey = useCallback(
    (index: number) => rowKey(rows[index]),
    [rows],
  );
  const rangeExtractor = useCallback(
    (range: Parameters<typeof defaultRangeExtractor>[0]) =>
      [...new Set([...defaultRangeExtractor(range), focusIndex])].sort(
        (a, b) => a - b,
      ),
    [focusIndex],
  );
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollEl,
    getItemKey,
    estimateSize: () => 28,
    rangeExtractor,
    overscan: 8,
  });
  // Attaching a virtualizer writes its initial scroll offset. Reveal only
  // after that write, retrying later commits if its pinned row is not mounted.
  useLayoutEffect(() => {
    if (scrollEl && virtualizer.scrollElement === scrollEl) onLayoutReady();
  });
  return (
    <div
      ref={setScrollEl}
      data-review-file-tree-viewport
      className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto"
    >
      <div
        ref={treeRef}
        className="@container/review-file-tree relative w-full min-w-0"
        style={{ height: virtualizer.getTotalSize() }}
        onKeyDown={onKeyDown}
      >
        {virtualizer.getVirtualItems().map((item) =>
          renderRow(rows[item.index], item.index, {
            position: "absolute",
            top: 0,
            left: 0,
            height: 28,
            transform: `translateY(${item.start}px)`,
          }),
        )}
      </div>
    </div>
  );
}
