import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CommitAuthorAvatar } from "@/components/commit-author-avatar";
import { PathText } from "@/components/path-text";
import { RelativeTime } from "@/components/relative-time";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Spinner } from "@/components/ui/spinner";
import {
  DegradedListNotice,
  useRetryFocusRescue,
} from "@/features/conversations/ConversationListPanel";
import {
  listNotice,
  refreshFailed,
  splitInfiniteFailure,
} from "@/features/conversations/remote-section-state";
import { DiffPlaceholder } from "@/features/diff/DiffPlaceholder";
import { DiffContent } from "@/features/diff/DiffSurfaceLazy";
import {
  FileSlots,
  keyedPaneView,
  placeholderPaneView,
  type SlotRead,
  useFileSlots,
  useSlotRead,
} from "@/features/diff/file-slot";
import { presentError } from "@/lib/error-summary";
import { gitStatus } from "@/lib/git/api/status";
import { useCommitAuthorAvatarIndex } from "@/lib/git/queries";
import { listKeyboardNav } from "@/lib/list-keyboard-nav";
import {
  ARIA_DISABLED_CLASS,
  heldButtonRender,
} from "@/lib/use-disabled-reason";
import { cn } from "@/lib/utils";
import { CommitAssociationLinks } from "./CommitAssociationLinks";
import {
  useDiffCommitDetails,
  useDiffCommitFiles,
  useDiffHistoryFileDiff,
  useDiffPathHistory,
} from "./diff-history-query";
import {
  type DiffHistoryRequest,
  historyOid,
  historyPath,
  validatedHistoryRequest,
} from "./diff-history-request";
import { dedupeByHash } from "./file-history-entries";
import { CommitOverview } from "./HistoryCommitOverview";
import { useHistoryDialogSize } from "./history-dialog-size";

type Props = Omit<DiffHistoryRequest, "revision" | "kind"> & {
  revision?: string;
  kind?: DiffHistoryRequest["kind"];
  open: boolean;
  onOpenChange: (open: boolean) => void;
};
/** An exact immutable file/folder history, also the live local menu's entry.
 * A live menu first freezes actual checkout HEAD; historical callers never
 * fall back to HEAD if their revision is absent or invalid. */
export function FileHistoryDialog(props: Props) {
  if (!props.open) return null;
  return (
    <HistorySession
      key={JSON.stringify([
        props.repoPath,
        props.path,
        props.revision,
        props.kind,
        props.commit,
        props.line,
        props.lens,
      ])}
      {...props}
    />
  );
}
function HistorySession({
  repoPath,
  path,
  open,
  onOpenChange,
  revision,
  kind = "file",
  commit,
  line,
  lens = "origin",
}: Props) {
  const resize = useHistoryDialogSize();
  const [pinned, setPinned] = useState<string | null>(revision ?? null);
  const [pinFailed, setPinFailed] = useState(
    revision !== undefined && !historyOid(revision),
  );
  useEffect(() => {
    if (revision !== undefined) return;
    let alive = true;
    void gitStatus(repoPath)
      .then((status) => {
        if (!alive) return;
        if (historyOid(status.branch.oid)) setPinned(status.branch.oid);
        else setPinFailed(true);
      })
      .catch(() => {
        if (alive) setPinFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [repoPath, revision]);
  const request = validatedHistoryRequest({
    repoPath,
    path,
    revision: pinned,
    kind,
    commit,
    line,
    lens,
  });
  const fileLog = useDiffPathHistory(request);
  // Batch-resolve commit-author avatars (GitHub-only; deduped by react-query with
  // the other History surfaces, so this shares one call per repo per 15min).
  useCommitAuthorAvatarIndex(repoPath);
  // Offset pages can repeat a row when HEAD moves between fetches.
  const commits = dedupeByHash(
    fileLog.data?.pages.flatMap((page) => page.entries) ?? [],
  );
  const [selected, setSelected] = useState<string | null>(null);
  // A requested blame commit is never replaced by the newest row. Fetch the
  // immutable, bounded pages until found, cancelled by an explicit selection,
  // exhausted or failed. All comparison/navigation uses full exact hashes.
  const foundRequested = commit
    ? commits.some((c) => c.hash === commit)
    : false;
  const activeHash =
    selected ??
    (commit ? (foundRequested ? commit : null) : (commits[0]?.hash ?? null));
  const fileLogReady = fileLog.isSuccess && !fileLog.isPlaceholderData;
  const partial =
    !!fileLog.data?.pages.some((p) => p.partial) ||
    (fileLog.data?.pages.at(-1)?.hasMore === true && !fileLog.hasNextPage);
  useEffect(() => {
    if (
      commit &&
      !foundRequested &&
      !selected &&
      fileLogReady &&
      fileLog.hasNextPage &&
      !fileLog.isFetching &&
      !fileLog.isFetchNextPageError
    )
      void fileLog.fetchNextPage();
  }, [
    commit,
    foundRequested,
    selected,
    fileLogReady,
    fileLog.hasNextPage,
    fileLog.isFetching,
    fileLog.isFetchNextPageError,
    fileLog.fetchNextPage,
  ]);
  const listRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (commit && activeHash === commit && foundRequested)
      listRef.current
        ?.querySelector<HTMLElement>(`[data-hash="${commit}"]`)
        ?.scrollIntoView({ block: "nearest" });
  }, [commit, activeHash, foundRequested]);
  // The diff swaps through the pane's two-slot hold, keyed on the commit (the
  // rail is commits); the dialog's file is the entity, and a closed dialog
  // rests on the placeholder so a reopen starts fresh.
  const diffTarget =
    open && activeHash && kind === "file"
      ? keyedPaneView(repoPath, path, activeHash, activeHash)
      : placeholderPaneView(path);
  const diffSlots = useFileSlots(diffTarget);
  const name = path.split("/").pop() ?? path;

  // A failed read never reads as "No history for this {kind}.": with nothing
  // loaded it says it couldn't load, and loaded commits stay under a notice.
  const loadFailed = fileLog.data === undefined && refreshFailed(fileLog);
  const notice =
    fileLog.data === undefined
      ? null
      : listNotice({
          noun: "commits",
          ...splitInfiniteFailure(fileLog),
          offline: false,
          placeholder: false,
          hasRows: commits.length > 0,
        });
  // Retry resets the read to loading, unmounting itself; focus lands on the
  // list column.
  const { hostRef, retryRef } = useRetryFocusRescue(loadFailed);
  // Loading the last page unmounts Load more under the user's focus; land it
  // on the column too. True exactly while the button is mounted.
  const moreRescue = useRetryFocusRescue(
    commits.length > 0 && fileLog.hasNextPage,
  );

  // Arrow keys walk the commit list (single-select), mirroring HistoryPanel.
  const onListKeyDown = listKeyboardNav({
    items: commits,
    activeIndex: commits.findIndex((c) => c.hash === activeHash),
    rowKey: (c) => c.hash,
    rowAttr: "data-hash",
    onActivate: (commit) => setSelected(commit.hash),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        staticPosition
        className="flex min-h-0 flex-col overflow-hidden !max-w-none"
        style={{
          width: resize.size.width,
          height: resize.size.height,
          maxWidth: "calc(100vw - 32px)",
          maxHeight: "calc(100vh - 32px)",
        }}
        data-history-dialog=""
      >
        {resize.handles}
        <DialogHeader>
          <DialogTitle className="truncate pr-8">
            {kind === "folder" ? "Folder history of" : "History of"} {name}
          </DialogTitle>
          <DialogDescription>
            <PathText path={path} className="font-mono" />
            {kind === "folder" && (
              <span className="block">
                Recursive folder history · folder renames are not followed.
              </span>
            )}
            {line && <span className="block">Requested blame line {line}</span>}
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 gap-3">
          <div
            ref={(node) => {
              listRef.current = node;
              hostRef(node);
              moreRescue.hostRef(node);
            }}
            tabIndex={-1}
            className="flex min-h-0 w-[clamp(150px,30%,280px)] shrink-0 flex-col border outline-none"
          >
            {/* Pre-mounted, never under aria-busy: a live region created
                together with its text announces unreliably. */}
            <div role="status" className="sr-only">
              {loadFailed
                ? `Couldn't load this file's history. ${presentError(fileLog.error).summary}`
                : ""}
            </div>
            <DegradedListNotice
              noun="commits"
              degraded={notice !== null}
              message={notice?.message}
              retryLabel={notice?.retryLabel}
              onRetry={
                notice?.cause === "refresh"
                  ? () => void fileLog.refetch()
                  : undefined
              }
              className="shrink-0 border-b px-2.5 py-1.5"
            />
            {partial && (
              <p
                role="status"
                className="px-2 py-1 text-xs text-muted-foreground"
              >
                History is incomplete at the supported page limit.
              </p>
            )}
            {commit && !activeHash && fileLogReady && (
              <p
                role="status"
                className="px-2 py-1 text-xs text-muted-foreground"
              >
                {fileLog.isFetchingNextPage ||
                (!fileLog.isFetchNextPageError && fileLog.hasNextPage)
                  ? "Finding the requested commit…"
                  : "Exact requested commit not found in the available history."}
              </p>
            )}
            <ScrollArea className="min-h-0 flex-1">
              {!request ? (
                <p role="status" className="p-3 text-xs text-muted-foreground">
                  {pinFailed || pinned !== null || !historyPath(path)
                    ? "Exact history scope unavailable."
                    : "Resolving exact checkout revision…"}
                </p>
              ) : loadFailed ? (
                <div className="p-3 text-xs">
                  <p className="text-muted-foreground">
                    Couldn't load this file's history.
                  </p>
                  <p className="mt-1 text-muted-foreground">
                    {presentError(fileLog.error).summary}
                  </p>
                  <Button
                    ref={retryRef}
                    variant="outline"
                    size="sm"
                    className="mt-2 cursor-pointer"
                    onClick={() => void fileLog.refetch()}
                  >
                    Retry
                  </Button>
                </div>
              ) : fileLog.data === undefined ? (
                <div className="flex justify-center p-4">
                  <Spinner />
                </div>
              ) : commits.length === 0 ? (
                <p className="p-3 text-xs text-muted-foreground">
                  No history for this {kind}.
                </p>
              ) : (
                // Arrow-key nav lives on the focusable row buttons below; this
                // wrapper only routes their bubbled keydown to listKeyboardNav.
                <div onKeyDown={onListKeyDown}>
                  {commits.map((c) => (
                    <button
                      type="button"
                      key={c.hash}
                      data-hash={c.hash}
                      aria-current={c.hash === activeHash || undefined}
                      onClick={() => setSelected(c.hash)}
                      className={cn(
                        "flex w-full items-start gap-2 border-b px-2.5 py-2 text-left text-xs",
                        c.hash === activeHash
                          ? "bg-accent text-accent-foreground"
                          : "hover:bg-muted/60",
                      )}
                    >
                      <CommitAuthorAvatar
                        name={c.author}
                        email={c.authorEmail}
                        className="mt-0.5"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{c.subject}</p>
                        <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                          {c.author} · <RelativeTime date={c.date} />
                        </p>
                      </div>
                    </button>
                  ))}
                  {fileLog.hasNextPage && (
                    <Button
                      ref={moreRescue.retryRef}
                      variant="ghost"
                      size="xs"
                      className={cn(
                        "h-auto w-full gap-1.5 px-2.5 py-2 text-[11px] font-normal text-muted-foreground",
                        ARIA_DISABLED_CLASS,
                      )}
                      // Focusable while busy, so a press never drops focus to
                      // <body>; the button is the Load more retry too.
                      disabled={fileLog.isFetchingNextPage}
                      focusableWhenDisabled
                      render={heldButtonRender(fileLog.isFetchingNextPage)}
                      onClick={() => fileLog.fetchNextPage()}
                    >
                      {fileLog.isFetchingNextPage && (
                        <Spinner data-icon="inline-start" />
                      )}
                      Load more
                    </Button>
                  )}
                </div>
              )}
            </ScrollArea>
          </div>

          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border">
            {activeHash && kind === "folder" ? (
              <FolderHistory
                key={activeHash}
                repoPath={repoPath}
                path={path}
                hash={activeHash}
                lens={lens}
                onClose={() => onOpenChange(false)}
              />
            ) : (
              <>
                {activeHash && (
                  <HistoryCommitHeader
                    key={activeHash}
                    repoPath={repoPath}
                    hash={activeHash}
                    lens={lens}
                    onClose={() => onOpenChange(false)}
                  />
                )}
                <div className="min-h-0 flex-1 overflow-hidden">
                  <FileSlots
                    slots={diffSlots}
                    target={diffTarget}
                    busy={diffSlots.holding || diffSlots.read.loading}
                  >
                    {(view) => {
                      const entry =
                        view.kind === "file"
                          ? commits.find((c) => c.hash === view.file)
                          : undefined;
                      return entry && view.kind === "file" ? (
                        <FileHistoryDiffSlot
                          repoPath={repoPath}
                          entryPath={entry.path}
                          hash={view.file}
                          reportRead={diffSlots.reportRead}
                        />
                      ) : (
                        <DiffPlaceholder
                          message={
                            commit && !activeHash
                              ? "Exact requested commit is not yet available"
                              : "Select a commit"
                          }
                        />
                      );
                    }}
                  </FileSlots>
                </div>
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function HistoryCommitHeader({
  repoPath,
  hash,
  lens,
  onClose,
}: {
  repoPath: string;
  hash: string;
  lens: "origin" | "upstream";
  onClose: () => void;
}) {
  const detail = useDiffCommitDetails(repoPath, hash);
  const info =
    !detail.isPlaceholderData && detail.data?.hash === hash
      ? detail.data
      : null;
  return (
    <div className="max-h-[35%] shrink-0 overflow-auto border-b px-3 py-2 text-xs">
      {info ? (
        <>
          <p className="font-medium">{info.subject}</p>
          <p className="text-muted-foreground">
            {info.author} · <RelativeTime date={info.date} />
          </p>
        </>
      ) : (
        <p role="status">
          {detail.isError
            ? "Commit details unavailable."
            : "Loading commit details…"}
        </p>
      )}
      <span className="break-all font-mono text-muted-foreground">{hash}</span>
      <CommitAssociationLinks
        repoPath={repoPath}
        commit={hash}
        lens={lens}
        onOpen={onClose}
      />
    </div>
  );
}
function FolderHistory({
  repoPath,
  path,
  hash,
  lens,
  onClose,
}: {
  repoPath: string;
  path: string;
  hash: string;
  lens: "origin" | "upstream";
  onClose: () => void;
}) {
  const details = useDiffCommitDetails(repoPath, hash),
    files = useDiffCommitFiles(repoPath, hash, path, "folder");
  const info =
    !details.isPlaceholderData && details.data?.hash === hash
      ? details.data
      : null;
  const scoped =
    files.isSuccess && !files.isPlaceholderData
      ? files.data.entries.filter(
          (file) =>
            historyPath(file.path) &&
            (file.path === path || file.path.startsWith(path + "/")),
        )
      : null;
  const [file, setFile] = useState<string | null>(null);
  const chosen = scoped?.find((entry) => entry.path === file)?.path;
  if (chosen)
    return (
      <>
        <div className="flex items-center gap-2 border-b px-2 py-1">
          <Button size="xs" variant="ghost" onClick={() => setFile(null)}>
            Back
          </Button>
          <PathText path={chosen} />
        </div>
        <FolderFileDiff repoPath={repoPath} path={chosen} hash={hash} />
      </>
    );
  return (
    <CommitOverview
      identity={JSON.stringify([repoPath, hash, path])}
      hash={hash}
      commit={
        info
          ? {
              subject: info.subject,
              author: info.author,
              email: info.authorEmail,
              date: info.date,
              body: info.body,
            }
          : null
      }
      commitError={details.isError}
      changed={scoped}
      filesError={files.isError}
      ready={!!info && !!scoped?.length}
      parentRows={info?.parents.map((hash) => ({ hash, subject: "" })) ?? null}
      parentsError={details.isError}
      onOpen={(candidate) => {
        const next = candidate ?? scoped?.[0]?.path;
        if (scoped?.some((x) => x.path === next)) setFile(next ?? null);
      }}
      notice={
        <>
          <CommitAssociationLinks
            repoPath={repoPath}
            commit={hash}
            lens={lens}
            onOpen={onClose}
          />
          {files.data?.partial && (
            <p role="status">Scoped changed files are incomplete.</p>
          )}
          {!!scoped && scoped.length === 0 && (
            <p role="status">
              No verifiable changed file remains inside this exact folder scope
              for this commit.
            </p>
          )}
        </>
      }
    />
  );
}
function FolderFileDiff({
  repoPath,
  path,
  hash,
}: {
  repoPath: string;
  path: string;
  hash: string;
}) {
  const diff = useDiffHistoryFileDiff(repoPath, hash, path);
  return (
    <div className="min-h-0 flex-1 overflow-hidden">
      <DiffContent
        filePath={path}
        data={diff.data}
        isPending={diff.isPending}
        isError={diff.isError}
        isFetching={diff.isFetching}
        isPaused={diff.isPaused}
        onRetry={() => void diff.refetch()}
      />
    </div>
  );
}

/** The dialog file's diff at one commit, in the pane's slot, on its own read.
 *  `entryPath` is the file's name as of that commit, so a pre-rename commit
 *  reads the blob it actually touched. */
function FileHistoryDiffSlot({
  repoPath,
  entryPath,
  hash,
  reportRead,
}: {
  repoPath: string;
  entryPath: string;
  hash: string;
  reportRead: (read: SlotRead) => void;
}) {
  const diff = useDiffHistoryFileDiff(repoPath, hash, entryPath);
  useSlotRead(reportRead, diff);
  return (
    <DiffContent
      filePath={entryPath}
      data={diff.data}
      isPending={diff.isPending}
      isError={diff.isError}
      isFetching={diff.isFetching}
      isPaused={diff.isPaused}
      onRetry={() => void diff.refetch()}
    />
  );
}
