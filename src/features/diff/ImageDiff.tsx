import { type ReactNode, useState } from "react";
import { ImageLightbox, type LightboxImage } from "@/components/image-lightbox";
import { IMAGE_CAPTION_REASON } from "@/components/markdown/markdown-images";
import { Button } from "@/components/ui/button";
import { recordDiagnostic } from "@/lib/diagnostics";
import "./diff-toolbar.css";
import { useRetryFocusRescue } from "@/features/conversations/ConversationListPanel";
import {
  hostMediaDiff,
  MEDIA_DIFF_ID,
  type MediaScope,
  type MediaSideRead,
} from "@/lib/extensions/media-diff-adapter";
import { formatBytes } from "@/lib/format-bytes";
import type { FileBytes } from "@/lib/git/api";
import { useFileAtRev } from "@/lib/git/queries";
import { useT } from "@/lib/i18n/runtime";
import { isAppError } from "@/lib/tauri/invoke";
import { useLatestRef } from "@/lib/use-latest-ref";
import { cn } from "@/lib/utils";
import { useDiffPaneHold, useReportPaneSettled } from "./diff-pane-hold";
import { lineComposerOpen } from "./whitespace-mode";

const media = hostMediaDiff.resolve(MEDIA_DIFF_ID);
export const isSvgDiffPath = media.isSvgPath;
export const imageMime = media.pathMime;

export function SvgViewToggle({
  image,
  scope,
  onChange,
  disabled = false,
  protectComposer = false,
}: {
  image: boolean;
  scope: MediaScope;
  onChange: (image: boolean) => void;
  disabled?: boolean;
  protectComposer?: boolean;
}) {
  const t = useT();
  const { interactive } = useDiffPaneHold();
  const action = { scope, interactive, enabled: !disabled };
  const current = useLatestRef(action);
  function choose(next: boolean) {
    if (
      !media.currentAction(action, current.current) ||
      (protectComposer && lineComposerOpen())
    )
      return;
    recordDiagnostic(
      next ? "source_svg_image_started" : "source_svg_text_started",
    );
    onChange(next);
    recordDiagnostic("source_svg_view_selected");
  }
  return (
    <div role="group" aria-label={t("SVG view")} className="diff-toolbar-group">
      <Button
        size="xs"
        variant="ghost"
        className="diff-toolbar-segment"
        aria-pressed={!image}
        disabled={!interactive || disabled}
        onClick={() => choose(false)}
      >
        {t("Text")}
      </Button>
      <Button
        size="xs"
        variant="ghost"
        className="diff-toolbar-segment"
        aria-pressed={image}
        disabled={!interactive || disabled}
        onClick={() => choose(true)}
      >
        {t("Image")}
      </Button>
    </div>
  );
}

/** Where to read each side of an image diff: a rev, or null = working tree. */
export interface ImageRevs {
  old: string | null;
  new: string | null;
}

interface Size {
  w: number;
  h: number;
}

type PaneKey = "old" | "new";

/** Why a side's read failed: a refusal (a linked, non-regular or refused path,
 *  or an invalid rev) answers the same on every read, so only a failed read
 *  offers Retry. */
type SideError = "notImage" | "readFailed";

interface Pane {
  key: PaneKey;
  label: string;
  /** null = no bytes to show: a pending or failed side (see `pending` and
   *  `error`), else one whose bytes the backend refused (a refusal box). */
  src: string | null;
  /** The read failed, so this side's existence is unknown. */
  error?: SideError;
  /** The side is reading again after a failure; the other side stays shown. */
  pending?: true;
  /** The side's byte length; null or absent = unknown, so no size is shown. */
  bytes?: number | null;
}

/** A side's read: its bytes (null = not in that version), why it couldn't be
 *  read, or still pending. A failure with bytes already loaded keeps showing
 *  them. */
type SideRead = MediaSideRead;

function sideRead(read: {
  data: FileBytes | null | undefined;
  isPending: boolean;
  errorUpdateCount: number;
  isError: boolean;
  error: unknown;
}): SideRead {
  if (read.data !== undefined) return { bytes: read.data };
  if (read.isPending && !read.errorUpdateCount) return { pending: true };
  if (!read.isError && !read.errorUpdateCount) return { bytes: null };
  return {
    error:
      isAppError(read.error) && read.error.kind === "invalidArgument"
        ? "notImage"
        : "readFailed",
  };
}

function ImageSide({
  label,
  size,
  bytes,
  src,
  onOpen,
  disabled,
  onMeasure,
  onFail,
}: {
  label: string;
  /** The parent's record of this side's measurement — the caption's only
   *  source, so the two can't disagree about which file is on screen. */
  size: Size | undefined;
  /** Rides the measured caption only, so it never adds a line of its own. */
  bytes?: number | null;
  src: string;
  onOpen: () => void;
  disabled: boolean;
  onMeasure: (size: Size) => void;
  /** The image failed to decode: it will never measure. */
  onFail: () => void;
}) {
  return (
    <figure className="min-w-0 max-w-[45%] space-y-1.5 text-center">
      <figcaption className="text-xs font-medium text-muted-foreground">
        {label}
      </figcaption>
      <div
        className="inline-block border"
        // Checkerboard so transparency reads as transparency.
        style={{
          backgroundImage:
            "conic-gradient(rgba(128,128,128,0.2) 25%, transparent 0 50%, rgba(128,128,128,0.2) 0 75%, transparent 0)",
          backgroundSize: "16px 16px",
        }}
      >
        <button
          aria-label={`View ${label} image fullscreen`}
          className="block cursor-zoom-in outline-none focus-visible:ring-1 focus-visible:ring-ring/50"
          onClick={onOpen}
          disabled={disabled}
          type="button"
        >
          <img
            alt={label}
            className="max-h-[60vh] max-w-full"
            onError={onFail}
            onLoad={(e) =>
              onMeasure({
                w: e.currentTarget.naturalWidth,
                h: e.currentTarget.naturalHeight,
              })
            }
            src={src}
          />
        </button>
      </div>
      {size !== undefined && (
        <p className="text-[11px] text-muted-foreground tabular-nums">
          {size.w} × {size.h}
          {bytes != null
            ? ` · ${formatBytes(bytes).replace(" ", "\u00a0")}`
            : ""}
        </p>
      )}
    </figure>
  );
}

/** A side whose bytes the backend withheld — an oversized file, or a raster whose
 *  header declares more than the webview's decoder should be handed. Visible, so a
 *  refusal never reads as a blank pane. A pixel-count refusal arrives without
 *  a size, so only a byte-cap refusal names one. */
function RefusedSide({
  label,
  bytes,
}: {
  label: string;
  bytes?: number | null;
}) {
  return (
    <figure className="min-w-0 max-w-[45%] space-y-1.5 text-center">
      <figcaption className="text-xs font-medium text-muted-foreground">
        {label}
      </figcaption>
      <div className="flex h-40 w-56 max-w-full items-center justify-center border px-4">
        <p className="text-xs text-muted-foreground">
          {IMAGE_CAPTION_REASON.tooLarge}
          {bytes != null
            ? ` (${formatBytes(bytes).replace(" ", "\u00a0")})`
            : ""}
        </p>
      </div>
    </figure>
  );
}

/** A side reading again after a failure, in the refusal box's look: empty, so a
 *  local read that settles at once doesn't flash a message. */
function PendingSide({ label }: { label: string }) {
  return (
    <figure className="min-w-0 max-w-[45%] space-y-1.5 text-center">
      <figcaption className="text-xs font-medium text-muted-foreground">
        {label}
      </figcaption>
      <div aria-busy="true" className="h-40 w-56 max-w-full border" />
    </figure>
  );
}

/** A side whose read failed, in the refusal box's look: the reason, and a
 *  Retry when another read could answer differently. */
function FailedSide({
  label,
  error,
  onRetry,
  retryRef,
  disabled,
}: {
  label: string;
  error: SideError;
  onRetry: () => void;
  disabled: boolean;
  retryRef: ReturnType<typeof useRetryFocusRescue>["retryRef"];
}) {
  return (
    <figure className="min-w-0 max-w-[45%] space-y-1.5 text-center">
      <figcaption className="text-xs font-medium text-muted-foreground">
        {label}
      </figcaption>
      <div className="flex h-40 w-56 max-w-full flex-col items-center justify-center gap-2 border px-4">
        <p className="text-xs text-muted-foreground">
          {IMAGE_CAPTION_REASON[error]}
        </p>
        {error === "readFailed" && (
          <Button
            ref={retryRef}
            variant="outline"
            size="sm"
            className="cursor-pointer"
            disabled={disabled}
            onClick={onRetry}
          >
            Retry
          </Button>
        )}
      </div>
    </figure>
  );
}

/** Measured sides and the open viewer, scoped to the pair they belong to. */
interface PanesState {
  scope: MediaScope;
  epoch: number;
  pairId: string;
  oldSrc?: string | null;
  newSrc?: string | null;
  oldEpoch: number;
  newEpoch: number;
  old?: Size;
  new?: Size;
  /** Sides whose image fired `error`, so they will never measure. */
  failed?: Partial<Record<PaneKey, true>>;
  viewing?: number;
}

/** Read the local old/new image versions only when this pane is mounted. */
export function ImagePanes({
  repoPath,
  filePath,
  oldPath,
  revs,
}: {
  repoPath: string;
  filePath: string;
  /** The old side's path: the diff's rename source, else `filePath`. */
  oldPath: string;
  revs: ImageRevs;
}) {
  const oldFile = useFileAtRev(repoPath, revs.old, oldPath, true);
  const newFile = useFileAtRev(repoPath, revs.new, filePath, true);
  const pending =
    (oldFile.isPending && oldFile.errorUpdateCount === 0) ||
    (newFile.isPending && newFile.errorUpdateCount === 0);
  return (
    <ImageComparisonPanes
      id={JSON.stringify([repoPath, filePath, oldPath, revs])}
      filePath={filePath}
      oldPath={oldPath}
      oldRead={sideRead(oldFile)}
      newRead={sideRead(newFile)}
      pending={pending}
      retryOld={() => void oldFile.refetch()}
      retryNew={() => void newFile.refetch()}
    />
  );
}

/** Paint either local image reads or a committed, already verified MR pair. */
export function ImageComparisonPanes({
  id,
  filePath,
  oldPath,
  oldRead,
  newRead,
  pending = false,
  retryOld,
  retryNew,
  verified = false,
}: {
  id: string;
  filePath: string;
  oldPath: string;
  oldRead: SideRead;
  newRead: SideRead;
  pending?: boolean;
  retryOld?: () => void;
  retryNew?: () => void;
  verified?: boolean;
}) {
  // Keyed by the pair being shown, so a switch to another file drops the
  // previous one's measurements and viewer index during render.
  const { interactive } = useDiffPaneHold();
  const [state, setState] = useState<PanesState>({
    scope: [],
    epoch: 0,
    pairId: "",
    oldEpoch: 0,
    newEpoch: 0,
  });

  // Absent only when the read answered so: a failed side might exist.
  const oldAbsent = "bytes" in oldRead && oldRead.bytes === null;
  const newAbsent = "bytes" in newRead && newRead.bytes === null;
  // One rescue per side, so each Retry keeps its own claim on focus: a retry
  // resets its read to pending, which unmounts that side's Retry.
  const oldRescue = useRetryFocusRescue(
    !pending && "error" in oldRead && oldRead.error === "readFailed",
  );
  const newRescue = useRetryFocusRescue(
    !pending && "error" in newRead && newRead.error === "readFailed",
  );
  const hostRef = (node: HTMLDivElement | null) => {
    oldRescue.hostRef(node);
    newRescue.hostRef(node);
  };

  const toPane = (
    key: PaneKey,
    read: SideRead,
    path: string,
    label: string,
  ): Pane | null => {
    const plan = media.sidePlan(read, path, verified);
    switch (plan.kind) {
      case "absent":
        return null;
      case "pending":
        return { key, label, src: null, pending: true };
      case "error":
        return { key, label, src: null, error: plan.error };
      case "refused":
        return { key, label, src: null, bytes: plan.bytes };
      case "image":
        // Core constructs the inert data URL from its own read bytes only.
        if (!("bytes" in read) || read.bytes?.base64 == null)
          return { key, label, src: null, error: "notImage" };
        return {
          key,
          label,
          src: `data:${plan.mime};base64,${read.bytes.base64}`,
          bytes: plan.bytes,
        };
    }
  };
  const panes = [
    toPane("old", oldRead, oldPath, newAbsent ? "Deleted" : "Old"),
    toPane("new", newRead, filePath, oldAbsent ? "Added" : "New"),
  ].filter((pane): pane is Pane => pane !== null);
  // Include the displayed source identities, not just the paths/revs.
  // Worktree and index content may change under the same selected revision.
  // Keep giant data URLs as existing strings, never serialize or hash them.
  const scope: MediaScope = [
    id,
    filePath,
    oldPath,
    verified,
    pending,
    ...panes.flatMap((pane) => [
      pane.key,
      pane.label,
      pane.src,
      pane.pending,
      pane.error,
      pane.bytes,
    ]),
  ];
  const current = media.sameScope(state.scope, scope) ? state : null;
  const oldSrc = panes.find((pane) => pane.key === "old")?.src;
  const newSrc = panes.find((pane) => pane.key === "new")?.src;
  const sameOld = state.pairId === id && state.oldSrc === oldSrc;
  const sameNew = state.pairId === id && state.newSrc === newSrc;
  // Bind DOM generations and measurements per side, so retrying one side
  // does not remount or lose the other side's already-painted image.
  const nextState: PanesState = current ?? {
    scope,
    epoch: state.epoch + 1,
    pairId: id,
    oldSrc,
    newSrc,
    oldEpoch: state.oldEpoch + (sameOld ? 0 : 1),
    newEpoch: state.newEpoch + (sameNew ? 0 : 1),
    old: sameOld ? state.old : undefined,
    new: sameNew ? state.new : undefined,
    failed: {
      old: sameOld ? state.failed?.old : undefined,
      new: sameNew ? state.failed?.new : undefined,
    },
  };
  if (!current) setState(nextState);
  else if (current.viewing !== undefined && !interactive)
    setState({ ...current, viewing: undefined });
  const epoch = nextState.epoch;
  const latest = useLatestRef({ scope, epoch, interactive, pending });
  const isCurrent = () =>
    epoch === latest.current.epoch &&
    media.sameScope(scope, latest.current.scope);
  const patch = (next: Partial<PanesState>, action = false) => {
    if (
      !isCurrent() ||
      (action && (!latest.current.interactive || latest.current.pending))
    )
      return;
    setState((prev) =>
      prev.epoch === epoch && media.sameScope(prev.scope, scope)
        ? { ...prev, ...next }
        : prev,
    );
  };
  const markFailed = (key: PaneKey) => {
    if (!isCurrent()) return;
    setState((prev) =>
      prev.epoch === epoch && media.sameScope(prev.scope, scope)
        ? { ...prev, failed: { ...prev.failed, [key]: true } }
        : prev,
    );
  };

  // A refused side has nothing to show fullscreen, so the viewer indexes only
  // the sides that rendered an image.
  const shown = panes.filter(
    (pane): pane is Pane & { src: string } =>
      pane.src !== null && !current?.failed?.[pane.key],
  );
  // A data: URL decodes after the bytes land, and the box sizes (and the w × h
  // caption appears) only then, so settle waits for every shown image of THIS
  // pair to load or fail. Refused sides and the no-image line are final.
  useReportPaneSettled(
    !pending &&
      !panes.some((pane) => pane.pending) &&
      shown.every(
        (pane) =>
          current?.[pane.key] !== undefined || current?.failed?.[pane.key],
      ),
  );

  // The root renders on every arm, pending included (empty and unpadded, so an
  // embedding view lays out as before): it is where a pressed Retry's focus
  // lands once the retried read swaps the panes out.
  const shell = (content: ReactNode) => (
    <div
      ref={hostRef}
      tabIndex={-1}
      className={cn(
        "ph-no-capture flex items-start justify-center gap-8 outline-none",
        !pending && "p-6",
      )}
    >
      {content}
    </div>
  );

  if (pending) {
    return shell(null);
  }

  const images: LightboxImage[] = shown.map((pane) => ({
    src: pane.src,
    alt: pane.label,
    label: pane.label,
    naturalWidth: current?.[pane.key]?.w,
    naturalHeight: current?.[pane.key]?.h,
  }));
  const viewing = interactive ? (current?.viewing ?? null) : null;

  return shell(
    <>
      {panes.map((pane) => {
        // Keyed by the pair as well as the slot: an `<img>` kept across a
        // file switch paints the previous file until the new src decodes.
        const key = `${id}|${pane.key === "old" ? nextState.oldEpoch : nextState.newEpoch}|${pane.key}`;
        if (pane.pending) {
          return <PendingSide key={key} label={pane.label} />;
        }
        if (pane.error !== undefined || current?.failed?.[pane.key]) {
          const retry = pane.key === "old" ? retryOld : retryNew;
          const rescue = pane.key === "old" ? oldRescue : newRescue;
          return (
            <FailedSide
              key={key}
              label={pane.label}
              error={pane.error ?? "notImage"}
              onRetry={() => {
                if (isCurrent() && latest.current.interactive) retry?.();
              }}
              disabled={!interactive}
              retryRef={rescue.retryRef}
            />
          );
        }
        if (pane.src === null) {
          return (
            <RefusedSide key={key} label={pane.label} bytes={pane.bytes} />
          );
        }
        const { src } = pane;
        return (
          <ImageSide
            key={key}
            disabled={!interactive}
            label={pane.label}
            onMeasure={(size) => patch({ [pane.key]: size })}
            onFail={() => markFailed(pane.key)}
            onOpen={() =>
              patch(
                { viewing: shown.findIndex((s) => s.key === pane.key) },
                true,
              )
            }
            size={current?.[pane.key]}
            bytes={pane.bytes}
            src={src}
          />
        );
      })}
      {panes.length === 0 && (
        <p className="py-8 text-xs text-muted-foreground">
          Could not load this image.
        </p>
      )}
      {/* Nested here rather than at a shared host: Base UI suppresses a parent
          dialog's Escape only for a dialog inside its React tree, and these
          panes render inside StashesDialog on one of their routes. */}
      <ImageLightbox
        images={images}
        index={viewing ?? 0}
        onIndexChange={(next) => patch({ viewing: next }, true)}
        onOpenChange={(open) => {
          if (!open) patch({ viewing: undefined });
        }}
        open={viewing !== null}
      />
    </>,
  );
}

/**
 * Old/new rendering for binary image files, replacing the "binary file"
 * placeholder wherever local revisions are available.
 */
export function ImageDiff({
  repoPath,
  filePath,
  oldPath,
  revs,
}: {
  repoPath: string;
  filePath: string;
  /** The old side's path: the diff's rename source, else `filePath`. */
  oldPath: string;
  revs: ImageRevs;
}) {
  return (
    // ph-no-capture: user image content — block from session replay.
    <div className="ph-no-capture flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-auto">
        <ImagePanes
          repoPath={repoPath}
          filePath={filePath}
          oldPath={oldPath}
          revs={revs}
        />
      </div>
    </div>
  );
}
