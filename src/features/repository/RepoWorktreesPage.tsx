import { LoadingGridRows, LoadingRegion } from "@/components/workspace-loading";
import "./repo-workbench.css";
import {
  ArrowLineUpIcon,
  CopyIcon,
  DotsThreeVerticalIcon,
  FolderIcon,
  FolderOpenIcon,
  LockSimpleIcon,
  LockSimpleOpenIcon,
  PencilSimpleIcon,
  PlusIcon,
  TrashIcon,
  TreeStructureIcon,
  WrenchIcon,
} from "@phosphor-icons/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { DisabledReasonButton } from "@/components/disabled-reason-button";
import { PathText } from "@/components/path-text";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { ActiveEditDot } from "@/features/agent-progress/ActivityIndicators";
import {
  type AgentFileEvent,
  latestWorktreeActivityMs,
  providerName,
  recentWorktreesFirst,
  useWorktreeActivity,
} from "@/features/agent-progress/activity";
import { copyText } from "@/lib/clipboard";
import { normPath } from "@/lib/git/path";
import {
  useRepairWorktrees,
  useUnlockUserWorktree,
  useUserWorktrees,
  worktreeKey,
} from "@/lib/git/queries";
import { repoStatusOptions } from "@/lib/git/queries/status";
import type { UserWorktree } from "@/lib/git/worktree";
import {
  isBareMainRow,
  rowAtPath,
  sameCheckout,
} from "@/lib/git/worktree-default-path";
import { useLanguage, useT } from "@/lib/i18n/runtime";
import { listKeyboardNav } from "@/lib/list-keyboard-nav";
import { repoNameFromPath } from "@/lib/stores/notifications";
import { useUiStore } from "@/lib/stores/ui";
import {
  isWorktreePromoting,
  plainRemovalPaths,
  useIsRemovingWorktree,
} from "@/lib/stores/worktree-removal";
import { toastError } from "@/lib/toast";
import { DeleteWorktreeDialog } from "./DeleteWorktreeDialog";
import { PromoteWorktreeDialog } from "./PromoteWorktreeDialog";
import { useOpenWorktree } from "./useOpenRepoByPath";
import {
  useWorktreeTablePaging,
  WORKTREE_PAGE_SIZE,
} from "./useWorktreeTablePaging";
import {
  LockWorktreeDialog,
  RenameWorktreeDialog,
  refuseWhileLeaving,
  WorktreesDialog,
} from "./WorktreesDialog";
import { WorktreeTableViewport } from "./WorktreeTableViewport";

type RepoWorktreeAction = "rename" | "lock" | "unlock" | "promote" | "remove";

function WorktreeStatus({
  path,
  bare,
  busy,
}: {
  path: string;
  bare: boolean;
  busy: boolean;
}) {
  const t = useT();
  const enabled = !bare && !busy;
  const { data, isError } = useQuery({ ...repoStatusOptions(path), enabled });
  if (!enabled)
    return (
      <span className="text-muted-foreground">
        {t(busy ? "Worktree busy" : "Bare repository")}
      </span>
    );
  if (!data || isError)
    return (
      <span className="text-muted-foreground">
        {isError ? "Status unavailable" : "Checking…"}
      </span>
    );
  const staged = data.entries.filter((entry) => entry.staged).length;
  const unstaged = data.entries.filter(
    (entry) => entry.unstaged || !entry.staged,
  ).length;
  return (
    <Badge
      variant="secondary"
      className={data.entries.length ? "text-warning" : "text-success"}
    >
      {data.entries.length
        ? [
            unstaged > 0 && `${unstaged} unstaged`,
            staged > 0 && `${staged} staged`,
          ]
            .filter(Boolean)
            .join(" · ")
        : "Clean"}
    </Badge>
  );
}

export function WorktreeEntry({
  tree,
  repoPath,
  onFocus,
  onRemove,
  onOpen,
  activity,
  onShowChanges,
  repositoryName,
  currentRepoPath = repoPath,
  removeBlockedReason,
  onAction,
}: {
  tree: UserWorktree;
  repoPath: string;
  onFocus: () => void;
  onRemove: () => void;
  onOpen: () => void;
  activity: AgentFileEvent[];
  onShowChanges: () => void;
  repositoryName?: string;
  currentRepoPath?: string | null;
  removeBlockedReason?: string;
  /** Repo-specific row actions. All Worktrees keeps its existing buttons. */
  onAction?: (action: RepoWorktreeAction) => void;
}) {
  const t = useT();
  const language = useLanguage();
  const updatedMs = latestWorktreeActivityMs(tree, activity);
  const updatedAt = updatedMs === null ? null : new Date(updatedMs);
  const current =
    currentRepoPath !== null && sameCheckout(currentRepoPath, tree.path);
  const bare = isBareMainRow(tree);
  const removing = useIsRemovingWorktree(repoPath, tree.path);
  const busy = removing || isWorktreePromoting(tree.path);
  const sources = Array.from(
    new Set(activity.map((event) => providerName(event.provider))),
  );
  const running = activity.some((event) => event.status === "pending");
  const removeReason = tree.isMain
    ? "The primary worktree can't be removed."
    : current
      ? "Switch to another worktree first."
      : tree.isLocked
        ? "Unlock this worktree before removing it."
        : busy
          ? "This worktree is busy."
          : removeBlockedReason;
  return (
    <li
      data-current={current || undefined}
      className={`ge-worktrees-grid ${repositoryName === undefined ? "" : "ge-worktrees-grid-all"} ge-worktree-row px-3 py-2.5 text-xs ${running && !bare ? "bg-primary/10" : current ? "bg-primary/5" : ""}`}
    >
      {running && !bare && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-2 start-0 w-1 rounded-full bg-primary motion-safe:animate-[pulse_2s_ease-in-out_infinite]"
        />
      )}
      {repositoryName !== undefined && (
        <div className="flex min-w-0 items-center gap-2" title={repositoryName}>
          <FolderIcon aria-hidden className="size-4 shrink-0 text-primary" />
          <span className="truncate font-medium">{repositoryName}</span>
        </div>
      )}
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="ge-worktree-glyph grid size-8 shrink-0 place-items-center">
          <TreeStructureIcon aria-hidden className="size-4" />
        </span>
        <div className="min-w-0">
          <span
            className="block truncate font-semibold"
            title={tree.branch ?? tree.path}
          >
            {tree.branch || repoNameFromPath(tree.path)}
          </span>
          <p className="mt-0.5 text-2xs text-muted-foreground">
            {current ? "Current · " : ""}
            {tree.isMain ? "Primary" : tree.isLocked ? t("Locked") : "Linked"}
          </p>
        </div>
      </div>
      <PathText
        path={tree.path}
        className="block truncate font-mono text-muted-foreground"
      />
      <div className="min-w-0 space-y-1">
        <WorktreeStatus path={tree.path} bare={bare} busy={busy} />
        {!!sources.length && !bare && (
          <button
            type="button"
            data-worktree-agent-active={running || undefined}
            className={`block max-w-full truncate rounded text-left text-2xs font-medium ${running ? "text-foreground" : "text-muted-foreground"} hover:underline focus-visible:outline-ring`}
            title={sources.join(" + ")}
            onClick={onShowChanges}
            disabled={busy}
          >
            {running && (
              <span className="mr-1.5 inline-flex align-middle">
                <ActiveEditDot />
              </span>
            )}
            {sources.join(" + ")}
            {" · "}
            {t(
              running
                ? "Editing · View changes"
                : "Recent activity · View changes",
            )}
          </button>
        )}
      </div>
      <span
        className="truncate font-mono text-2xs text-muted-foreground"
        title={tree.head}
      >
        {tree.head ? tree.head.slice(0, 7) : "—"}
      </span>
      <span className="text-2xs text-muted-foreground">
        {updatedAt ? (
          <time className="tabular-nums" dateTime={updatedAt.toISOString()}>
            {updatedAt.toLocaleString(language, {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </time>
        ) : (
          t("Unavailable")
        )}
      </span>
      <div className="flex items-center gap-2 justify-self-end">
        <Button
          size="sm"
          variant="outline"
          type="button"
          data-wt-page-path={tree.path}
          onFocus={onFocus}
          onClick={onOpen}
          disabled={busy || bare || current}
        >
          <FolderOpenIcon data-icon="inline-start" />
          {t("Open worktree")}
        </Button>
        {onAction ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  size="icon-sm"
                  variant="outline"
                  aria-label={`Actions for ${tree.branch || tree.path}`}
                />
              }
            >
              <DotsThreeVerticalIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuItem
                onClick={() => copyText(tree.path, "Path copied")}
              >
                <CopyIcon />
                {t("Copy path")}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={tree.isMain || current || tree.isLocked || busy}
                onClick={() => onAction("rename")}
              >
                <PencilSimpleIcon />
                Rename…
                {tree.isMain
                  ? " (primary)"
                  : current
                    ? " (current)"
                    : tree.isLocked
                      ? " (locked)"
                      : busy
                        ? " (busy)"
                        : ""}
              </DropdownMenuItem>
              {!tree.isMain &&
                (tree.isLocked ? (
                  <DropdownMenuItem
                    disabled={busy}
                    onClick={() => onAction("unlock")}
                  >
                    <LockSimpleOpenIcon />
                    Unlock{busy ? " (busy)" : ""}
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem
                    disabled={busy}
                    onClick={() => onAction("lock")}
                  >
                    <LockSimpleIcon />
                    Lock…{busy ? " (busy)" : ""}
                  </DropdownMenuItem>
                ))}
              {!tree.isMain && !tree.isDetached && !!tree.branch && (
                <DropdownMenuItem
                  disabled={tree.isLocked || busy}
                  onClick={() => onAction("promote")}
                >
                  <ArrowLineUpIcon />
                  Promote to main workspace…
                  {tree.isLocked ? " (locked)" : busy ? " (busy)" : ""}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                variant="destructive"
                disabled={!!removeReason}
                onClick={() => onAction("remove")}
              >
                <TrashIcon />
                Remove worktree…
                {tree.isMain
                  ? " (primary)"
                  : current
                    ? " (current)"
                    : tree.isLocked
                      ? " (locked)"
                      : busy
                        ? " (busy)"
                        : ""}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <DisabledReasonButton
            size="sm"
            variant="outline"
            className="text-destructive"
            disabled={!!removeReason}
            reason={removeReason}
            onClick={onRemove}
          >
            <TrashIcon data-icon="inline-start" />
            {t("Remove")}
          </DisabledReasonButton>
        )}
      </div>
    </li>
  );
}

export function RepoWorktreesPage({ repoPath }: { repoPath: string }) {
  const t = useT();
  const worktrees = useUserWorktrees(repoPath);
  const activity = useWorktreeActivity(repoPath, true);
  const openWorktree = useOpenWorktree();
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(WORKTREE_PAGE_SIZE);
  const [highlightedPath, setHighlightedPath] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const unlock = useUnlockUserWorktree(repoPath);
  const repair = useRepairWorktrees(repoPath);
  const unlocking = useRef(new Set<string>());
  const repairing = useRef(false);
  const [newTree, setNewTree] = useState(false);
  const [deleting, setDeleting] = useState<UserWorktree | null>(null);
  const [renaming, setRenaming] = useState<UserWorktree | null>(null);
  const [locking, setLocking] = useState<UserWorktree | null>(null);
  const [promoting, setPromoting] = useState<UserWorktree | null>(null);

  // An open menu can survive an inventory refresh. Re-resolve the exact row
  // and checkout before issuing any operation; never retarget a replaced row.
  function liveTarget(tree: UserWorktree) {
    const active = useUiStore.getState().repoPath;
    if (active && !sameCheckout(active, repoPath)) return null;
    const live = rowAtPath(
      queryClient.getQueryData<UserWorktree[]>(worktreeKey(repoPath)),
      tree.path,
    );
    if (
      !live ||
      live.branch !== tree.branch ||
      live.head !== tree.head ||
      live.isMain !== tree.isMain ||
      live.isDetached !== tree.isDetached ||
      live.isLocked !== tree.isLocked
    ) {
      toast.info("The worktree changed. Refresh the list and try again.");
      return null;
    }
    if (
      refuseWhileLeaving(
        live.path,
        plainRemovalPaths().has(normPath(live.path)),
      )
    )
      return null;
    return live;
  }

  function handleOpen(tree: UserWorktree) {
    const live = liveTarget(tree);
    if (!live || isBareMainRow(live) || sameCheckout(repoPath, live.path))
      return;
    void openWorktree(live.path, undefined, { tab: "changes" });
  }

  async function handleAction(tree: UserWorktree, action: RepoWorktreeAction) {
    const live = liveTarget(tree);
    if (!live || live.isMain) return;
    const current = sameCheckout(repoPath, live.path);
    switch (action) {
      case "rename":
        if (!current && !live.isLocked) setRenaming(live);
        break;
      case "lock":
        if (!live.isLocked) setLocking(live);
        break;
      case "unlock": {
        if (!live.isLocked || unlocking.current.has(live.path)) return;
        unlocking.current.add(live.path);
        try {
          await unlock.mutateAsync(live.path);
          toast.success("Worktree unlocked");
        } catch (error) {
          toastError(error);
        } finally {
          unlocking.current.delete(live.path);
        }
        break;
      }
      case "promote":
        if (!live.isLocked && !live.isDetached && live.branch)
          setPromoting(live);
        break;
      case "remove":
        if (!current && !live.isLocked) setDeleting(live);
        break;
    }
  }

  async function handleRepair() {
    const active = useUiStore.getState().repoPath;
    if (repairing.current || (active && !sameCheckout(active, repoPath)))
      return;
    repairing.current = true;
    try {
      await repair.mutateAsync(undefined);
      toast.success("Worktree links repaired");
    } catch (error) {
      toastError(error);
    } finally {
      repairing.current = false;
    }
  }
  const q = search.trim().toLowerCase();
  const matches = recentWorktreesFirst(worktrees.data ?? [], activity).filter(
    (w) => `${w.branch ?? ""} ${w.path}`.toLowerCase().includes(q),
  );
  const shown = matches.slice(0, limit);
  const paging = useWorktreeTablePaging({
    limit,
    total: matches.length,
    setLimit,
  });
  const keyNav = listKeyboardNav({
    items: shown,
    activeIndex: shown.findIndex((tree) => tree.path === highlightedPath),
    rowKey: (w) => w.path,
    rowAttr: "data-wt-page-path",
    onActivate: (tree) => setHighlightedPath(tree.path),
  });
  return (
    <section className="ge-worktrees-page flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex min-h-0 w-full flex-1 flex-col gap-2 px-1 pb-2">
        <div className="ge-repo-library-toolbar flex flex-wrap items-center gap-2">
          <Input
            className="min-w-0 max-w-sm rounded-lg"
            value={search}
            aria-label="Search worktrees"
            placeholder="Search branch or path"
            onChange={(e) => {
              setSearch(e.target.value);
              setHighlightedPath(null);
              paging.reset();
            }}
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => void worktrees.refetch()}
          >
            {t("Refresh")}
          </Button>
          <div className="ml-auto flex gap-2">
            {worktrees.data?.some((tree) => !tree.isMain) && (
              <Button
                variant="outline"
                size="sm"
                disabled={repair.isPending}
                title="Re-link worktrees after moving or renaming the repository folder"
                onClick={handleRepair}
              >
                {repair.isPending ? (
                  <Spinner data-icon="inline-start" />
                ) : (
                  <WrenchIcon data-icon="inline-start" />
                )}
                Repair links
              </Button>
            )}
            <Button size="sm" onClick={() => setNewTree(true)}>
              <PlusIcon data-icon="inline-start" />
              New worktree
            </Button>
          </div>
        </div>
        <WorktreeTableViewport
          viewportRef={paging.viewportRef}
          onScroll={paging.loadNearBottom}
          label={t("Worktrees")}
        >
          <div className="ge-worktrees-grid ge-worktrees-heading sticky top-0 z-10 px-3 py-2 text-2xs font-medium tracking-wide uppercase">
            <span>Branch / worktree</span>
            <span>Local path</span>
            <span>Working status</span>
            <span>HEAD</span>
            <span>{t("Last updated")}</span>
            <span className="min-w-40">Actions</span>
          </div>
          <ul onKeyDown={keyNav}>
            {shown.map((tree) => (
              <WorktreeEntry
                key={tree.path}
                tree={tree}
                repoPath={repoPath}
                onFocus={() => setHighlightedPath(tree.path)}
                onOpen={() => handleOpen(tree)}
                activity={activity.filter((event) =>
                  sameCheckout(event.worktreePath, tree.path),
                )}
                onShowChanges={() => {
                  if (sameCheckout(repoPath, tree.path))
                    useUiStore.getState().setRepoTab("changes");
                  else handleOpen(tree);
                }}
                onRemove={() => void handleAction(tree, "remove")}
                onAction={(action) => void handleAction(tree, action)}
              />
            ))}
          </ul>
          {worktrees.isPending && (
            <LoadingRegion name="worktrees">
              <LoadingGridRows
                columns="ge-worktrees-grid"
                className="ge-worktree-row min-h-14 px-3 py-2.5"
                cellClasses={["", "", "", "", "", ""]}
              />
            </LoadingRegion>
          )}
          {worktrees.isError && (
            <p role="status" className="p-3 text-xs">
              Couldn’t load worktrees. Try Refresh.
            </p>
          )}
          {worktrees.isSuccess && shown.length === 0 && (
            <p className="p-3 text-xs text-muted-foreground">
              No matching worktrees.
            </p>
          )}
        </WorktreeTableViewport>
        <p className="text-xs text-muted-foreground">
          Removing a linked checkout keeps its Git branch. Switch away before
          removing the current worktree.
        </p>
      </div>
      {renaming && (
        <RenameWorktreeDialog
          key={renaming.path}
          repoPath={repoPath}
          worktree={renaming}
          onClose={() => setRenaming(null)}
        />
      )}
      {locking && (
        <LockWorktreeDialog
          key={locking.path}
          repoPath={repoPath}
          worktree={locking}
          onClose={() => setLocking(null)}
        />
      )}
      {promoting && (
        <PromoteWorktreeDialog
          key={promoting.path}
          repoPath={repoPath}
          worktree={promoting}
          onClose={() => setPromoting(null)}
        />
      )}
      {newTree && (
        <WorktreesDialog
          repoPath={repoPath}
          open
          onOpenChange={setNewTree}
          initialMode="create"
        />
      )}
      {deleting && (
        <DeleteWorktreeDialog
          key={deleting.path}
          repoPath={repoPath}
          worktree={deleting}
          onClose={() => setDeleting(null)}
          previewChanges
        />
      )}
    </section>
  );
}
