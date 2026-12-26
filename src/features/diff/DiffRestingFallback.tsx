import {
  LoadingBlock,
  LoadingCodeRows,
  LoadingRegion,
} from "@/components/workspace-loading";
import { statusReadFailed } from "@/features/repository/StatusReadError";
import { useRepoStatus } from "@/lib/git/queries";
import { DiffPlaceholder } from "./DiffPlaceholder";
import { restingDiffMessage } from "./diff-resting-message";

/**
 * The Changes pane while DiffViewer's chunk loads: the same geometry and
 * message as its settled no-selection state, so the reveal changes nothing on
 * screen. Must not import DiffViewer or DiffSurface, or the split undoes.
 */
export function DiffRestingFallback({ repoPath }: { repoPath: string }) {
  const status = useRepoStatus(repoPath);
  if (status.isPending && !statusReadFailed(status))
    return <RestingDiffLoading />;
  return (
    <div className="relative h-full">
      {/* A sibling of the busy region, never inside it: aria-busy suppresses
          its descendants' live announcements. */}
      <span role="status" className="sr-only">
        Loading the diff…
      </span>
      <div className="h-full" aria-busy>
        <DiffPlaceholder
          message={restingDiffMessage(
            status.isPending,
            status.data?.entries.length ?? 0,
            statusReadFailed(status),
          )}
        />
      </div>
    </div>
  );
}

/** No file identity is claimed before repository status resolves. */
export function RestingDiffLoading() {
  return (
    <LoadingRegion
      name="repository changes"
      className="flex h-full min-h-0 flex-col overflow-hidden"
    >
      <div
        data-diff-path-row
        className="flex h-8 shrink-0 items-center justify-between"
      >
        <LoadingBlock className="h-3 w-40" />
        <LoadingBlock className="h-5 w-20" />
      </div>
      <LoadingCodeRows />
    </LoadingRegion>
  );
}
