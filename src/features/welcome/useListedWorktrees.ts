import { useQueries } from "@tanstack/react-query";
import { normPath } from "@/lib/git/path";
import {
  USER_WORKTREES_STALE_TIME,
  userWorktreesPeekOptions,
} from "@/lib/git/queries";
import { useSettings } from "@/lib/settings/queries";
import { listedWorktrees } from "./recent-worktrees";

export function useListedWorktrees() {
  const settings = useSettings();
  const seen = new Set<string>();
  const repos = (settings.data?.recentRepos ?? []).filter((repo) => {
    const key = normPath(repo.path);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const reads = useQueries({
    queries: repos.map((repo) => ({
      ...userWorktreesPeekOptions(repo.path),
      staleTime: USER_WORKTREES_STALE_TIME,
    })),
  });
  const entries = listedWorktrees(
    repos.map((repo, index) => ({ repo, worktrees: reads[index].data ?? [] })),
  );
  return {
    settings,
    repos,
    reads,
    entries,
    loading: settings.isPending || reads.some((read) => read.isPending),
    fetching: settings.isFetching || reads.some((read) => read.isFetching),
    failed: settings.isError || reads.some((read) => read.isError),
  };
}
