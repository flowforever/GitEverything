import {
  ArrowsClockwiseIcon,
  MagnifyingGlassIcon,
} from "@phosphor-icons/react";
import { useQueries } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LoadingGridRows, LoadingRegion } from "@/components/workspace-loading";
import { WorkspaceToolbar } from "@/components/workspace-toolbar";
import { useActiveAgentEdits } from "@/features/agent-progress/activity";
import type { RecentWorktree } from "@/features/welcome/recent-worktrees";
import { useListedWorktrees } from "@/features/welcome/useListedWorktrees";
import { recordDiagnostic } from "@/lib/diagnostics";
import { normPath } from "@/lib/git/path";
import { repoStatusOptions } from "@/lib/git/queries/status";
import { sameCheckout } from "@/lib/git/worktree-default-path";
import { useT } from "@/lib/i18n/runtime";
import { listKeyboardNav } from "@/lib/list-keyboard-nav";
import { repoDisplayName } from "@/lib/settings/api";
import { useUiStore } from "@/lib/stores/ui";
import {
  isWorktreePromoting,
  useWorktreeRemovalStore,
} from "@/lib/stores/worktree-removal";
import { DeleteWorktreeDialog } from "./DeleteWorktreeDialog";
import { WorktreeEntry } from "./RepoWorktreesPage";
import { useOpenWorktree } from "./useOpenRepoByPath";
import {
  useWorktreeTablePaging,
  WORKTREE_PAGE_SIZE,
} from "./useWorktreeTablePaging";
import { WorktreeTableViewport } from "./WorktreeTableViewport";

const STATUS_CONCURRENCY = 4;
type StatusFilter = "all" | "clean" | "changed" | "locked";
type Sort = "newest" | "oldest";

// Status filters may inspect every checkout. Bound Git processes while queued
// reads retire on cancellation; normal browsing reads visible rows only.
let statusReads = 0;
const statusQueue: (() => void)[] = [];
async function boundedStatus(path: string, signal: () => AbortSignal) {
  const waited = statusReads >= STATUS_CONCURRENCY;
  if (waited) {
    await new Promise<void>((resolve) => statusQueue.push(resolve));
  } else {
    statusReads++;
  }
  try {
    const aborted = waited ? signal() : undefined;
    if (aborted?.aborted) throw aborted.reason;
    return await repoStatusOptions(path).queryFn();
  } finally {
    const next = statusQueue.shift();
    if (next) next();
    else statusReads--;
  }
}

const selectClass =
  "h-8 max-w-52 min-w-0 rounded-md border bg-background px-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring";

export function AllWorktreesPage({
  titlebarHost,
}: {
  titlebarHost?: HTMLElement | null;
} = {}) {
  const t = useT();
  const { settings, repos, reads, entries, loading, fetching, failed } =
    useListedWorktrees();
  const activity = useActiveAgentEdits();
  const currentRepoPath = useUiStore((state) => state.repoPath);
  const openWorktree = useOpenWorktree();
  const removals = useWorktreeRemovalStore((state) => state.byRepo);
  const busyPaths = new Set(
    Object.values(removals).flatMap((rows) => Object.keys(rows).map(normPath)),
  );
  const [search, setSearch] = useState("");
  const [repository, setRepository] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [sort, setSort] = useState<Sort>("newest");
  const [limit, setLimit] = useState(WORKTREE_PAGE_SIZE);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<RecentWorktree | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const searchChanged = useRef(false);

  const query = search.trim().toLowerCase();
  const candidates = entries.filter(
    ({ repo, worktree }) =>
      (!repository || normPath(repo.path) === repository) &&
      (status !== "locked" || worktree.isLocked) &&
      `${repoDisplayName(repo)} ${repo.path} ${worktree.branch ?? ""} ${worktree.path}`
        .toLowerCase()
        .includes(query),
  );
  if (sort === "oldest")
    candidates.sort(
      (a, b) =>
        (a.commitMs ?? Number.POSITIVE_INFINITY) -
        (b.commitMs ?? Number.POSITIVE_INFINITY),
    );
  const statusFiltering = status === "clean" || status === "changed";
  const inspected = statusFiltering ? candidates : candidates.slice(0, limit);
  const busy = inspected.map(
    ({ worktree }) =>
      busyPaths.has(normPath(worktree.path)) ||
      isWorktreePromoting(worktree.path),
  );
  const statuses = useQueries({
    queries: inspected.map(({ worktree }, index) => ({
      ...repoStatusOptions(worktree.path),
      queryFn: (context) => boundedStatus(worktree.path, () => context.signal),
      retry: false,
      enabled: !busy[index],
    })),
  });
  const statusPending = statuses.some(
    (read, index) => !busy[index] && (read.isPending || read.isFetching),
  );
  const statusFailed = statuses.some(
    (read, index) => busy[index] || read.isError,
  );
  const statusComplete = statuses.some(
    (read, index) => !busy[index] && read.isSuccess,
  );
  const matches = statusFiltering
    ? candidates.filter((_, index) => {
        const read = statuses[index];
        if (busy[index] || read.isError || !read.data) return false;
        return Boolean(read.data.entries.length) === (status === "changed");
      })
    : candidates;
  const shown = matches.slice(0, limit);
  const paging = useWorktreeTablePaging({
    limit,
    total: matches.length,
    setLimit,
    global: true,
  });

  // Aggregate API outcomes, never record repositories, queries, paths or payloads.
  useEffect(() => {
    if (!loading && !fetching) {
      recordDiagnostic(
        failed
          ? entries.length
            ? "all_worktrees_listing_partial"
            : "all_worktrees_listing_failed"
          : "all_worktrees_listing_loaded",
      );
    }
  }, [loading, fetching, failed, entries.length]);
  useEffect(() => {
    if (inspected.length && !statusPending) {
      recordDiagnostic(
        statusFailed
          ? statusComplete
            ? "all_worktrees_status_partial"
            : "all_worktrees_status_failed"
          : "all_worktrees_status_loaded",
      );
    }
  }, [inspected.length, statusPending, statusFailed, statusComplete]);

  function resetPage() {
    paging.reset();
    setHighlighted(null);
  }

  function applyFilter(change: () => void) {
    recordDiagnostic("all_worktrees_filter_started");
    change();
    resetPage();
    recordDiagnostic("all_worktrees_filter_applied");
  }

  async function refresh() {
    recordDiagnostic("all_worktrees_refresh_started");
    setRefreshing(true);
    try {
      const results = await Promise.allSettled([
        settings.refetch(),
        ...reads.map((read) => read.refetch()),
        ...statuses
          .filter((_, index) => !busy[index])
          .map((read) => read.refetch()),
      ]);
      const failedCount = results.filter(
        (result) => result.status === "rejected" || result.value.isError,
      ).length;
      recordDiagnostic(
        failedCount === 0
          ? "all_worktrees_refresh_succeeded"
          : failedCount === results.length
            ? "all_worktrees_refresh_failed"
            : "all_worktrees_refresh_partial",
      );
    } finally {
      setRefreshing(false);
    }
  }

  const keyNav = listKeyboardNav({
    items: shown,
    activeIndex: shown.findIndex((entry) => entry.key === highlighted),
    rowKey: (entry) => entry.worktree.path,
    rowAttr: "data-wt-page-path",
    onActivate: (entry) => setHighlighted(entry.key),
  });

  async function open(entry: RecentWorktree, tab: "changes" | "worktrees") {
    recordDiagnostic("all_worktrees_open_started");
    const result = await openWorktree(entry.worktree.path, undefined, { tab });
    recordDiagnostic(
      result ? "all_worktrees_open_succeeded" : "all_worktrees_open_failed",
    );
  }

  return (
    <section
      aria-label={t("All worktrees")}
      className="ge-worktrees-page flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      <WorkspaceToolbar host={titlebarHost}>
        <div className="ge-repo-library-toolbar ge-workbench-toolbar ge-all-worktrees-toolbar flex min-w-0 flex-1 items-center gap-2">
          <div className="relative min-w-0 max-w-sm flex-1">
            <MagnifyingGlassIcon
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-2 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              className="ge-workbench-control h-8 rounded-md pl-7"
              aria-label={t("Search repo, branch or path")}
              placeholder={t("Search repo, branch or path")}
              value={search}
              onChange={(event) => {
                if (!searchChanged.current) {
                  recordDiagnostic("all_worktrees_filter_started");
                  searchChanged.current = true;
                }
                setSearch(event.target.value);
                resetPage();
              }}
              onBlur={() => {
                if (searchChanged.current) {
                  recordDiagnostic("all_worktrees_filter_applied");
                  searchChanged.current = false;
                }
              }}
            />
          </div>
          <select
            className={`ge-workbench-control ${selectClass}`}
            aria-label={t("Filter repositories")}
            value={repository}
            onChange={(event) =>
              applyFilter(() => setRepository(event.target.value))
            }
          >
            <option value="">{t("All repositories")}</option>
            {repos.map((repo) => (
              <option
                key={normPath(repo.path)}
                value={normPath(repo.path)}
                title={repo.path}
              >
                {repoDisplayName(repo)} · {repo.path}
              </option>
            ))}
          </select>
          <select
            className={`ge-workbench-control ${selectClass}`}
            aria-label={t("Filter worktree status")}
            value={status}
            onChange={(event) =>
              applyFilter(() => setStatus(event.target.value as StatusFilter))
            }
          >
            <option value="all">{t("All statuses")}</option>
            <option value="clean">{t("Clean")}</option>
            <option value="changed">{t("Changed")}</option>
            <option value="locked">{t("Locked")}</option>
          </select>
          <div className="ml-auto flex items-center gap-2">
            <select
              className={`ge-workbench-control ${selectClass}`}
              aria-label={t("Sort worktrees")}
              value={sort}
              onChange={(event) =>
                applyFilter(() => setSort(event.target.value as Sort))
              }
            >
              <option value="newest">{t("Newest HEAD first")}</option>
              <option value="oldest">{t("Oldest HEAD first")}</option>
            </select>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label={t("Refresh worktrees")}
              title={t("Refresh worktrees")}
              disabled={refreshing || fetching}
              onClick={() => void refresh()}
            >
              <ArrowsClockwiseIcon
                aria-hidden
                className={
                  refreshing || fetching
                    ? "motion-safe:animate-spin"
                    : undefined
                }
              />
            </Button>
          </div>
        </div>
      </WorkspaceToolbar>
      <div
        className="flex min-h-0 w-full flex-1 flex-col gap-2 px-2 pb-2"
        data-workspace-toolbar-align=""
      >
        {failed && (
          <p role="status" className="text-xs text-muted-foreground">
            {t("Couldn't load some worktrees. Showing available worktrees.")}
          </p>
        )}
        {statusFiltering && statusPending && (
          <p role="status" className="text-xs text-muted-foreground">
            {t("Checking worktree statuses…")}
          </p>
        )}
        {statusFiltering && statusFailed && (
          <p role="status" className="text-xs text-muted-foreground">
            {t("Some worktree statuses are unavailable. Refresh to retry.")}
          </p>
        )}
        <WorktreeTableViewport
          viewportRef={paging.viewportRef}
          onScroll={paging.loadNearBottom}
          label={t("All worktrees")}
        >
          <div className="ge-worktrees-grid ge-worktrees-grid-all ge-worktrees-heading sticky top-0 z-10 px-3 py-2 text-2xs font-medium tracking-wide uppercase">
            <span>{t("Repository")}</span>
            <span>{t("Branch / worktree")}</span>
            <span>{t("Local path")}</span>
            <span>{t("Working status")}</span>
            <span>HEAD</span>
            <span>{t("Last updated")}</span>
            <span className="min-w-40">{t("Actions")}</span>
          </div>
          <ul onKeyDown={keyNav}>
            {shown.map((entry) => (
              <WorktreeEntry
                key={entry.key}
                tree={entry.worktree}
                repositoryName={repoDisplayName(entry.repo)}
                repoPath={entry.ownerPath}
                currentRepoPath={currentRepoPath}
                removeBlockedReason={
                  sameCheckout(entry.ownerPath, entry.worktree.path)
                    ? t("Could not determine the main workspace.")
                    : undefined
                }
                onFocus={() => setHighlighted(entry.key)}
                onOpen={() => void open(entry, "worktrees")}
                onShowChanges={() => void open(entry, "changes")}
                activity={activity.filter((event) =>
                  sameCheckout(event.worktreePath, entry.worktree.path),
                )}
                onRemove={() => {
                  recordDiagnostic("all_worktrees_removal_preview_started");
                  setDeleting(entry);
                }}
              />
            ))}
          </ul>
          {loading && shown.length === 0 && (
            <LoadingRegion name="worktrees">
              <LoadingGridRows
                columns="ge-worktrees-grid ge-worktrees-grid-all"
                className="ge-worktree-row min-h-14 px-3 py-2.5"
                cellClasses={["", "", "", "", "", "", ""]}
              />
            </LoadingRegion>
          )}
          {loading && shown.length > 0 && (
            <p
              role="status"
              className="px-3 py-1 text-xs text-muted-foreground"
            >
              {t("Loading worktrees…")}
            </p>
          )}
          {!loading &&
            !(statusFiltering && statusPending) &&
            shown.length === 0 && (
              <p className="p-3 text-xs text-muted-foreground">
                {t("No matching worktrees.")}
              </p>
            )}
        </WorktreeTableViewport>
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs tabular-nums text-muted-foreground">
            {t("Showing {shown} of {total} linked worktrees")
              .replace("{shown}", String(shown.length))
              .replace("{total}", String(matches.length))}
          </p>
        </div>
        <p className="text-xs text-muted-foreground">
          {t(
            "Removing a linked checkout keeps its Git branch. Switch away before removing the current worktree.",
          )}
        </p>
      </div>
      {deleting && (
        <DeleteWorktreeDialog
          key={deleting.key}
          repoPath={deleting.ownerPath}
          worktree={deleting.worktree}
          onClose={() => {
            recordDiagnostic("all_worktrees_removal_preview_closed");
            setDeleting(null);
            void refresh();
          }}
          previewChanges
        />
      )}
    </section>
  );
}
