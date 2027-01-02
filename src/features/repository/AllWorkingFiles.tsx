import { EyeSlashIcon, MinusIcon, PlusIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  type ReactNode,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { Input } from "@/components/ui/input";
import { AgentFileMark } from "@/features/agent-progress/ActivityIndicators";
import type { FileActivityMark } from "@/features/agent-progress/activity";
import { copyText } from "@/lib/clipboard";
import { suppressContextMenu } from "@/lib/context-menu";
import { recordDiagnostic } from "@/lib/diagnostics";
import {
  openWithDefault,
  openWithProgram,
  pathKind,
  revealInExplorer,
} from "@/lib/git/api";
import { gitListTracked, gitListUntracked } from "@/lib/git/api/workingtree";
import { repoKeys } from "@/lib/git/queries";
import { pathHasReservedComponent } from "@/lib/git/reserved-device-name";
import type { DiffStatEntry, FileEntry } from "@/lib/git/types";
import { isWindows } from "@/lib/hotkeys/binding";
import { useT } from "@/lib/i18n/runtime";
import { listKeyboardNav } from "@/lib/list-keyboard-nav";
import {
  changedAncestorCounts,
  flattenPathTree,
  pathBasename,
} from "@/lib/path-tree";
import { useSettings } from "@/lib/settings/queries";
import { toastError } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { HiddenWorkingPathItem } from "./HiddenWorkingPathItem";
import type {
  HiddenWorkingPath,
  WorkingPathVisibility,
} from "./hidden-working-paths";

type PathInfo = { path: string; undecodable: boolean; tracked?: boolean };
export type WorkingFile = PathInfo & { entry?: FileEntry };
export function mergeWorktreeFiles(
  paths: PathInfo[],
  entries: FileEntry[],
): WorkingFile[] {
  const map = new Map<string, WorkingFile>();
  for (const item of paths) {
    map.set(item.path, {
      ...item,
      undecodable: item.undecodable || map.get(item.path)?.undecodable === true,
    });
  }
  for (const entry of entries) {
    map.set(entry.path, {
      path: entry.path,
      undecodable: map.get(entry.path)?.undecodable === true,
      tracked: map.get(entry.path)?.tracked,
      entry,
    });
  }
  return [...map.values()].sort((a, b) => a.path.localeCompare(b.path));
}
/** Only an addressable Git path gets local file-manager/program actions. */
export function workingInventoryAbsolutePath(
  repo: string,
  relative: string,
  windows = isWindows,
) {
  const clean = relative.replace(/\/$/, "");
  const segments = clean.split("/");
  if (segments.some((s) => !s || s === "." || s === ".." || s.includes("\0")))
    return null;
  if (
    windows &&
    (/[\\:]/.test(clean) ||
      segments.some((s) => /[. ]$/.test(s)) ||
      pathHasReservedComponent(clean, windows))
  )
    return null;
  const sep = windows ? "\\" : "/";
  return `${repo}${sep}${segments.join(sep)}`;
}
type TreeRow = {
  id: string;
  label: string;
  depth: number;
  dir?: string;
  file?: WorkingFile;
};
function treeRows(
  files: WorkingFile[],
  folded: Set<string>,
  tree: boolean,
): TreeRow[] {
  const rows = flattenPathTree(
    files,
    (file) => file.path.replace(/\/$/, ""),
    tree ? folded : new Set(),
  );
  return rows.flatMap((row): TreeRow[] => {
    if (row.kind === "folder")
      return tree
        ? [
            {
              id: `dir:${row.path}`,
              dir: row.path,
              label: row.label,
              depth: row.depth,
            },
          ]
        : [];
    return [
      {
        id: `file:${row.item.path}`,
        file: row.item,
        label: tree
          ? pathBasename(row.item.path.replace(/\/$/, ""))
          : row.item.path,
        depth: tree ? row.depth : 0,
      },
    ];
  });
}
export type InventoryExpansion = {
  defaultExpanded: boolean;
  expanded: ReadonlyMap<string, boolean>;
};

function expandAncestors(
  expansion: InventoryExpansion,
  path: string | null,
): InventoryExpansion {
  if (!path) return expansion;
  const expanded = new Map(expansion.expanded);
  for (
    let slash = path.indexOf("/");
    slash !== -1;
    slash = path.indexOf("/", slash + 1)
  ) {
    if (slash > 0) expanded.set(path.slice(0, slash), true);
  }
  return { ...expansion, expanded };
}

function initialExpansion(path: string | null): InventoryExpansion {
  return expandAncestors({ defaultExpanded: false, expanded: new Map() }, path);
}

function isExpanded(expansion: InventoryExpansion, dir: string): boolean {
  return expansion.expanded.get(dir) ?? expansion.defaultExpanded;
}

function visibleInventoryRows(
  rows: TreeRow[],
  expansion: InventoryExpansion,
): TreeRow[] {
  let closedDepth = Number.POSITIVE_INFINITY;
  return rows.filter((row) => {
    if (row.depth > closedDepth) return false;
    closedDepth =
      row.dir && !isExpanded(expansion, row.dir)
        ? row.depth
        : Number.POSITIVE_INFINITY;
    return true;
  });
}

export function AllWorkingFiles({
  repoPath,
  header,
  entries,
  tree,
  mayStage,
  activityMarks,
  statFor,
  visibility,
  chosenPath,
  autoRevealPath,
  expansion,
  onExpansionChange,
  onPreview,
  onDiff,
  onToggle,
  onHistory,
  onBlame,
}: {
  repoPath: string;
  header?: (actions: ReactNode) => ReactNode;
  entries: FileEntry[];
  tree: boolean;
  mayStage: boolean;
  activityMarks?: ReadonlyMap<string, FileActivityMark>;
  statFor?: (entry: FileEntry, staged: boolean) => DiffStatEntry | undefined;
  visibility?: WorkingPathVisibility;
  chosenPath: string | null;
  autoRevealPath?: string | null;
  expansion?: InventoryExpansion;
  onExpansionChange?: (value: InventoryExpansion) => void;
  onPreview: (path: string) => void;
  onDiff: (entry: FileEntry, staged: boolean) => void;
  onToggle: (entry: FileEntry, staged: boolean) => void;
  onHistory?: (path: string, kind?: "file" | "folder") => void;
  onBlame?: (path: string) => void;
}) {
  const t = useT();
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: [...repoKeys.status(repoPath), "file-inventory"],
    queryFn: async () => {
      const [tracked, untracked] = await Promise.all([
        gitListTracked(repoPath),
        gitListUntracked(repoPath),
      ]);
      return [
        ...tracked.map((file) => ({ ...file, tracked: true })),
        ...untracked,
      ];
    },
    networkMode: "always",
  });
  const [q, setQ] = useState("");
  const [localExpansion, setLocalExpansion] = useState(() =>
    expandAncestors(expansion ?? initialExpansion(null), chosenPath),
  );
  const [filteredExpansion, setFilteredExpansion] =
    useState<InventoryExpansion>({
      defaultExpanded: true,
      expanded: new Map(),
    });
  const filtering = q.trim().length > 0;
  const folders = filtering ? filteredExpansion : localExpansion;
  function updateFolders(next: InventoryExpansion) {
    if (filtering) setFilteredExpansion(next);
    else {
      setLocalExpansion(next);
      onExpansionChange?.(next);
    }
  }
  const [active, setActive] = useState(0);
  const [menuItem, setMenuItem] = useState<
    (HiddenWorkingPath & { tracked: boolean }) | null
  >(null);
  const settings = useSettings();
  const editor = (settings.data?.externalEditor ?? "").trim();
  const editorName =
    (settings.data?.externalEditorName ?? "").trim() || "editor";
  const obscured = visibility?.obscured;
  const scroll = useRef<HTMLDivElement>(null);
  const inventory = useMemo(
    () =>
      mergeWorktreeFiles(data ?? [], entries).filter(
        (file) => !obscured?.(file.path),
      ),
    [data, entries, obscured],
  );
  const changedFolders = useMemo(
    () =>
      changedAncestorCounts(
        inventory.flatMap((file) => (file.entry ? [file.path] : [])),
      ),
    [inventory],
  );
  const matches = useMemo(
    () =>
      inventory.filter((file) =>
        file.path.toLowerCase().includes(q.trim().toLowerCase()),
      ),
    [inventory, q],
  );
  const allRows = useMemo(() => treeRows(matches, new Set(), true), [matches]);
  const rows = useMemo(
    () =>
      tree
        ? visibleInventoryRows(allRows, folders)
        : treeRows(matches, new Set(), false),
    [matches, allRows, folders, tree],
  );
  const maxDepth = useMemo(() => fileTreeMaxDepth(allRows), [allRows]);
  const list = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroll.current,
    estimateSize: () => 28,
    overscan: 10,
  });
  const revealedPath = useRef<string | null>(null);
  const revealStarted = useRef<string | null>(null);
  // Explicit source navigation may arrive before the inventory loads. Reveal
  // after the exact file is present, and never reopen manually collapsed folders
  // on unrelated refreshes.
  useLayoutEffect(() => {
    if (!autoRevealPath) {
      revealedPath.current = null;
      revealStarted.current = null;
      return;
    }
    if (
      revealedPath.current === autoRevealPath ||
      !inventory.some(
        (file) => file.path === autoRevealPath && !file.undecodable,
      )
    )
      return;
    if (revealStarted.current !== autoRevealPath) {
      revealStarted.current = autoRevealPath;
      recordDiagnostic("file_tree_reveal_started");
    }
    if (filtering) {
      setQ("");
      setFilteredExpansion({ defaultExpanded: true, expanded: new Map() });
      return;
    }
    const index = rows.findIndex((row) => row.file?.path === autoRevealPath);
    if (index === -1 && tree) {
      const next = expandAncestors(folders, autoRevealPath);
      if (
        [...next.expanded].some(
          ([dir, expanded]) => folders.expanded.get(dir) !== expanded,
        )
      ) {
        updateFolders(next);
        return;
      }
    }
    if (index < 0) {
      revealedPath.current = autoRevealPath;
      recordDiagnostic("file_tree_reveal_missing");
      return;
    }
    revealedPath.current = autoRevealPath;
    setActive(index);
    list.scrollToIndex(index, { align: "auto" });
    recordDiagnostic("file_tree_updated");
  });
  const nav = listKeyboardNav({
    items: rows,
    activeIndex: active,
    rowKey: (row) => row.id,
    rowAttr: "data-inventory-row",
    onActivate: (_row, index) => {
      setActive(index);
      list.scrollToIndex(index, { align: "auto" });
    },
  });
  const absolutePath = menuItem
    ? workingInventoryAbsolutePath(repoPath, menuItem.path)
    : null;
  async function openLocal(
    path: string,
    absolute: string,
    kind: "reveal" | "editor" | "default",
  ) {
    try {
      const actual = await pathKind(repoPath, path.replace(/\/$/, ""));
      if (actual === "missing") throw new Error(t("File no longer exists."));
      if (kind === "reveal") await revealInExplorer(absolute);
      else if (actual === "file" || actual === "symlink") {
        if (kind === "editor") await openWithProgram(editor, absolute);
        else await openWithDefault(absolute);
      }
    } catch (error) {
      toastError(error);
    }
  }

  function activate(row: TreeRow) {
    if (row.dir) {
      const dir = row.dir;
      const open = !isExpanded(folders, dir);
      recordDiagnostic(
        open ? "file_tree_expand_started" : "file_tree_collapse_started",
      );
      updateFolders(
        open
          ? expandAncestors(folders, `${dir}/`)
          : { ...folders, expanded: new Map(folders.expanded).set(dir, false) },
      );
      recordDiagnostic("file_tree_updated");
    } else if (row.file && !row.file.undecodable) {
      const { entry, path } = row.file;
      if (entry) onDiff(entry, !!entry.staged && !entry.unstaged);
      else {
        revealedPath.current = path;
        onPreview(path);
      }
    }
  }
  const actions = (
    <FileTreeDirectoryActions
      tree={tree}
      hasFolders={allRows.some((row) => !!row.dir)}
      canCollapse={rows.some(
        (row) => !!row.dir && isExpanded(folders, row.dir),
      )}
      onToggle={() => {
        const collapse = rows.some(
          (row) => !!row.dir && isExpanded(folders, row.dir),
        );
        recordDiagnostic(
          collapse ? "file_tree_collapse_started" : "file_tree_expand_started",
        );
        updateFolders({ defaultExpanded: !collapse, expanded: new Map() });
        recordDiagnostic("file_tree_updated");
      }}
      canReveal={
        !!chosenPath && matches.some((file) => file.path === chosenPath)
      }
      onReveal={() => {
        if (!chosenPath) return;
        recordDiagnostic("file_tree_reveal_started");
        const next = expandAncestors(folders, chosenPath);
        updateFolders(next);
        const visible = tree ? visibleInventoryRows(allRows, next) : rows;
        const index = visible.findIndex((row) => row.file?.path === chosenPath);
        if (index < 0) {
          recordDiagnostic("file_tree_reveal_missing");
          return;
        }
        recordDiagnostic("file_tree_updated");
        setActive(index);
        requestAnimationFrame(() =>
          list.scrollToIndex(index, { align: "auto" }),
        );
      }}
    />
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {header?.(actions)}
      <div className="flex items-center gap-1 border-b px-2 py-1">
        {!header && actions}
        <Input
          aria-label="Filter repository files"
          className="h-7 rounded-md"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setFilteredExpansion({
              defaultExpanded: true,
              expanded: new Map(),
            });
            setActive(0);
          }}
          placeholder="Filter files by path"
        />
      </div>
      {isPending && (
        <p role="status" className="p-2 text-xs text-muted-foreground">
          Loading repository files…
        </p>
      )}
      {isError && (
        <div className="flex items-center gap-2 p-2 text-xs">
          Couldn’t load the file list.
          <Button size="xs" variant="outline" onClick={() => void refetch()}>
            {t("Retry")}
          </Button>
        </div>
      )}
      <ContextMenu>
        <ContextMenuTrigger
          render={
            <div
              ref={scroll}
              onKeyDown={nav}
              className="@container/review-file-tree min-h-0 flex-1 overflow-auto"
              onContextMenuCapture={(event) => {
                const target =
                  event.target instanceof Element
                    ? event.target.closest<HTMLElement>("[data-inventory-path]")
                    : null;
                const path = target?.dataset.inventoryPath;
                if (!path || target?.dataset.inventoryUnreadable === "true") {
                  setMenuItem(null);
                  suppressContextMenu(event);
                  return;
                }
                setMenuItem(
                  path
                    ? {
                        path,
                        folder: target?.dataset.inventoryFolder === "true",
                        tracked: target?.dataset.inventoryTracked === "true",
                      }
                    : null,
                );
              }}
            />
          }
        >
          <div className="relative" style={{ height: list.getTotalSize() }}>
            {list.getVirtualItems().map((virtual) => {
              const row = rows[virtual.index];
              const entry = row.file?.entry;
              const path = row.dir ?? row.file?.path ?? "";
              const folder = !!row.dir || path.endsWith("/");
              const hidden = visibility?.ruleFor(path, folder);
              const folderChanges = row.dir
                ? (changedFolders.get(row.dir) ?? 0)
                : 0;
              return (
                <div
                  key={row.id}
                  data-inventory-path={path}
                  data-inventory-folder={folder}
                  data-inventory-tracked={row.file?.tracked === true}
                  data-inventory-unreadable={row.file?.undecodable === true}
                  className={cn(
                    fileTreeRowClass(row.file?.path === chosenPath),
                    "absolute inset-x-0 top-0",
                    "group",
                  )}
                  style={{
                    transform: `translateY(${virtual.start}px)`,
                    ...fileTreeRowStyle(row.depth, maxDepth),
                  }}
                >
                  <FileTreeGuides depth={row.depth} maxDepth={maxDepth} />
                  <button
                    type="button"
                    className="flex h-full min-w-0 flex-1 items-center gap-1.5 @max-[220px]/review-file-tree:gap-1 text-left outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    data-inventory-row={row.id}
                    title={row.file?.path ?? row.dir}
                    disabled={row.file?.undecodable}
                    aria-expanded={
                      row.dir ? isExpanded(folders, row.dir) : undefined
                    }
                    aria-current={row.file?.path === chosenPath || undefined}
                    aria-description={
                      folderChanges > 0
                        ? `${t("Changed files")}: ${folderChanges}`
                        : undefined
                    }
                    onFocus={() => setActive(virtual.index)}
                    onClick={() => activate(row)}
                  >
                    {row.dir ? (
                      <>
                        <FileTreeFolderGlyph
                          expanded={isExpanded(folders, row.dir)}
                        />
                        <FileTreeName
                          label={row.label}
                          ariaHidden={false}
                          className={cn(
                            "font-medium",
                            folderChanges > 0 && "text-primary",
                          )}
                        />
                        <FileTreeChangedCount count={folderChanges} />
                      </>
                    ) : (
                      <>
                        <FileTreeFileGlyph path={path} tree={tree} />
                        <span className="sr-only">{path}</span>
                        <FileTreeName label={row.label} />
                        <DiffStatSlot
                          stat={
                            entry
                              ? statFor?.(
                                  entry,
                                  !!entry.staged && !entry.unstaged,
                                )
                              : undefined
                          }
                          className="text-[11px]"
                        />
                      </>
                    )}
                    {hidden && (
                      <EyeSlashIcon
                        className="size-3 shrink-0 text-muted-foreground"
                        role="img"
                        aria-label={t("Hidden in Changes")}
                      />
                    )}
                    {row.file && (
                      <AgentFileMark mark={activityMarks?.get(row.file.path)} />
                    )}
                  </button>
                  {entry?.unstaged &&
                    entry.staged &&
                    !row.file?.undecodable && (
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => onDiff(entry, true)}
                        aria-label={`View staged diff for ${entry.path}`}
                      >
                        Staged diff
                      </Button>
                    )}
                  {entry && !row.file?.undecodable && (
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      disabled={!mayStage}
                      onClick={() =>
                        onToggle(entry, !entry.unstaged && !!entry.staged)
                      }
                      aria-label={`${!entry.unstaged && entry.staged ? "Unstage" : "Stage"} ${entry.path}`}
                    >
                      {!entry.unstaged && entry.staged ? (
                        <MinusIcon />
                      ) : (
                        <PlusIcon />
                      )}
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        </ContextMenuTrigger>
        {menuItem && (
          <ContextMenuContent className="min-w-56">
            {visibility && (
              <>
                <HiddenWorkingPathItem
                  item={menuItem}
                  visibility={visibility}
                />
                <ContextMenuSeparator />
              </>
            )}
            {absolutePath && (
              <ContextMenuItem
                onClick={() => void copyText(absolutePath, t("Path copied"))}
              >
                {t("Copy file path")}
              </ContextMenuItem>
            )}
            <ContextMenuItem
              onClick={() => void copyText(menuItem.path, t("Path copied"))}
            >
              {t("Copy relative file path")}
            </ContextMenuItem>
            {absolutePath && (
              <>
                <ContextMenuSeparator />
                <ContextMenuItem
                  onClick={() =>
                    void openLocal(menuItem.path, absolutePath, "reveal")
                  }
                >
                  {t("Show in Explorer")}
                </ContextMenuItem>
                {!menuItem.folder && editor && (
                  <ContextMenuItem
                    onClick={() =>
                      void openLocal(menuItem.path, absolutePath, "editor")
                    }
                  >
                    {t("Open in {editor}").replace("{editor}", editorName)}
                  </ContextMenuItem>
                )}
                {!menuItem.folder && (
                  <ContextMenuItem
                    onClick={() =>
                      void openLocal(menuItem.path, absolutePath, "default")
                    }
                  >
                    {t("Open with default program")}
                  </ContextMenuItem>
                )}
              </>
            )}
            {menuItem.folder && onHistory && (
              <>
                <ContextMenuSeparator />
                <ContextMenuItem
                  onClick={() => onHistory(menuItem.path, "folder")}
                >
                  {t("View folder history…")}
                </ContextMenuItem>
              </>
            )}
            {!menuItem.folder && menuItem.tracked && (onHistory || onBlame) && (
              <>
                <ContextMenuSeparator />
                {onHistory && (
                  <ContextMenuItem onClick={() => onHistory(menuItem.path)}>
                    {t("View file history…")}
                  </ContextMenuItem>
                )}
                {onBlame && (
                  <ContextMenuItem onClick={() => onBlame(menuItem.path)}>
                    {t("Blame…")}
                  </ContextMenuItem>
                )}
              </>
            )}
          </ContextMenuContent>
        )}
      </ContextMenu>
    </div>
  );
}
