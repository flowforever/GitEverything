import { type ReactNode, useId, useState } from "react";
import { ResizeSeparator } from "@/components/resize-separator";
import { Input } from "@/components/ui/input";
import { CommitsList } from "@/features/conversations/CommitsList";
import { DiffPlaceholder } from "@/features/diff/DiffPlaceholder";
import { ReviewJiraText } from "@/features/issues/ReviewJiraLinks";
import type { PrCommitOut, RemoteLens } from "@/lib/git/types";
import { useContainerWidth } from "@/lib/use-container-width";
import { PrCommitDetail } from "./PrCommitDetail";

/** The list and split remain mounted during commit selection; only the exact
 * commit query and its file identity retarget. Neither selection reads nor
 * resizing mutate the checkout or provider. */
export function PrCommitsWorkspace({
  repoPath,
  number,
  commits,
  selected,
  onSelect,
  notice,
  emptyMessage,
  canCommentCommits,
  remoteLabel,
  provider,
  lens,
}: {
  repoPath: string;
  number: number;
  commits: PrCommitOut[];
  selected?: PrCommitOut;
  onSelect: (oid: string) => void;
  notice: ReactNode;
  emptyMessage?: string;
  canCommentCommits: boolean;
  remoteLabel: string;
  provider: "github" | "gitlab" | "bitbucket";
  lens: RemoteLens;
}) {
  const [measure, width] = useContainerWidth<HTMLDivElement>();
  const railId = useId();
  const [preferredWidth, setPreferredWidth] = useState(312);
  const [filter, setFilter] = useState("");
  const stacked = width !== null && width > 0 && width < 440;
  const maxWidth =
    width !== null && width > 0 ? Math.max(0, Math.min(500, width - 240)) : 500;
  const minWidth = Math.min(160, maxWidth);
  const actualWidth = Math.min(maxWidth, Math.max(minWidth, preferredWidth));
  const query = filter.trim().toLocaleLowerCase();
  // Remote commits are the provider's already-loaded set, not local history.
  const visible = commits.filter((c) =>
    [c.oid, c.headline, c.author, c.messageBody ?? ""].some((v) =>
      v.toLocaleLowerCase().includes(query),
    ),
  );
  return (
    <div
      ref={measure}
      className="ge-mr-commits-workspace flex min-h-0 min-w-0 flex-1"
      data-stacked={stacked || undefined}
    >
      <aside
        id={railId}
        aria-label="MR commit navigation"
        className="ge-mr-commits-rail ge-history-list relative flex min-h-0 min-w-0 shrink-0 flex-col"
        style={stacked ? undefined : { width: actualWidth }}
      >
        <div className="ge-repo-library-toolbar">
          <Input
            aria-label="Filter loaded commits"
            placeholder="Filter loaded commits"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            autoComplete="off"
            className="h-7"
          />
        </div>
        {notice}
        {visible.length > 0 && (
          <div className="ge-history-columns ge-mr-commit-columns" aria-hidden>
            <span>Commit</span>
            <span>Author</span>
            <span className="ge-history-date">Date</span>
          </div>
        )}
        <CommitsList
          commits={visible.map((c) => ({
            id: c.oid,
            subject: c.headline,
            linkedSubject: <ReviewJiraText text={c.headline} />,
            shortSha: c.oid.slice(0, 7),
            author: c.author,
            date: c.date,
          }))}
          selectedId={selected?.oid ?? null}
          onSelect={onSelect}
          rail
          emptyMessage={
            query
              ? "No matching loaded commits"
              : (emptyMessage ?? "No commits")
          }
        />
        {!stacked && maxWidth > minWidth && (
          <ResizeSeparator
            label="Resize MR commit navigation"
            controls={railId}
            value={actualWidth}
            min={minWidth}
            max={maxWidth}
            className="-right-1 gd-resize-separator--quiet"
            step={8}
            onValueChange={setPreferredWidth}
          />
        )}
      </aside>
      {selected ? (
        <PrCommitDetail
          repoPath={repoPath}
          number={number}
          commit={selected}
          canCommentCommits={canCommentCommits}
          remoteLabel={remoteLabel}
          provider={provider}
          lens={lens}
        />
      ) : (
        <div className="min-w-0 flex-1">
          <DiffPlaceholder message="Select a commit to see its changes" />
        </div>
      )}
    </div>
  );
}
