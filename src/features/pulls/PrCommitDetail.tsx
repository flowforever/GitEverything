import { CopyIcon } from "@phosphor-icons/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CommitAuthorAvatar } from "@/components/commit-author-avatar";
import { DetailRailRow } from "@/components/detail-rail";
import { RelativeTime } from "@/components/relative-time";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DegradedListNotice,
  useRetryFocusRescue,
} from "@/features/conversations/ConversationListPanel";
import {
  detailNoticeMessage,
  offlinePendingMessage,
  refreshFailed,
  resolveDetailPane,
} from "@/features/conversations/remote-section-state";
import { DiffPlaceholder } from "@/features/diff/DiffPlaceholder";
import { DiffContent, type LineWidget } from "@/features/diff/DiffSurfaceLazy";
import {
  FileSlots,
  keyedPaneView,
  placeholderPaneView,
  type SlotRead,
  useFileSlots,
  useSlotRead,
  useSlotWidget,
} from "@/features/diff/file-slot";
import { isMarkdownPath } from "@/features/diff/markdown-preview";
import { CommitFilesRail } from "@/features/history/CommitFilesRail";
import { CommitOverview } from "@/features/history/HistoryCommitOverview";
import { ReviewJiraText } from "@/features/issues/ReviewJiraLinks";
import { WorktreeFilePreview } from "@/features/repository/WorktreeFilePreview";
import { copyText } from "@/lib/clipboard";
import { recordMarkdownPreviewDiagnostic } from "@/lib/diagnostics";
import { presentError } from "@/lib/error-summary";
import { sectionIsBinary, splitUnifiedDiff } from "@/lib/git/diff-split";
import {
  useCommitComments,
  useCommitParents,
  useObjectsPresent,
  usePrCommitDiff,
} from "@/lib/git/queries";
import type {
  CommitCommentOut,
  PrCommitOut,
  RemoteLens,
} from "@/lib/git/types";
import { useUiStore } from "@/lib/stores/ui";
import { parseableDate } from "@/lib/time";
import {
  CommitComments,
  CommitLineComposer,
  type DiffSections,
  useCommitLineAnchors,
} from "./CommitComments";

interface PrCommitDetailProps {
  repoPath: string;
  /** PR number. */
  number: number;
  commit: PrCommitOut;
  canCommentCommits: boolean;
  /** "GitHub" | "GitLab" | "Bitbucket" — for provider-named copy. */
  remoteLabel: string;
  /** The forge provider, for the line-comment composer's anchoring (GitHub needs
   *  a diff `position`; GitLab/Bitbucket anchor by line). Defaults to "github". */
  provider?: "github" | "gitlab" | "bitbucket";
  /** The origin|upstream lens the parent PR view resolved. */
  lens: RemoteLens;
}

/** Adds/deletions in one file's unified-diff section (its `+`/`-` body lines,
 *  excluding the `+++`/`---` file headers). */
function countChanges(section: string): { added: number; deleted: number } {
  let added = 0;
  let deleted = 0;
  for (const line of section.split("\n")) {
    if (line.startsWith("+++") || line.startsWith("---")) continue;
    if (line.startsWith("+")) added += 1;
    else if (line.startsWith("-")) deleted += 1;
  }
  return { added, deleted };
}

/**
 * The remote commit-detail surface for a PR's Commits tab drill-in: subject +
 * full message body, a changed-file sidebar with arrow-key nav, the selected
 * file's diff (with any line-anchored commit comments rendered inline), and the
 * whole-commit comment thread + composer. Read-only on the commit itself — a
 * remote commit may not exist locally, so no amend/checkout/revert/cherry-pick.
 *
 * The parent (P5) wires this into the PR view; it never touches those files.
 */
export function PrCommitDetail({
  repoPath,
  number,
  commit,
  canCommentCommits,
  remoteLabel,
  provider = "github",
  lens,
}: PrCommitDetailProps) {
  const diff = usePrCommitDiff(repoPath, number, commit.oid, lens);
  const comments = useCommitComments(repoPath, commit.oid, lens);
  // Markdown preview reads the file at this commit, so it's offered only once
  // the commit is a local object (after a Check out PR or a fetch).
  const commitPresent = useObjectsPresent(repoPath, [commit.oid]);

  const sections = useMemo(
    () => splitUnifiedDiff(diff.data ?? ""),
    [diff.data],
  );
  const files = useMemo(
    () =>
      [...sections.entries()].map(([path, section]) => ({
        path,
        section,
        ...countChanges(section),
        isBinary: sectionIsBinary(section),
      })),
    [sections],
  );

  // The ordinary forge commit patch compares one parent. Do not guess a merge
  // parent or substitute a working branch. Only read parents for Markdown.
  const readParent =
    commitPresent.data === true &&
    files.some((file) => isMarkdownPath(file.path));
  const parents = useCommitParents(
    repoPath,
    commitPresent.data === true ? commit.oid : null,
  );
  useEffect(() => {
    if (readParent && parents.isFetching)
      recordMarkdownPreviewDiagnostic("read", "old", "started");
  }, [readParent, parents.isFetching]);
  useEffect(() => {
    if (readParent && !parents.isFetching && !parents.isPending)
      recordMarkdownPreviewDiagnostic(
        "read",
        "old",
        parents.isError ? "failed" : "success",
      );
  }, [readParent, parents.isFetching, parents.isPending, parents.isError]);
  const previous =
    !parents.isPlaceholderData && parents.data?.length === 1
      ? parents.data[0].hash
      : undefined;
  const [sourceChoice, setSourceChoice] = useState<{
    scope: string;
    path: string;
  } | null>(null);
  const sourceScope = JSON.stringify([repoPath, number, lens, commit.oid]);
  const sourcePath =
    sourceChoice?.scope === sourceScope ? sourceChoice.path : null;
  const pickSource = (path: string | null) => {
    if (path) useUiStore.getState().noteUserInteraction();
    setSourceChoice(path ? { scope: sourceScope, path } : null);
  };
  const [selectedFile, setSelectedFile] = useState<{
    scope: string;
    path: string;
  } | null>(null);
  const selectedPath =
    selectedFile?.scope === sourceScope ? selectedFile.path : null;
  // Default to the first file until the user picks one (derived, so there's no
  // empty-selection frame while an effect catches up).
  const effectivePath =
    selectedPath && files.some((f) => f.path === selectedPath)
      ? selectedPath
      : (files[0]?.path ?? null);
  // A user file pick, noted first so a pending continuation (a markdown
  // `#N` lookup) strands; the automatic selections stay silent.
  const pickPath = (path: string) => {
    useUiStore.getState().noteUserInteraction();
    pickSource(null);
    setSelectedFile({ scope: sourceScope, path });
  };

  // The file's diff swaps through the pane's two-slot hold, within this
  // commit; another one re-targets the shown slot in place.
  const commitScope = JSON.stringify([repoPath, number, lens, commit.oid]);
  const diffTarget = effectivePath
    ? keyedPaneView(repoPath, commitScope, effectivePath, effectivePath)
    : placeholderPaneView(commitScope);
  const diffSlots = useFileSlots(diffTarget);

  // A failed or parked refresh keeps the loaded commit under a notice; only a
  // read with nothing loaded replaces the rail and pane.
  const pane = resolveDetailPane({
    pending: diff.isPending,
    error: diff.isError,
    hasData: diff.data !== undefined,
    paused: diff.isPaused,
    fetching: diff.isFetching,
  });
  const failed = refreshFailed(diff);
  const [changesScope, setChangesScope] = useState<string | null>(null);
  const [lastCommitScope, setLastCommitScope] = useState(commitScope);
  if (lastCommitScope !== commitScope) {
    setLastCommitScope(commitScope);
    setChangesScope(null);
  }
  const showChanges = changesScope === commitScope;
  const notice = (
    <DegradedListNotice
      noun="this commit's changes"
      degraded={
        pane === "content-degraded" || pane === "error" || pane === "offline"
      }
      message={
        pane === "offline"
          ? offlinePendingMessage("this commit's changes")
          : pane === "error"
            ? `Could not load this commit's changes: ${presentError(diff.error).summary}`
            : detailNoticeMessage({
                noun: "commit's changes",
                isError: failed,
                stale: false,
              })
      }
      onRetry={failed ? () => void diff.refetch() : undefined}
    />
  );
  // The root survives every arm, so a Retry that swaps the error arm for the
  // skeleton lands focus there instead of on <body>.
  const { hostRef, retryRef } = useRetryFocusRescue(
    pane === "error" && diff.isError,
  );
  // Degraded content is the same arm, so a failed or recovered refresh never
  // moves focus.
  const arm = pane === "content-degraded" ? "content" : pane;
  // An arm swap or record switch that unmounts the focused node would drop
  // focus to <body>; land it on the host. Change-only, so a mount never takes
  // focus from elsewhere.
  const focusHost = useRef<HTMLDivElement | null>(null);
  const viewFrame = `${arm}:${commitScope}:${showChanges}`;
  const lastViewFrame = useRef(viewFrame);
  useLayoutEffect(() => {
    if (lastViewFrame.current === viewFrame) return;
    lastViewFrame.current = viewFrame;
    if (document.activeElement === document.body)
      focusHost.current?.focus({ preventScroll: true });
  }, [viewFrame]);

  if (!showChanges) {
    return (
      <div
        ref={focusHost}
        tabIndex={-1}
        className="ge-mr-selected-commit flex min-h-0 min-w-0 flex-1 flex-col outline-none"
        data-mr-commit-oid={commit.oid}
      >
        <CommitOverview
          identity={commitScope}
          hash={commit.oid}
          commit={{
            subject: <ReviewJiraText text={commit.headline} />,
            author: commit.author,
            date: commit.date,
            body: commit.messageBody ? (
              <ReviewJiraText text={commit.messageBody} />
            ) : null,
          }}
          changed={diff.data === undefined ? null : files}
          filesError={diff.isError}
          ready={diff.data !== undefined}
          parentRows={
            commitPresent.data === true &&
            !parents.isPlaceholderData &&
            parents.isSuccess
              ? parents.data
              : null
          }
          parentsError={parents.isError}
          parentsUnavailable={
            commitPresent.data !== true && !commitPresent.isPending
          }
          notice={notice}
          onOpen={(path) => {
            if (path) pickPath(path);
            setChangesScope(commitScope);
          }}
        />
      </div>
    );
  }

  return (
    <div
      ref={(node) => {
        hostRef(node);
        focusHost.current = node;
      }}
      tabIndex={-1}
      className="ge-commit-detail ge-mr-selected-commit flex h-full min-h-0 min-w-0 flex-1 flex-col outline-none"
      data-mr-commit-oid={commit.oid}
    >
      <div className="ge-repo-library-toolbar flex shrink-0 items-center">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label="Back to commit details"
          onClick={() => setChangesScope(null)}
        >
          Back to commit details
        </Button>
      </div>
      <header className="ge-commit-header">
        <h2 className="ge-commit-subject text-base font-semibold">
          <ReviewJiraText text={commit.headline} />
        </h2>
        <div className="ge-commit-meta flex min-w-0 flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <CommitAuthorAvatar name={commit.author} email="" />
          <span>{commit.author}</span>
          {/* Separator and date are one unit: an unparseable date renders
              nothing, and a lone bullet would dangle beside it. */}
          {parseableDate(commit.date) && (
            <>
              <span>•</span>
              <span>
                <RelativeTime date={commit.date} />
              </span>
            </>
          )}
          <span>•</span>
          <button
            type="button"
            className="inline-flex items-center gap-1 font-mono hover:text-foreground"
            onClick={() => copyText(commit.oid, "SHA copied")}
            title="Copy full SHA"
          >
            {commit.oid.slice(0, 7)}
            <CopyIcon className="size-3" />
          </button>
        </div>
        {commit.messageBody && (
          <pre className="ge-commit-body max-h-24 overflow-y-auto font-mono text-xs whitespace-pre-wrap text-muted-foreground">
            <ReviewJiraText text={commit.messageBody} />
          </pre>
        )}
      </header>

      <DetailRailRow>
        {diff.data !== undefined && (
          <CommitFilesRail
            repoPath={repoPath}
            hash={commit.oid}
            files={files}
            effectivePath={sourcePath ?? effectivePath}
            onDiff={pickPath}
            onSource={pickSource}
            available={commitPresent.data === true}
          />
        )}
        <div className="ge-mr-selected-commit-diff flex min-h-0 flex-1 flex-col">
          {(() => {
            switch (pane) {
              case "skeleton":
                return (
                  <div className="space-y-3 p-4">
                    <Skeleton className="h-4 w-1/3" />
                    <Skeleton className="h-32 w-full" />
                  </div>
                );
              case "offline":
                return (
                  <DiffPlaceholder
                    message={offlinePendingMessage("this commit's changes")}
                  />
                );
              case "error":
                return (
                  <DiffPlaceholder
                    message="Could not load this commit's changes"
                    action={
                      diff.isError ? (
                        <div className="flex flex-col items-center gap-2">
                          <p className="max-w-md text-center text-xs">
                            {presentError(diff.error).summary}
                          </p>
                          <Button
                            ref={retryRef}
                            variant="outline"
                            size="sm"
                            className="cursor-pointer"
                            onClick={() => void diff.refetch()}
                          >
                            Retry
                          </Button>
                        </div>
                      ) : undefined
                    }
                  />
                );
              case "content":
              case "content-degraded":
                return (
                  <>
                    <DegradedListNotice
                      noun="this commit's changes"
                      degraded={pane === "content-degraded"}
                      // The diff is keyed on this commit alone and serves no
                      // placeholder, so the retained patch is always its own.
                      message={detailNoticeMessage({
                        noun: "commit's changes",
                        isError: failed,
                        stale: false,
                      })}
                      onRetry={failed ? () => void diff.refetch() : undefined}
                      className="shrink-0 border-b px-4 py-1.5"
                    />
                    <main className="flex min-h-0 min-w-0 flex-1 flex-col">
                      <div className="min-h-0 flex-1">
                        {sourcePath ? (
                          <WorktreeFilePreview
                            key={sourceScope + sourcePath}
                            repoPath={repoPath}
                            revision={commit.oid}
                            symbolChangedPaths={files.map((file) => file.path)}
                            path={sourcePath}
                            embedded
                          />
                        ) : (
                          <FileSlots
                            slots={diffSlots}
                            target={diffTarget}
                            busy={diffSlots.holding || diffSlots.read.loading}
                          >
                            {(view) =>
                              view.kind === "file" ? (
                                <PrCommitFileDiffSlot
                                  key={JSON.stringify([commitScope, view.file])}
                                  repoPath={repoPath}
                                  sha={commit.oid}
                                  path={view.file}
                                  sections={sections}
                                  comments={comments.data}
                                  canComment={canCommentCommits}
                                  provider={provider}
                                  lens={lens}
                                  previewRev={
                                    commitPresent.data === true
                                      ? commit.oid
                                      : undefined
                                  }
                                  previewOldRev={previous}
                                  reportRead={diffSlots.reportRead}
                                />
                              ) : (
                                <DiffPlaceholder message="No file changes in this commit" />
                              )
                            }
                          </FileSlots>
                        )}
                      </div>
                    </main>
                  </>
                );
            }
          })()}
          <CommitComments
            repoPath={repoPath}
            sha={commit.oid}
            canComment={canCommentCommits}
            remoteLabel={remoteLabel}
            diffSections={sections}
            // A failed refresh keeps this commit's own patch, which
            // still resolves.
            diffReady={diff.data !== undefined}
            selectedPath={sourcePath ? null : effectivePath}
            selectedBinary={sectionIsBinary(
              sections.get(effectivePath ?? "") ?? "",
            )}
            onSelectFile={pickPath}
            lens={lens}
            enabled={diff.data !== undefined}
            held={diff.data === undefined}
          />
        </div>
      </DetailRailRow>
    </div>
  );
}

/** One file's diff in the commit's pane slot: its section of the commit's
 *  patch, with the comments anchored to it and its own line composer, so a
 *  held file never shows the next one's. */
function PrCommitFileDiffSlot({
  repoPath,
  sha,
  path,
  sections,
  comments,
  canComment,
  provider,
  lens,
  previewRev,
  previewOldRev,
  reportRead,
}: {
  repoPath: string;
  sha: string;
  path: string;
  sections: DiffSections;
  comments: CommitCommentOut[] | undefined;
  canComment: boolean;
  provider: "github" | "gitlab" | "bitbucket";
  lens: RemoteLens;
  previewRev: string | undefined;
  previewOldRev?: string;
  reportRead: (read: SlotRead) => void;
}) {
  // The patch is in memory: never a placeholder, never pending.
  useSlotRead(reportRead, { isPlaceholderData: false, isPending: false });
  const section = sections.get(path);
  // Line-anchored comments on this file that resolve to a new-side line
  // render inline in the diff; ones that can't resolve fall back to the
  // CommitComments labelled group. Grouping + range chips live in the shared hook.
  const lineAnchors = useCommitLineAnchors(comments, sections, path, {
    provider,
    repoPath,
    lens,
  });
  // Line-anchored comment creation: when the viewer can comment, clicking a diff
  // line opens the inline composer below it. Anchored to this file's section
  // (GitHub recovers the diff `position` from it). Absent otherwise, so the diff
  // stays read-only exactly as before.
  const widget = useMemo<LineWidget | undefined>(() => {
    if (!canComment) return undefined;
    return {
      enabled: true,
      render: ({ side, line, fromLine, onClose }) => (
        <CommitLineComposer
          repoPath={repoPath}
          sha={sha}
          path={path}
          side={side}
          line={line}
          fromLine={fromLine}
          provider={provider}
          fileSection={sections.get(path)}
          onClose={onClose}
          lens={lens}
        />
      ),
    };
  }, [canComment, path, repoPath, sha, provider, sections, lens]);
  const lineWidget = useSlotWidget(widget);
  return (
    <DiffContent
      filePath={path}
      data={
        section === undefined
          ? undefined
          : {
              filePath: path,
              text: section,
              isBinary: sectionIsBinary(section),
              isTruncated: false,
            }
      }
      isPending={false}
      isError={false}
      repoPath={repoPath}
      previewRev={previewRev}
      previewOldRev={previewOldRev}
      contentRevs={
        previewRev && previewOldRev
          ? { oldRev: previewOldRev, newRev: previewRev }
          : undefined
      }
      anchorCommit={sha}
      lineAnchors={lineAnchors}
      lineWidget={lineWidget}
    />
  );
}
