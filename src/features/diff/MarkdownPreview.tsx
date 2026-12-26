import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { InfoNote } from "@/components/info-note";
import { Markdown } from "@/components/markdown/markdown";
import { repoDocBaseDir } from "@/components/markdown/markdown-images";
import { Button } from "@/components/ui/button";
import {
  DegradedListNotice,
  useRetryFocusRescue,
} from "@/features/conversations/ConversationListPanel";
import {
  detailNoticeMessage,
  refreshFailed,
  resolveDetailPane,
} from "@/features/conversations/remote-section-state";
import {
  recordDiagnostic,
  recordMarkdownPreviewDiagnostic,
} from "@/lib/diagnostics";
import { presentError } from "@/lib/error-summary";
import { decodeBase64Utf8 } from "@/lib/git/api";
import { useFileAtRev } from "@/lib/git/queries";
import { hasChordModifier } from "@/lib/hotkeys/binding";
import { useT } from "@/lib/i18n/runtime";
import { isAppError } from "@/lib/tauri/invoke";
import "./diff-toolbar.css";
import { DiffPlaceholder } from "./DiffPlaceholder";
import type { DiffContentRevs } from "./DiffSurface";
import { useReportPaneSettled } from "./diff-pane-hold";
import { useLineComposerOpen } from "./line-composer-store";
import { alignMarkdown, type MarkdownUnit } from "./markdown-comparison";
import {
  cleanMarkdownForPreview,
  isMarkdownPath,
  isMdxPath,
  PREVIEW_MAX_CHARS,
} from "./markdown-preview";
import { MarkdownTextCaret, useRenderedTextCaret } from "./rendered-text-caret";
import { lineComposerOpen } from "./whitespace-mode";

/** Raw source or a rendered new, old, or paired snapshot. */
export type MarkdownDiffView = "raw" | "preview" | "old" | "diff";

/** Preview needs somewhere to read the file's text from — surfaces that supply
 *  neither a rev pair nor a new-side preview rev keep the plain raw diff, with
 *  no inert control. */
export function canPreviewMarkdown(
  filePath: string,
  repoPath: string | undefined,
  revs: DiffContentRevs | undefined,
): boolean {
  return (
    isMarkdownPath(filePath) &&
    !!repoPath &&
    revs !== undefined &&
    (revs.oldRev !== undefined || revs.newRev !== undefined)
  );
}

export function chooseMarkdownPreview(
  view: MarkdownDiffView,
  onChange: (view: MarkdownDiffView) => void,
) {
  recordMarkdownPreviewDiagnostic("switch", view, "started");
  if (lineComposerOpen()) {
    recordDiagnostic("diff_toolbar_preference_blocked");
    return;
  }
  onChange(view);
  recordMarkdownPreviewDiagnostic("switch", view, "success");
}
/** A single group: Raw and all available rendered snapshots are direct picks. */
export function MarkdownViewToggle({
  view,
  onChange,
  revs,
}: {
  view: MarkdownDiffView;
  onChange: (v: MarkdownDiffView) => void;
  revs: DiffContentRevs;
}) {
  const t = useT();
  const held = useLineComposerOpen();
  const hasOld = revs.oldRev !== undefined;
  const hasNew = revs.newRev !== undefined;
  const modes: MarkdownDiffView[] = ["raw"];
  if (hasNew) modes.push("preview");
  if (hasOld) modes.push("old");
  if (hasOld && hasNew) modes.push("diff");
  // A deleted file's preview hotkey still uses "preview"; reflect that
  // fallback as Old, rather than showing no selected segment.
  const active = view === "preview" && !hasNew && hasOld ? "old" : view;
  return (
    <div
      role="group"
      aria-label={t("Markdown view")}
      className="diff-toolbar-group"
    >
      {modes.map((mode) => {
        const label =
          mode === "raw"
            ? "Raw"
            : mode === "preview"
              ? t("New")
              : mode === "old"
                ? t("Old")
                : "Diff";
        const accessible = mode === "diff" ? t("Markdown Diff") : label;
        return (
          <Button
            key={mode}
            size="xs"
            variant="ghost"
            className="diff-toolbar-segment"
            aria-label={accessible}
            title={accessible}
            aria-pressed={active === mode}
            disabled={held}
            onClick={() => chooseMarkdownPreview(mode, onChange)}
          >
            {label}
          </Button>
        );
      })}
    </div>
  );
}

/**
 * Rendered view of a markdown/MDX file for the diff pane's Preview mode: the
 * NEW side of the change (a deleted file falls back to the old side, with a
 * note). Reads share content mode's file-at-rev cache but deliberately don't
 * depend on content mode itself — a long README past its line/char caps (or a
 * truncated diff) is exactly the file that most wants a preview.
 */
function MarkdownSinglePreview({
  repoPath,
  filePath,
  oldPath,
  revs,
  view,
}: {
  repoPath: string;
  filePath: string;
  /** The old side's path (the diff's rename source, else `filePath`), read
   *  when the old side is the one shown. */
  oldPath: string;
  /** The versions the diff itself shows. Omit a side rather than passing `null`
   *  unless the working tree really is that side — `null` reads the checkout. */
  revs: DiffContentRevs;
  view: MarkdownDiffView;
}) {
  const t = useT();
  const hasNew = revs.newRev !== undefined;
  const hasOld = revs.oldRev !== undefined;
  const newQ = useFileAtRev(
    repoPath,
    revs.newRev ?? null,
    filePath,
    hasNew && view !== "old",
  );
  // The old side is read only once it's the side to show, so the common case
  // costs one IPC read. Every ENABLED read has a defined rev, which is what
  // keeps a disabled null-rev read from cache-hitting the other side.
  // A retained `null` outlasts a failed refresh, so the old side stays shown;
  // that failure goes unannounced, since the notice reads the old side's read.
  const newAbsent = hasNew && !newQ.isPending && newQ.data === null;
  const showOld = hasOld && (view === "old" || !hasNew || newAbsent);
  const oldQ = useFileAtRev(repoPath, revs.oldRev ?? null, oldPath, showOld);
  const activeQ = showOld ? oldQ : newQ;
  // Each refetch of a read that failed with nothing loaded (a refocus, an
  // invalidation, Retry) resets it to pending with its error cleared. Its last
  // failure is kept here, so only a first read, or one this mount never saw
  // fail, holds the paint; a refetch keeps the error arm on screen.
  const readKey = JSON.stringify(
    showOld
      ? [repoPath, revs.oldRev, oldPath]
      : [repoPath, revs.newRev, filePath],
  );
  const [lastFailure, setLastFailure] = useState<{
    key: string;
    error: unknown;
  } | null>(null);
  if (
    activeQ.error !== null &&
    (lastFailure?.key !== readKey || lastFailure.error !== activeQ.error)
  )
    setLastFailure({ key: readKey, error: activeQ.error });
  const failure =
    activeQ.error ??
    (activeQ.isPending &&
    activeQ.errorUpdateCount > 0 &&
    lastFailure?.key === readKey
      ? lastFailure.error
      : null);
  const pending = activeQ.isPending && failure === null;
  const b64 = activeQ.data?.base64 ?? null;
  // The backend's own refusal (its 20MB cap, far past the preview cap) ships
  // without bytes. Under it, a clearly oversized file is rejected on its base64
  // length instead of being decoded first: UTF-8 yields at least one UTF-16 unit
  // per 3 bytes, so past 4× the cap in base64 (3× in bytes) the decoded length
  // cannot come in under it.
  const tooLarge =
    activeQ.data?.tooLarge === true ||
    (typeof b64 === "string" && b64.length > PREVIEW_MAX_CHARS * 4);
  const text = useMemo(
    () => (typeof b64 === "string" && !tooLarge ? decodeBase64Utf8(b64) : null),
    [b64, tooLarge],
  );
  const cleaned = useMemo(
    () =>
      text !== null && text.length <= PREVIEW_MAX_CHARS
        ? cleanMarkdownForPreview(text, showOld ? oldPath : filePath)
        : null,
    [text, filePath, oldPath, showOld],
  );
  // Gates the file read only: the pending arm below renders nothing. A lazy
  // fence grammar or an embedded image can still repaint after it settles.
  useReportPaneSettled((!hasNew && !hasOld) || !pending);
  usePreviewReadDiagnostic(
    view,
    readKey,
    activeQ.isFetching,
    pending,
    activeQ.isError,
    activeQ.dataUpdatedAt,
    tooLarge,
  );

  // A failed refresh keeps the loaded preview under a notice; only a read with
  // nothing loaded replaces it. A missing file is data (`null`), never an error.
  const pane = resolveDetailPane({
    pending,
    error: activeQ.isError,
    hasData: activeQ.data !== undefined,
    paused: activeQ.isPaused,
    fetching: activeQ.isFetching,
  });
  const failed = refreshFailed(activeQ);
  // A refusal (a linked, non-regular or refused path, or an invalid rev)
  // answers the same on every read, so it gets no Retry.
  const refused = isAppError(failure) && failure.kind === "invalidArgument";
  // The gate tracks Retry's own visibility: it stays mounted while its refetch
  // runs, and leaves on a success or a refusal, so focus lands on the host.
  const { hostRef, retryRef } = useRetryFocusRescue(
    pane === "error" && failure !== null && !refused,
  );
  // Degraded content is the same arm, so a failed or recovered refresh never
  // moves focus.
  const arm = pane === "content-degraded" ? "content" : pane;
  // An arm swap or record switch that unmounts the focused node would drop
  // focus to <body>; land it on the host. Change-only, so a mount never takes
  // focus from elsewhere.
  const focusHost = useRef<HTMLDivElement | null>(null);
  const viewFrame = `${arm}:${filePath}@${revs.newRev ?? ""}:${oldPath}@${revs.oldRev ?? ""}`;
  const lastViewFrame = useRef(viewFrame);
  useLayoutEffect(() => {
    if (lastViewFrame.current === viewFrame) return;
    lastViewFrame.current = viewFrame;
    if (document.activeElement === document.body)
      focusHost.current?.focus({ preventScroll: true });
  }, [viewFrame]);
  // A flex column with the scroller's full height: the placeholders center in
  // it, and under the notice they shrink rather than overflow by its height.
  const shell = (content: ReactNode) => (
    <div
      ref={(node) => {
        hostRef(node);
        focusHost.current = node;
      }}
      tabIndex={-1}
      className="flex h-full flex-col outline-none"
    >
      <DegradedListNotice
        noun="this preview"
        degraded={pane === "content-degraded"}
        message={detailNoticeMessage({
          noun: "preview",
          isError: failed,
          stale: activeQ.isPlaceholderData,
        })}
        onRetry={failed ? () => void activeQ.refetch() : undefined}
        className="border-b px-4 py-1.5"
      />
      {content}
    </div>
  );

  if (!hasNew && !hasOld) {
    return shell(<DiffPlaceholder message="Nothing to preview" />);
  }
  // Local reads settle near-instantly — render nothing on the way, the same
  // no-flash rule as the diff itself. They never park offline either.
  if (pane === "skeleton" || pane === "offline") return shell(null);
  if (pane === "error" || activeQ.data === undefined) {
    return shell(
      <DiffPlaceholder
        message="Could not load this file to preview"
        action={
          failure !== null ? (
            <div className="flex flex-col items-center gap-2">
              <p className="max-w-md text-center text-xs">
                {presentError(failure).summary}
              </p>
              {!refused && (
                <Button
                  ref={retryRef}
                  variant="outline"
                  size="sm"
                  className="cursor-pointer"
                  aria-busy={activeQ.isFetching || undefined}
                  onClick={() => void activeQ.refetch()}
                >
                  {activeQ.isFetching ? "Retrying…" : "Retry"}
                </Button>
              )}
            </div>
          ) : undefined
        }
      />,
    );
  }
  if (tooLarge) {
    return shell(<DiffPlaceholder message="File too large to preview" />);
  }
  if (text === null) {
    return shell(<DiffPlaceholder message="Nothing to preview" />);
  }
  if (cleaned === null) {
    return shell(<DiffPlaceholder message="File too large to preview" />);
  }
  if (cleaned.trim() === "") {
    return shell(<DiffPlaceholder message="Nothing to preview" />);
  }
  // Images come from the side on screen: its rev, and its own path's directory.
  const imageRev = (showOld ? revs.oldRev : revs.newRev) ?? null;
  const imageBaseDir = repoDocBaseDir(showOld ? oldPath : filePath);
  return shell(
    <>
      {showOld && view !== "old" && (
        <InfoNote>File deleted — previewing the previous version.</InfoNote>
      )}
      {isMdxPath(showOld ? oldPath : filePath) && (
        <InfoNote>
          Approximate preview: MDX components and expressions render as plain
          text.
        </InfoNote>
      )}
      <div className="w-full min-w-0 px-4 py-3">
        {/* No forge context, so repository-relative links stay inert with an
            explanatory card; relative images load from the version shown and
            re-read whenever the document's own read lands again: on refresh
            for a version that can change, only on invalidation for one that
            can't (a fetch that deepens a shallow clone). Keyed
            on that version: the same text at another one needs a fresh body,
            not one whose images an earlier load already rewrote. */}
        <MarkdownTextCaret
          identity={JSON.stringify([repoPath, imageRev, filePath])}
        >
          <Markdown
            flowcharts={{
              diagramLabel: t("Mermaid flowchart"),
              sourceNotice: t(
                "This diagram could not be rendered. Showing source.",
              ),
            }}
            key={JSON.stringify([repoPath, imageRev, imageBaseDir])}
            repoImages={{
              repoPath,
              rev: imageRev,
              baseDir: imageBaseDir,
              refreshKey: activeQ.dataUpdatedAt,
            }}
          >
            {cleaned}
          </Markdown>
        </MarkdownTextCaret>
      </div>
    </>,
  );
}

/** Keep query identities local: never log paths or raw errors. */
function usePreviewReadDiagnostic(
  view: MarkdownDiffView,
  key: string,
  fetching: boolean,
  pending: boolean,
  failed: boolean,
  updatedAt: number,
  tooLarge: boolean,
  enabled = true,
) {
  const last = useRef<{
    key: string;
    fetching: boolean;
    updatedAt: number;
    outcome: string;
  } | null>(null);
  useEffect(() => {
    if (!enabled) {
      last.current = null;
      return;
    }
    const outcome = failed ? "failed" : tooLarge ? "too_large" : "success";
    const previous = last.current;
    if (previous?.key !== key || (fetching && !previous.fetching))
      recordMarkdownPreviewDiagnostic("read", view, "started");
    if (
      !pending &&
      (!fetching || failed) &&
      (previous?.key !== key ||
        previous.fetching ||
        previous.updatedAt !== updatedAt ||
        previous.outcome !== outcome)
    )
      recordMarkdownPreviewDiagnostic("read", view, outcome);
    last.current = { key, fetching, updatedAt, outcome };
  }, [view, key, fetching, pending, failed, updatedAt, tooLarge, enabled]);
}
function cleanedText(text: string | null, path: string) {
  return text === null
    ? ""
    : text.length <= PREVIEW_MAX_CHARS
      ? cleanMarkdownForPreview(text, path)
      : null;
}
function snapshotText(
  data: { base64: string | null; tooLarge: boolean } | null | undefined,
  path: string,
) {
  if (data === null) return "";
  if (
    !data ||
    data.base64 === null ||
    data.tooLarge ||
    data.base64.length > PREVIEW_MAX_CHARS * 4
  )
    return null;
  return cleanedText(decodeBase64Utf8(data.base64), path);
}
interface PreviewProps {
  repoPath: string;
  filePath: string;
  oldPath: string;
  revs: DiffContentRevs;
  view: MarkdownDiffView;
  snapshot?: { old: string | null; new: string | null };
}
export function MarkdownDocPreview(props: PreviewProps) {
  const both =
    props.revs.oldRev !== undefined && props.revs.newRev !== undefined;
  if (props.view === "diff" && both)
    return <MarkdownComparePreview {...props} />;
  // A retained mode may outlive its verified pair. Never read an unspecified
  // old revision as the live working tree.
  const view =
    props.view === "old" && props.revs.oldRev !== undefined ? "old" : "preview";
  if (props.snapshot)
    return (
      <MarkdownVerifiedSingle
        {...props}
        snapshot={props.snapshot}
        view={view}
      />
    );
  return <MarkdownSinglePreview {...props} view={view} />;
}
function MarkdownVerifiedSingle({
  snapshot,
  repoPath,
  oldPath,
  filePath,
  revs,
  view,
}: PreviewProps & { snapshot: NonNullable<PreviewProps["snapshot"]> }) {
  const t = useT();
  const showOld = view === "old" || snapshot.new === null;
  const path = showOld ? oldPath : filePath,
    raw = showOld ? snapshot.old : snapshot.new;
  const text = useMemo(() => cleanedText(raw, path), [raw, path]);
  useReportPaneSettled(true);
  if (text === null)
    return <DiffPlaceholder message="File too large to preview" />;
  if (!text.trim()) return <DiffPlaceholder message="Nothing to preview" />;
  const rev = (showOld ? revs.oldRev : revs.newRev) ?? null;
  return (
    <>
      {showOld && view !== "old" && (
        <InfoNote>File deleted — previewing the previous version.</InfoNote>
      )}
      {isMdxPath(path) && (
        <InfoNote>
          {t(
            "Approximate preview: MDX components and expressions render as plain text.",
          )}
        </InfoNote>
      )}
      <div className="w-full min-w-0 px-4 py-3">
        <MarkdownTextCaret identity={JSON.stringify([repoPath, rev, path])}>
          <Markdown
            key={JSON.stringify([repoPath, rev, path])}
            repoImages={{
              repoPath,
              rev,
              baseDir: repoDocBaseDir(path),
              refreshKey: 0,
            }}
            flowcharts={{
              diagramLabel: t("Mermaid flowchart"),
              sourceNotice: t(
                "This diagram could not be rendered. Showing source.",
              ),
            }}
          >
            {text}
          </Markdown>
        </MarkdownTextCaret>
      </div>
    </>
  );
}
function MarkdownComparePreview({
  repoPath,
  oldPath,
  filePath,
  revs,
  snapshot,
}: PreviewProps) {
  const t = useT();
  const oldQ = useFileAtRev(repoPath, revs.oldRev ?? null, oldPath, !snapshot);
  const newQ = useFileAtRev(repoPath, revs.newRev ?? null, filePath, !snapshot);
  const old = useMemo(
    () =>
      snapshot
        ? cleanedText(snapshot.old, oldPath)
        : snapshotText(oldQ.data, oldPath),
    [snapshot, oldQ.data, oldPath],
  );
  const next = useMemo(
    () =>
      snapshot
        ? cleanedText(snapshot.new, filePath)
        : snapshotText(newQ.data, filePath),
    [snapshot, newQ.data, filePath],
  );
  // A retry of a failed query resets its status to pending. Keep that
  // failure and the other side's loaded content visible until Retry settles.
  const oldFirstRead = oldQ.isPending && oldQ.errorUpdateCount === 0;
  const newFirstRead = newQ.isPending && newQ.errorUpdateCount === 0;
  const comparisonPending = !snapshot && (oldFirstRead || newFirstRead);
  const oldFailed = oldQ.isError || (!oldFirstRead && oldQ.data === undefined);
  const newFailed = newQ.isError || (!newFirstRead && newQ.data === undefined);
  const failed = !snapshot && (oldFailed || newFailed);
  const oldRetryable =
    !snapshot &&
    oldFailed &&
    !(isAppError(oldQ.error) && oldQ.error.kind === "invalidArgument");
  const newRetryable =
    !snapshot &&
    newFailed &&
    !(isAppError(newQ.error) && newQ.error.kind === "invalidArgument");
  const stale = !snapshot && (oldQ.isPlaceholderData || newQ.isPlaceholderData);
  const ready =
    !comparisonPending && !failed && !stale && old !== null && next !== null;
  useReportPaneSettled(!comparisonPending);
  usePreviewReadDiagnostic(
    "diff",
    JSON.stringify([repoPath, revs.oldRev, oldPath]),
    oldQ.isFetching,
    oldFirstRead,
    oldQ.isError,
    oldQ.dataUpdatedAt,
    old === null,
    !snapshot,
  );
  usePreviewReadDiagnostic(
    "diff",
    JSON.stringify([repoPath, revs.newRev, filePath]),
    newQ.isFetching,
    newFirstRead,
    newQ.isError,
    newQ.dataUpdatedAt,
    next === null,
    !snapshot,
  );
  const rows = useMemo(
    () => (ready ? alignMarkdown(old, next) : []),
    [ready, old, next],
  );
  const [left, setLeft] = useState(50);
  const grid = useRef<HTMLDivElement>(null);
  useRenderedTextCaret(
    grid,
    true,
    JSON.stringify([
      repoPath,
      filePath,
      revs.oldRev,
      revs.newRev,
      comparisonPending,
    ]),
  );
  const drag = useRef(false);
  const resize = (value: number) => setLeft(Math.max(20, Math.min(80, value)));
  if (comparisonPending) return null;
  const flowcharts = {
    diagramLabel: t("Mermaid flowchart"),
    sourceNotice: t("This diagram could not be rendered. Showing source."),
  };
  const cell = (
    unit: MarkdownUnit | null,
    side: "old" | "new",
    changed: boolean,
  ) => {
    if (!unit) return <div aria-hidden className="min-w-0 bg-muted/20" />;
    const path = side === "old" ? oldPath : filePath;
    const rev = (side === "old" ? revs.oldRev : revs.newRev) ?? null;
    return (
      <div
        className={`min-w-0 px-4 ${unit.kind.startsWith("table-") ? "py-0" : unit.kind === "list-item" ? "py-0.5" : "py-1.5"} ${changed ? (side === "old" ? "bg-red-500/10 dark:bg-red-500/15" : "bg-green-500/10 dark:bg-green-500/15") : ""}`}
        data-markdown-text-region={side}
        data-markdown-change={
          changed ? (side === "old" ? "removed" : "added") : undefined
        }
      >
        <Markdown
          key={JSON.stringify([repoPath, rev, path])}
          className={
            unit.kind.startsWith("table-")
              ? `[&_table]:table [&_table]:w-full [&_table]:table-fixed [&_table]:m-0 ${unit.tableBody ? "[&_thead]:hidden" : ""}`
              : undefined
          }
          flowcharts={flowcharts}
          repoImages={{
            repoPath,
            rev,
            baseDir: repoDocBaseDir(path),
            refreshKey:
              side === "old" ? oldQ.dataUpdatedAt : newQ.dataUpdatedAt,
          }}
        >
          {unit.source}
        </Markdown>
      </div>
    );
  };
  return (
    <div
      ref={grid}
      data-markdown-comparison
      tabIndex={0}
      role="group"
      className="relative grid min-w-0 content-start"
      style={{
        gridTemplateColumns: `minmax(0, ${left}fr) minmax(0, ${100 - left}fr)`,
      }}
    >
      <div className="border-b border-border bg-background px-4 py-2 font-medium text-muted-foreground text-xs">
        {t("Old")}
      </div>
      <div className="border-b border-border bg-background px-4 py-2 font-medium text-muted-foreground text-xs">
        {t("New")}
      </div>
      {!ready && (
        <div
          className="col-span-2 border-b p-3 text-muted-foreground text-xs"
          role="status"
        >
          {failed || stale
            ? t("Could not load both versions to compare")
            : t("File too large to preview")}
          {(oldRetryable || newRetryable) && (
            <Button
              size="xs"
              variant="outline"
              className="ml-2"
              disabled={oldQ.isFetching || newQ.isFetching}
              onClick={() => {
                if (oldRetryable) void oldQ.refetch();
                if (newRetryable) void newQ.refetch();
              }}
            >
              Retry
            </Button>
          )}
        </div>
      )}
      {(isMdxPath(oldPath) || isMdxPath(filePath)) && (
        <div className="col-span-2">
          <InfoNote>
            {t(
              "Approximate preview: MDX components and expressions render as plain text.",
            )}
          </InfoNote>
        </div>
      )}
      {ready && !rows.length && (
        <div
          className="col-span-2 p-4 text-muted-foreground text-xs"
          role="status"
        >
          {t("Nothing to preview")}
        </div>
      )}
      {rows.map((row, index) => (
        <div key={index} className="contents" data-markdown-comparison-row>
          {cell(row.old, "old", row.changed)}
          {cell(row.next, "new", row.changed)}
        </div>
      ))}
      {!ready && (
        <>
          {cell(
            old !== null && !stale ? { kind: "document", source: old } : null,
            "old",
            false,
          )}
          {cell(
            next !== null && !stale ? { kind: "document", source: next } : null,
            "new",
            false,
          )}
        </>
      )}
      <div
        role="separator"
        tabIndex={0}
        aria-label={t("Resize Markdown comparison")}
        aria-orientation="vertical"
        aria-valuemin={20}
        aria-valuemax={80}
        aria-valuenow={Math.round(left)}
        className="absolute inset-y-0 z-10 w-2 -translate-x-1/2 cursor-col-resize touch-none outline-none before:absolute before:inset-y-0 before:left-1/2 before:w-px before:bg-border hover:before:bg-primary focus-visible:before:bg-primary"
        style={{ left: `${left}%` }}
        onPointerDown={(event) => {
          drag.current = true;
          event.currentTarget.setPointerCapture(event.pointerId);
          recordMarkdownPreviewDiagnostic("resize", "diff", "started");
        }}
        onPointerMove={(event) => {
          if (!drag.current) return;
          const box = grid.current?.getBoundingClientRect();
          if (box?.width)
            resize(((event.clientX - box.left) / box.width) * 100);
        }}
        onLostPointerCapture={() => {
          drag.current = false;
          recordMarkdownPreviewDiagnostic("resize", "diff", "success");
        }}
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          if (hasChordModifier(event)) return;
          event.preventDefault();
          event.stopPropagation();
          recordMarkdownPreviewDiagnostic("resize", "diff", "started");
          resize(left + (event.key === "ArrowLeft" ? -2 : 2));
          recordMarkdownPreviewDiagnostic("resize", "diff", "success");
        }}
      />
    </div>
  );
}
