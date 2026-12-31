import { GitCommitIcon } from "@phosphor-icons/react";
import { useEffect } from "react";
import { CopyIconButton } from "@/components/CopyIconButton";
import { CommitAuthorAvatar } from "@/components/commit-author-avatar";
import { DiffStat, DiffStatSlot } from "@/components/diff-stat";
import { RelativeTime } from "@/components/relative-time";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { recordDiagnostic } from "@/lib/diagnostics";
import {
  useCommitDetails,
  useCommitFiles,
  useCommitParents,
} from "@/lib/git/queries";
import { useT } from "@/lib/i18n/runtime";

export function HistoryCommitOverview({
  repoPath,
  hash,
  current = true,
  onOpen,
}: {
  repoPath: string;
  hash: string;
  current?: boolean;
  onOpen: (path?: string) => void;
}) {
  const t = useT();
  const details = useCommitDetails(repoPath, hash);
  const files = useCommitFiles(repoPath, hash);
  const parents = useCommitParents(repoPath, hash);
  const commit =
    !details.isPlaceholderData && details.data?.hash === hash
      ? details.data
      : null;
  const changed =
    !files.isPlaceholderData && files.isSuccess ? files.data : null;
  const ready = current && !!commit && changed !== null;
  useEffect(() => {
    if (hash) recordDiagnostic("history_overview_read_started");
  }, [hash]);
  useEffect(() => {
    if (details.isError || files.isError || parents.isError)
      recordDiagnostic("history_overview_read_failed");
    else if (ready && parents.isSuccess)
      recordDiagnostic("history_overview_read_succeeded");
  }, [
    ready,
    details.isError,
    files.isError,
    parents.isError,
    parents.isSuccess,
  ]);
  function open(path?: string) {
    recordDiagnostic("history_changes_open_started");
    onOpen(path);
    recordDiagnostic("history_changes_open_requested");
  }
  return (
    <ScrollArea
      key={JSON.stringify([repoPath, hash])}
      className="ge-history-overview flex min-h-0 flex-1 overflow-hidden"
    >
      <section
        aria-label={t("Commit details")}
        className="flex min-w-0 flex-col gap-4 p-4"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">{t("Commit details")}</h2>
          {current ? (
            <CopyIconButton
              text={hash}
              label={t("Copy commit SHA")}
              toast={t("Copied")}
              onCopyStart={() => recordDiagnostic("history_hash_copy_started")}
              onCopyResult={(copied) =>
                recordDiagnostic(
                  copied
                    ? "history_hash_copy_succeeded"
                    : "history_hash_copy_failed",
                )
              }
            />
          ) : (
            <span className="size-6" aria-hidden />
          )}
        </div>
        {!commit ? (
          <p role="status" className="text-xs text-muted-foreground">
            {details.isError
              ? t("Couldn't load commit details")
              : t("Loading commit details…")}
          </p>
        ) : (
          <>
            <h3 className="text-lg font-semibold leading-snug">
              {commit.subject}
            </h3>
            <span className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
              <CommitAuthorAvatar
                name={commit.author}
                email={commit.authorEmail}
              />
              <span className="min-w-0 flex-1 truncate">{commit.author}</span>
              <RelativeTime date={commit.date} />
            </span>
            <span className="font-mono text-xs text-muted-foreground">
              {hash.slice(0, 12)}
            </span>
            {commit.body && (
              <div className="ge-history-message">
                <h4 className="mb-1 text-xs font-semibold">{t("Summary")}</h4>
                <p className="whitespace-pre-wrap break-words text-xs">
                  {commit.body}
                </p>
              </div>
            )}
          </>
        )}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold">
              {t("Files changed")}
              {changed && ` (${changed.length})`}
            </h4>
            <DiffStatSlot
              stat={
                changed
                  ? {
                      added: changed.reduce((n, f) => n + f.added, 0),
                      deleted: changed.reduce((n, f) => n + f.deleted, 0),
                    }
                  : undefined
              }
            />
          </div>
          {changed ? (
            changed.map((file) => (
              <button
                key={file.path}
                type="button"
                className="ge-history-file flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-accent"
                title={file.path}
                disabled={!ready}
                onClick={() => open(file.path)}
              >
                <span className="min-w-0 flex-1 truncate font-mono">
                  {file.path}
                </span>
                <DiffStat
                  added={file.added}
                  deleted={file.deleted}
                  isBinary={file.isBinary}
                  binaryKind={file.binaryKind}
                />
              </button>
            ))
          ) : (
            <p className="text-xs text-muted-foreground">
              {files.isError
                ? t("Couldn't load changed files")
                : t("Loading files…")}
            </p>
          )}
          <Button
            type="button"
            onClick={() => open()}
            disabled={!ready}
            className="mt-1"
          >
            {t("Open commit changes")}
          </Button>
        </div>
        <div className="space-y-1">
          <h4 className="text-xs font-semibold">{t("Parent commit")}</h4>
          {parents.isSuccess ? (
            parents.data.length ? (
              parents.data.map((parent) => (
                <div
                  key={parent.hash}
                  className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground"
                >
                  <GitCommitIcon aria-hidden className="size-3.5 shrink-0" />
                  <span className="shrink-0 font-mono text-primary">
                    {parent.hash.slice(0, 7)}
                  </span>
                  <span className="truncate" title={parent.subject}>
                    {parent.subject}
                  </span>
                </div>
              ))
            ) : (
              <p className="text-xs text-muted-foreground">
                {t("No visible parent")}
              </p>
            )
          ) : (
            <p className="text-xs text-muted-foreground">
              {parents.isError ? t("Parents unavailable") : t("Loading…")}
            </p>
          )}
        </div>
      </section>
    </ScrollArea>
  );
}
