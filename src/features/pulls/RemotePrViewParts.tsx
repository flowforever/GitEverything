import { ClockIcon, FolderOpenIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import {
  type ComponentProps,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { DetailRailRow } from "@/components/detail-rail";
import { DisabledReasonButton } from "@/components/disabled-reason-button";
import {
  FileListLayoutToggle,
  FileListScopeIcon,
} from "@/components/file-list-layout-toggle";
import { InfoNote } from "@/components/info-note";
import { openedFileFallback } from "@/components/opened-files";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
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
import { DiffFileViewToggle } from "@/features/diff/DiffFileViewToggle";
import { DiffPlaceholder } from "@/features/diff/DiffPlaceholder";
import {
  DiffContent,
  type DiffLineAnchor,
  type LineWidget,
} from "@/features/diff/DiffSurfaceLazy";
import { useReportPaneSettled } from "@/features/diff/diff-pane-hold";
import { DiffPresentationOwner } from "@/features/diff/diff-presentation-state";
import {
  FileSlots,
  keyedPaneView,
  placeholderPaneView,
  type SlotRead,
  useFileSlots,
  useSlotRead,
  useSlotRetained,
  useSlotWidget,
} from "@/features/diff/file-slot";
import { imageMime, isSvgDiffPath } from "@/features/diff/ImageDiff";
import { subscribeLineComposer } from "@/features/diff/line-composer-store";
import { useFullFilePreference } from "@/features/diff/view-preferences";
import {
  LAYOUT_COMPOSER_HELD,
  lineComposerOpen,
} from "@/features/diff/whitespace-mode";
import { TimeTrackingControls } from "@/features/issues/RemoteIssueViewParts";
import { recordDiagnostic } from "@/lib/diagnostics";
import { presentError } from "@/lib/error-summary";
import {
  classifyHeaderOnlyDiff,
  sectionIsBinary,
  sectionOldFilePath,
} from "@/lib/git/diff-split";
import { FULL_OID_RE } from "@/lib/git/oid";
import {
  useAddMrSpentTime,
  useGlMrTimeStats,
  useObjectsPresent,
  useSetMrTimeEstimate,
} from "@/lib/git/queries";
import { usePrSnapshotFiles } from "@/lib/git/queries/pr-snapshot";
import type { RemoteLens, ReviewThreadOut } from "@/lib/git/types";
import { formatBinding } from "@/lib/hotkeys/binding";
import { useEffectiveBindings, useHotkeyAction } from "@/lib/hotkeys/hotkeys";
import { useT } from "@/lib/i18n/runtime";
import type { ReviewDraft } from "@/lib/pulls/review-drafts";
import type { ReviewFinding } from "@/lib/pulls/review-workbench";
import { useDiffNavigation } from "@/lib/settings/diff-navigation";
import { useUiStore } from "@/lib/stores/ui";
import { DefinitionSourceOpenContext } from "./definition/open-unchanged-source";
import { ReviewDefinitionNavigation } from "./definition/ReviewDefinitionNavigation";
import type { ReviewDefinitionPosition } from "./definition/review-definition-position";
import { prepareFileScrollTransition } from "./file-scroll-transition";
import {
  type DiffThreadWiring,
  groupInlineDiscussions,
  type InlineDiscussionExpansion,
  InlineDiscussionGutters,
  InlineReviewThreads,
  useInlineDiscussionExpansion,
} from "./InlineReviewDiscussions";
import {
  MrLocalChangesTree,
  MrLocalFileDiff,
  MrLocalWorktreeIndicator,
} from "./MrLocalChanges";
import type { MrChatFileNavigationRequest } from "./mr-chat/useMrChatFileNavigation";
import type { MrLocalWorktree } from "./mr-local-worktree";
import { DraftCommentCard } from "./PendingReviewBar";
import { PrChangedFilesNav } from "./PrChangedFilesNav";
import { type ChangeFileNavigation, PrChangesNav } from "./PrChangesNav";
import { PrChatFileNavigation } from "./PrChatFileNavigation";
import { PrCodeImportLinks } from "./PrCodeImportLinks";
import {
  type ContinuousFileJump,
  continuousFileRows,
  FitFileHeightButton,
  PrContinuousFiles,
} from "./PrContinuousFiles";
import { PrFileContextMarker } from "./PrFileContextMarker";
import { PrFileHistoryButton } from "./PrFileHistoryButton";
import {
  type PrFileListLayout,
  PrFilesTree,
  type PrTreeFile,
} from "./PrFilesTree";
import { PrFullFileLoading } from "./PrFullFileLoading";
import { PrImportTargetPicker } from "./PrImportTargetPicker";
import {
  type RecoveryLineCounts,
  recoveryLineCounts,
} from "./recovery-line-counts";
import { ReviewComparisonContext } from "./review-comparison-context";
import {
  type PrDiffContextResource,
  usePrDiffContext,
} from "./usePrDiffContext";
import {
  type PrFileHistory,
  type PrFileVisit,
  usePrFileHistory,
} from "./usePrFileHistory";
import { usePrImportNavigation } from "./usePrImportNavigation";

type PrFile = { path: string; additions: number; deletions: number };
const PrSourceFile = lazy(() =>
  import("./PrSourceFile").then((module) => ({ default: module.PrSourceFile })),
);

import { PrDiffImage } from "./PrDiffImage";

const PrFullFileDiff = lazy(() =>
  import("./PrFullFileDiff").then((module) => ({
    default: module.PrFullFileDiff,
  })),
);

type PrFileView =
  | {
      kind: "diff";
      path: string;
      headSha: string | null;
      lens: RemoteLens;
      number: number | undefined;
    }
  | {
      kind: "source";
      path: string;
      headSha: string;
      lens: RemoteLens;
      statusLabel: string;
    }
  | {
      kind: "full";
      path: string;
      headSha: string;
      lens: RemoteLens;
      number: number;
    };

const ignoreSlotRead = () => undefined;
const NO_OPEN_PREVIEWS: ReadonlySet<string> = new Set();

type PrImportWiring = {
  onOpenImport?: ComponentProps<typeof PrCodeImportLinks>["onOpen"];
  getImportSource?: ComponentProps<typeof PrCodeImportLinks>["getSource"];
  importDisabled?: boolean;
};

/** The "Files" sub-tab: a file list down the left, the selected file's diff on
 *  the right. Presentational — the parent owns the selection + diff query.
 *  Review threads anchored to the selected file render under their exact line. */
export function PrFilesPane({
  presentationIdentity,
  files,
  localWorktree,
  fileRailWidth,
  binaryPaths,
  effectivePath,
  waitingClosedSelection = false,
  onSelectPath,
  onNonChangedUserNavigation,
  restoredClosedPath,
  onClosedPathRestored,
  fileDiff,
  isPending,
  isError,
  isPaused,
  isFetching,
  onRetry,
  dataIsPlaceholder,
  threads,
  drafts,
  repoPath,
  lens,
  number,
  lineWidget,
  onQuote,
  onReply,
  onResolve,
  pendingWrites,
  provider,
  apply,
  fileDiffLookup,
  mentions,
  blameRev,
  changesIncomplete = false,
  interactionEnabled = true,
  fileHistory,
  navigationRequest,
  onNavigationConsumed,
  continuous,
  aiFindings,
  aiFindingCounts,
}: {
  presentationIdentity?: string;
  aiFindings?: readonly { finding: ReviewFinding; render: () => ReactNode }[];
  aiFindingCounts?: ReadonlyMap<
    string,
    { count: number; severity: "high" | "medium" | "low" }
  >;
  fileRailWidth?: number;
  files: PrFile[];
  localWorktree?: MrLocalWorktree | null;
  /** Rows to show as binary (`binaryRowPaths`: 0/0 forge counts over a marker
   *  section); absent/empty = no rows flagged. */
  binaryPaths?: ReadonlySet<string>;
  effectivePath: string | null;
  waitingClosedSelection?: boolean;
  onSelectPath: (path: string) => void;
  onNonChangedUserNavigation?: () => void;
  restoredClosedPath?: string | null;
  onClosedPathRestored?: () => void;
  fileDiff: ComponentProps<typeof DiffContent>["data"];
  isPending: boolean;
  isError: boolean;
  isPaused?: boolean;
  /** The diff read has a fetch in flight; over `isError` it hasn't settled. */
  isFetching: boolean;
  onRetry?: () => void;
  dataIsPlaceholder?: boolean;
  /** All PR review threads; the pane anchors those on the selected file. */
  threads?: ReviewThreadOut[];
  /** Pending-review drafts; those on the selected file render as anchored cards
   *  under their line (needs `repoPath`/`lens`/`number` for the edit/delete writes). */
  drafts?: ReviewDraft[];
  repoPath?: string;
  /** The origin|upstream lens the parent PR view resolved — part of the draft
   *  store's key, so the cards can't edit the other lens's same-numbered PR. */
  lens?: RemoteLens;
  number?: number;
  /** The inline line-comment composer, passed straight to the diff. Absent =
   *  a read-only diff (unchanged). */
  lineWidget?: LineWidget;
  /** PR head sha — pins the file-row Blame at the PR's tip. Omit to hide Blame. */
  blameRev?: string;
  /** An incomplete MR file list cannot classify other paths as unchanged. */
  changesIncomplete?: boolean;
  /** The parent is showing this request's settled, interactive details. */
  interactionEnabled?: boolean;
  /** Owned above the Files section so visits and scope survive its remount. */
  fileHistory?: PrFileHistory;
  navigationRequest?: MrChatFileNavigationRequest;
  continuous?: {
    follow: boolean;
    onToggleHeight?: () => void;
    lineWidgetFor: (path: string) => LineWidget | undefined;
    /** A verified, same-MR old comparison remains on screen until adopted.
     * Retain its read-only widget table so an existing composer does not
     * collapse the viewport while ordinary interaction remains disabled. */
    comparisonHeld?: boolean;
  };
  onNavigationConsumed?: (id: string) => void;
} & DiffThreadWiring) {
  const t = useT();
  const diffEntity = `${lens ?? ""}#${number ?? ""}`;
  const scopeKey = JSON.stringify([repoPath, diffEntity, blameRev ?? null]);
  const [localSelection, setLocalSelection] = useState<{
    scope: string;
    worktree: string;
    path: string;
  } | null>(null);
  const localEntry =
    interactionEnabled &&
    localWorktree &&
    localSelection?.scope === scopeKey &&
    localSelection.worktree === localWorktree.path &&
    !navigationRequest
      ? localWorktree.status.entries.find(
          (entry) => entry.path === localSelection.path,
        )
      : undefined;
  useLayoutEffect(() => {
    if (localSelection && !localEntry) setLocalSelection(null);
  }, [localSelection, localEntry]);
  function selectLocalFile(path: string) {
    if (!interactionEnabled || !localWorktree || lineComposerOpen()) return;
    if (!localWorktree.status.entries.some((entry) => entry.path === path))
      return;
    recordDiagnostic("mr_local_file_select_started");
    useUiStore.getState().noteUserInteraction();
    onNonChangedUserNavigation?.();
    setLocalSelection({ scope: scopeKey, worktree: localWorktree.path, path });
    recordDiagnostic("mr_local_file_selected");
  }
  function closeLocalFile() {
    recordDiagnostic("mr_local_file_close_started");
    setLocalSelection(null);
    recordDiagnostic("mr_local_file_closed");
  }
  const [definitionRequest, setDefinitionRequest] =
    useState<MrChatFileNavigationRequest>();
  const definitionSequence = useRef(0);
  const effectiveNavigationRequest =
    navigationRequest ??
    (definitionRequest?.repoPath === repoPath &&
    definitionRequest?.number === number &&
    definitionRequest?.lens === (lens ?? "origin") &&
    definitionRequest?.headSha === blameRev
      ? definitionRequest
      : undefined);
  const consumeNavigation = (id: string) => {
    if (id.startsWith("definition:")) {
      setDefinitionRequest((previous) =>
        previous?.id === id ? undefined : previous,
      );
    } else {
      setDefinitionRequest(undefined);
      onNavigationConsumed?.(id);
    }
  };
  const discussionExpansion = useInlineDiscussionExpansion(scopeKey);
  const [quickOpenKey, setQuickOpenKey] = useState<string | null>(null);
  const bindings = useEffectiveBindings();
  const quickOpenBinding = bindings.get("review-quick-open");
  const gotoBinding = bindings.get("diff-go-to-line");
  const [fileListLayout, setFileListLayout] =
    useState<PrFileListLayout>("tree");
  const navigationPrefs = useDiffNavigation();
  const ownHistory = usePrFileHistory(
    scopeKey,
    effectivePath,
    interactionEnabled && fileHistory === undefined,
  );
  const history = fileHistory ?? ownHistory;
  const [flowState, setFlowState] = useState<{
    key: string;
    path: string | null;
    previews: ReadonlySet<string>;
    jump: ContinuousFileJump | null;
  }>(() => ({ key: "", path: null, previews: new Set(), jump: null }));
  const sequence = useRef(0);
  const openedPreviews =
    flowState.key === scopeKey ? flowState.previews : NO_OPEN_PREVIEWS;
  const flowPath = flowState.key === scopeKey ? flowState.path : null;
  const flowJump = flowState.key === scopeKey ? flowState.jump : null;
  const restoreVisit =
    history.current?.kind === "source" ||
    history.previous !== null ||
    history.next !== null
      ? history.current
      : null;
  const [treeReveal, setTreeReveal] = useState<{
    key: string;
    path: string;
    id: number;
    active: boolean;
  } | null>(() =>
    restoreVisit
      ? { key: scopeKey, path: restoreVisit.path, id: 1, active: true }
      : null,
  );
  if (treeReveal !== null && treeReveal.key !== scopeKey)
    setTreeReveal(
      restoreVisit
        ? {
            key: scopeKey,
            path: restoreVisit.path,
            id: treeReveal.id + 1,
            active: true,
          }
        : { ...treeReveal, key: scopeKey, active: false },
    );
  const [emptyScope, setEmptyScope] = useState({
    key: scopeKey,
    allFiles: false,
  });
  const scope = {
    allFiles:
      history.current?.allFiles ??
      (emptyScope.key === scopeKey && emptyScope.allFiles),
    sourcePath:
      history.current?.kind === "source" && blameRev
        ? { path: history.current.path, headSha: blameRev }
        : null,
  };
  const [preferFullFile, setPreferredFullFile] = useFullFilePreference();
  const [navigationFull, setNavigationFull] = useState<{
    scope: string;
    path: string;
  } | null>(null);
  if (navigationFull && (navigationFull.scope !== scopeKey || preferFullFile))
    setNavigationFull(null);
  const navigationPath =
    navigationFull?.scope === scopeKey ? navigationFull.path : null;
  const composerOpen = useSyncExternalStore(
    subscribeLineComposer,
    lineComposerOpen,
  );
  const snapshotReady =
    !!repoPath &&
    number !== undefined &&
    number > 0 &&
    !!blameRev &&
    FULL_OID_RE.test(blameRev);
  const snapshot = usePrSnapshotFiles(
    repoPath ?? "",
    number ?? 0,
    blameRev,
    lens ?? "origin",
    (scope.allFiles ||
      ((preferFullFile || navigationPath !== null) &&
        provider === "gitlab" &&
        (lens ?? "origin") === "origin")) &&
      snapshotReady,
  );
  const changedPaths = useMemo(
    () => new Set(files.map((file) => file.path)),
    [files],
  );
  const sourcePaths = useMemo(
    () =>
      new Set(
        snapshot.data
          ?.filter((file) => !file.undecodable)
          .map((file) => file.path),
      ),
    [snapshot.data],
  );
  const { comparison } = useContext(ReviewComparisonContext);
  const statsScopeKey = JSON.stringify([
    scopeKey,
    comparison?.targetBranch,
    comparison?.refs?.baseSha,
    comparison?.refs?.startSha,
  ]);
  const [recoveredCounts, setRecoveredCounts] = useState<{
    scope: string;
    byPath: ReadonlyMap<string, RecoveryLineCounts>;
  } | null>(null);
  const reportRecoveredStats = useCallback(
    (path: string, counts: RecoveryLineCounts) => {
      setRecoveredCounts((old) => {
        const previous = old?.scope === statsScopeKey ? old.byPath : undefined;
        const existing = previous?.get(path);
        if (
          existing?.additions === counts.additions &&
          existing.deletions === counts.deletions
        )
          return old;
        return {
          scope: statsScopeKey,
          byPath: new Map(previous).set(path, counts),
        };
      });
    },
    [statsScopeKey],
  );
  const initialChangedRows = useMemo<
    (PrFile & { statsUnknown?: boolean })[]
  >(() => {
    if (provider !== "gitlab" || isPending || isError || dataIsPlaceholder)
      return files;
    return files.map((file) => {
      if (file.additions !== 0 || file.deletions !== 0) return file;
      const section =
        fileDiffLookup?.(file.path) ??
        (fileDiff?.filePath === file.path ? fileDiff.text : undefined);
      if (section) {
        if (
          sectionIsBinary(section) ||
          classifyHeaderOnlyDiff(section) !== null
        )
          return file;
        const counts = recoveryLineCounts(section);
        if (counts) return { ...file, ...counts };
      }
      return { ...file, statsUnknown: true };
    });
  }, [
    files,
    provider,
    isPending,
    isError,
    dataIsPlaceholder,
    fileDiffLookup,
    fileDiff,
  ]);
  const changedRows = useMemo(() => {
    if (recoveredCounts?.scope !== statsScopeKey) return initialChangedRows;
    return initialChangedRows.map((row) => {
      const counts = recoveredCounts.byPath.get(row.path);
      return counts ? { ...row, ...counts, statsUnknown: false } : row;
    });
  }, [initialChangedRows, recoveredCounts, statsScopeKey]);
  const treeFiles = useMemo<PrTreeFile[]>(() => {
    if (!scope.allFiles || !snapshot.data) return changedRows;
    return [
      ...changedRows,
      ...snapshot.data
        .filter((file) => file.undecodable || !changedPaths.has(file.path))
        .map((file, index) => ({
          path: file.path,
          sourceOnly: true as const,
          undecodable: file.undecodable,
          entryId: file.undecodable ? String(index) : undefined,
        })),
    ];
  }, [changedRows, scope.allFiles, snapshot.data, changedPaths]);
  const sourcePath =
    scope.allFiles &&
    scope.sourcePath !== null &&
    scope.sourcePath.headSha === blameRev &&
    (snapshot.data === undefined || sourcePaths.has(scope.sourcePath.path)) &&
    !changedPaths.has(scope.sourcePath.path)
      ? scope.sourcePath
      : null;
  const restoreSource =
    sourcePath !== null && flowState.key !== scopeKey ? sourcePath.path : null;
  const continuousEnabled = continuous !== undefined;
  const flowPreviews = useMemo(() => {
    if (!continuousEnabled) return NO_OPEN_PREVIEWS;
    const entries = new Set([...history.openedPaths, ...openedPreviews]);
    if (restoreSource) entries.add(restoreSource);
    return new Set(
      [...entries].filter(
        (path) => snapshot.data === undefined || sourcePaths.has(path),
      ),
    );
  }, [
    continuousEnabled,
    history.openedPaths,
    openedPreviews,
    restoreSource,
    snapshot.data,
    sourcePaths,
  ]);
  const flowRows = useMemo(
    () => continuousFileRows(changedRows, flowPreviews),
    [changedRows, flowPreviews],
  );
  // A verified close/reopen restore is an automatic selection, not a user
  // pick. The viewport may have already observed its old default card;
  // issue the existing instant alignment once, before it can override the
  // restored parent selection. Clear the private receipt after consumption.
  const consumedClosedPath = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!restoredClosedPath) {
      consumedClosedPath.current = null;
      return;
    }
    if (
      consumedClosedPath.current === restoredClosedPath ||
      !interactionEnabled ||
      restoredClosedPath !== effectivePath ||
      !changedPaths.has(restoredClosedPath)
    )
      return;
    consumedClosedPath.current = restoredClosedPath;
    if (continuous) {
      const jump = {
        path: restoredClosedPath,
        sequence: ++sequence.current,
        instant: true,
      };
      setFlowState((old) => ({
        key: scopeKey,
        path: restoredClosedPath,
        previews: old.key === scopeKey ? old.previews : new Set(),
        jump,
      }));
    }
    onClosedPathRestored?.();
  }, [
    restoredClosedPath,
    interactionEnabled,
    effectivePath,
    changedPaths,
    continuous,
    scopeKey,
    onClosedPathRestored,
  ]);
  const shownPath = waitingClosedSelection
    ? null
    : continuous
      ? flowPath && flowRows.some((row) => row.path === flowPath)
        ? flowPath
        : (restoreSource ?? effectivePath)
      : (sourcePath?.path ?? effectivePath);
  if (navigationFull && shownPath !== navigationFull.path)
    setNavigationFull(null);
  const shownSource = continuous
    ? shownPath !== null && flowPreviews.has(shownPath)
    : sourcePath !== null;
  const openedPaths = history.openedPaths.filter(
    (path) =>
      !changedPaths.has(path) &&
      (snapshot.data === undefined || sourcePaths.has(path)),
  );
  const showFileViewToggle =
    shownPath !== null && !shownSource && changedPaths.has(shownPath);
  const comparisonSupported =
    provider === "gitlab" && (lens ?? "origin") === "origin";
  const compatibleFile = (path: string) => {
    const patch = fileDiffLookup?.(path);
    return !imageMime(path) && !(patch && sectionIsBinary(patch));
  };
  const fullFile =
    showFileViewToggle &&
    (preferFullFile || navigationPath === shownPath) &&
    comparisonSupported &&
    snapshotReady &&
    compatibleFile(shownPath);
  const interactionReason = "Wait for the selected request to finish opening.";
  const fullFileReason = !interactionEnabled
    ? interactionReason
    : !comparisonSupported
      ? "Full file comparison is available for GitLab merge requests on origin."
      : shownPath && !compatibleFile(shownPath)
        ? "Full file comparison is available for text files."
        : !snapshotReady
          ? "Reload this request to read the file at its head commit."
          : composerOpen
            ? LAYOUT_COMPOSER_HELD
            : undefined;
  function toggleFileScope() {
    recordDiagnostic(
      scope.allFiles ? "file_scope_changes_started" : "file_scope_all_started",
    );
    if (
      !interactionEnabled ||
      lineComposerOpen() ||
      (!snapshotReady && !scope.allFiles)
    ) {
      recordDiagnostic("file_scope_blocked");
      return;
    }
    useUiStore.getState().noteUserInteraction();
    const path =
      scope.allFiles && scope.sourcePath
        ? (effectivePath ?? scope.sourcePath.path)
        : (shownPath ?? history.current?.path);
    if (path)
      history.visit({ path, kind: "change", allFiles: !scope.allFiles });
    else setEmptyScope({ key: scopeKey, allFiles: !scope.allFiles });
    recordDiagnostic("file_scope_selected");
  }
  function setFileMode(full: boolean, path = shownPath) {
    if (!path || !interactionEnabled || !showFileViewToggle) return;
    if (
      full &&
      (!snapshotReady ||
        !comparisonSupported ||
        !compatibleFile(path) ||
        lineComposerOpen())
    )
      return;
    useUiStore.getState().noteUserInteraction();
    setNavigationFull(null);
    setPreferredFullFile(full);
  }
  useHotkeyAction(
    "pr-toggle-all-files",
    toggleFileScope,
    interactionEnabled && !composerOpen && (snapshotReady || scope.allFiles),
  );
  useHotkeyAction(
    "pr-toggle-full-file",
    () => setFileMode(!fullFile),
    interactionEnabled &&
      !localEntry &&
      showFileViewToggle &&
      (fullFile || fullFileReason === undefined),
  );
  const sourceLabel = changesIncomplete ? "Not in loaded changes" : "Unchanged";
  function revealFile(path: string) {
    setTreeReveal((previous) => ({
      key: scopeKey,
      path,
      id: (previous?.id ?? 0) + 1,
      active: true,
    }));
  }
  function changeFileListLayout(layout: PrFileListLayout) {
    if (layout === fileListLayout) return;
    setFileListLayout(layout);
    if (shownPath) revealFile(shownPath);
  }
  useHotkeyAction(
    "toggle-changes-tree",
    () => changeFileListLayout(fileListLayout === "tree" ? "flat" : "tree"),
    interactionEnabled && !composerOpen,
  );
  function rememberCurrentFileScroll() {
    if (continuous && !continuous.follow && shownPath && contentRef.current)
      history.rememberScroll(shownPath, contentRef.current.scrollTop);
  }
  function navigateFile(
    visit: PrFileVisit,
    options?: {
      record?: false;
      reveal?: false;
      instant?: true;
      keepLocal?: boolean;
    },
  ) {
    if (!interactionEnabled || lineComposerOpen()) return;
    if (
      continuous &&
      !continuous.follow &&
      !options?.instant &&
      shownPath !== visit.path
    )
      prepareFileScrollTransition(
        contentRef.current,
        visit.path,
        navigationPrefs,
      );
    if (!options?.keepLocal) setLocalSelection(null);
    useUiStore.getState().noteUserInteraction();
    if (options?.record !== false) {
      rememberCurrentFileScroll();
      history.visit(visit);
    }
    if (continuous) {
      const jump = {
        path: visit.path,
        sequence: ++sequence.current,
        instant: options?.instant,
        scrollTop:
          options?.record === false && !continuous.follow
            ? visit.scrollTop
            : undefined,
      };
      setFlowState((old) => {
        const next = new Set(old.key === scopeKey ? old.previews : []);
        if (visit.kind === "source") next.add(visit.path);
        return { key: scopeKey, previews: next, path: visit.path, jump };
      });
    }
    if (visit.kind === "change") onSelectPath(visit.path);
    else onNonChangedUserNavigation?.();
    if (options?.reveal !== false) revealFile(visit.path);
    else
      setTreeReveal((previous) =>
        previous?.active ? { ...previous, active: false } : previous,
      );
  }
  const selectFile = (path: string) =>
    navigateFile(
      {
        path,
        kind:
          scope.allFiles && sourcePaths.has(path) && !changedPaths.has(path)
            ? "source"
            : "change",
        allFiles: scope.allFiles,
      },
      // The tree owns its row focus; an external reveal would clear that intent.
      { reveal: false },
    );
  function selectChangedFile(path: string) {
    navigateFile({ path, kind: "change", allFiles: scope.allFiles });
  }
  function moveFileHistory(direction: "back" | "forward") {
    if (!interactionEnabled || lineComposerOpen()) return;
    rememberCurrentFileScroll();
    const visit = direction === "back" ? history.back() : history.forward();
    if (visit) navigateFile(visit, { record: false });
  }
  function jumpFileHistory(index: number, expected: PrFileVisit) {
    if (!interactionEnabled || lineComposerOpen()) return;
    rememberCurrentFileScroll();
    const visit = history.goTo(index, expected);
    if (visit) navigateFile(visit, { record: false });
  }
  const historyHeldReason = !interactionEnabled
    ? interactionReason
    : composerOpen
      ? LAYOUT_COMPOSER_HELD
      : undefined;
  useHotkeyAction(
    "pr-file-back",
    () => moveFileHistory("back"),
    historyHeldReason === undefined && history.previous !== null,
  );
  useHotkeyAction(
    "pr-file-forward",
    () => moveFileHistory("forward"),
    historyHeldReason === undefined && history.next !== null,
  );
  const changesLabel = provider === "gitlab" ? "MR changes" : "PR changes";
  // Markdown preview reads the file at the PR head, so it's offered only once
  // that commit is a local object (after a Check out PR or a fetch).
  const headPresent = useObjectsPresent(
    repoPath ?? null,
    blameRev ? [blameRev] : [],
  );
  const previewRev =
    repoPath && blameRev && headPresent.data === true ? blameRev : undefined;
  // The file's diff swaps through the pane's two-slot hold, within this pull
  // request; another one re-targets the shown slot in place.
  const view: PrFileView | null = shownPath
    ? sourcePath
      ? {
          kind: "source",
          path: sourcePath.path,
          headSha: sourcePath.headSha,
          lens: lens ?? "origin",
          statusLabel: changesIncomplete
            ? "Not in loaded changes"
            : "No MR changes",
        }
      : fullFile && snapshotReady && blameRev && number !== undefined
        ? {
            kind: "full",
            path: shownPath,
            headSha: blameRev,
            lens: lens ?? "origin",
            number,
          }
        : {
            kind: "diff",
            path: shownPath,
            headSha: blameRev ?? null,
            lens: lens ?? "origin",
            number,
          }
    : null;
  const diffTarget = view
    ? keyedPaneView(repoPath ?? "", diffEntity, JSON.stringify(view), view)
    : placeholderPaneView(diffEntity);
  const diffSlots = useFileSlots(diffTarget);
  const contentRef = useRef<HTMLDivElement>(null);
  const restoreHeightFocus = useRef<boolean | null>(null);
  const followsContent = continuous?.follow;
  useLayoutEffect(() => {
    if (restoreHeightFocus.current !== followsContent) return;
    restoreHeightFocus.current = null;
    const pane = contentRef.current;
    (pane?.closest("[data-review-paged-frame]") ?? pane)
      ?.querySelector<HTMLButtonElement>("[data-review-height-switch]")
      ?.focus({ preventScroll: true });
  }, [followsContent]);
  const flowReady =
    !isPending &&
    !dataIsPlaceholder &&
    (fileDiff !== undefined || (isError && !isFetching));
  const fileReadReady = continuous
    ? flowReady
    : !diffSlots.holding &&
      !diffSlots.read.loading &&
      !diffSlots.read.placeholder;
  const importDisabled =
    !interactionEnabled || !snapshotReady || !fileReadReady;
  const externalImport = useRef<
    ((position: ReviewDefinitionPosition) => boolean) | null
  >(null);
  const importLinks = usePrImportNavigation({
    repoPath: repoPath ?? "",
    number: number ?? 0,
    lens: lens ?? "origin",
    headSha: blameRev ?? "",
    path: shownPath,
    enabled: !importDisabled,
    comparisonSupported,
    onExternalImport: (position) => externalImport.current?.(position) ?? false,
    onNavigate: (target) => {
      navigateFile({
        path: target,
        kind: changedPaths.has(target) ? "change" : "source",
        allFiles: !changedPaths.has(target) || scope.allFiles,
      });
    },
  });

  const discussions = {
    threads,
    expansion: discussionExpansion,
    onQuote,
    onReply,
    onResolve,
    pendingWrites,
    provider,
    apply,
    fileDiffLookup,
    mentions,
  };
  function missingPatchRecovery(
    path: string,
    active: boolean,
    section?: string,
  ) {
    if (
      provider !== "gitlab" ||
      !changedPaths.has(path) ||
      isPending ||
      isError ||
      isPaused ||
      dataIsPlaceholder ||
      !interactionEnabled ||
      (fileDiff === undefined && section === undefined) ||
      (section &&
        (sectionIsBinary(section) ||
          classifyHeaderOnlyDiff(section) !== null ||
          /^@@ /m.test(section)))
    ) {
      return undefined;
    }
    return {
      active,
      available: Boolean(
        comparisonSupported &&
          repoPath &&
          number &&
          blameRev &&
          FULL_OID_RE.test(blameRev),
      ),
      onRecoveredStats: reportRecoveredStats,
    };
  }
  function closePreview(path: string) {
    if (!interactionEnabled || lineComposerOpen()) return;
    history.closeSource(path);
    const index = flowRows.findIndex((row) => row.path === path);
    const nextSource = openedFileFallback(openedPaths, path);
    const fallback =
      nextSource ??
      flowRows.slice(index + 1).find((row) => !row.temporary)?.path ??
      flowRows.slice(0, Math.max(0, index)).findLast((row) => !row.temporary)
        ?.path ??
      effectivePath ??
      null;
    const wasCurrent = shownPath === path;
    const jump =
      wasCurrent && fallback
        ? { path: fallback, sequence: ++sequence.current, instant: true }
        : flowJump;
    setFlowState({
      key: scopeKey,
      previews: new Set([...flowPreviews].filter((open) => open !== path)),
      path: wasCurrent ? fallback : flowPath,
      jump,
    });
    if (wasCurrent) {
      if (fallback)
        navigateFile(
          {
            path: fallback,
            kind: nextSource ? "source" : "change",
            allFiles: scope.allFiles || Boolean(nextSource),
          },
          { instant: true, keepLocal: Boolean(localEntry) },
        );
      else history.clear();
      // Keep keyboard navigation in the scrolling area when the active preview closes.
      if (!localEntry) contentRef.current?.focus({ preventScroll: true });
    } else {
      if (history.current?.path === path && shownPath) {
        history.visit({
          path: shownPath,
          kind: shownSource ? "source" : "change",
          allFiles: scope.allFiles,
        });
      }
      useUiStore.getState().noteUserInteraction();
    }
  }
  const fileActions = (
    path?: string,
    scrollToChange?: (target: HTMLElement) => boolean,
    keyboard?: ChangeFileNavigation,
  ) => (
    <div className="flex shrink-0 items-center gap-1">
      <PrChangedFilesNav
        files={files}
        treeFiles={treeFiles}
        currentPath={shownPath}
        onSelectPath={selectChangedFile}
        disabled={!interactionEnabled || composerOpen}
        onHistory={moveFileHistory}
        historyControls={
          <span
            role="group"
            aria-label="File history navigation"
            className="inline-flex shrink-0 items-center gap-1"
          >
            <PrFileHistoryButton
              direction="back"
              disabled={
                historyHeldReason !== undefined || history.previous === null
              }
              reason={
                historyHeldReason ??
                (history.previous === null
                  ? "No earlier file in this request's history."
                  : undefined)
              }
              history={history.entries}
              cursor={history.cursor}
              onStep={() => moveFileHistory("back")}
              onJump={jumpFileHistory}
            />
            <PrFileHistoryButton
              direction="forward"
              disabled={
                historyHeldReason !== undefined || history.next === null
              }
              reason={
                historyHeldReason ??
                (history.next === null
                  ? "No later file in this request's history."
                  : undefined)
              }
              history={history.entries}
              cursor={history.cursor}
              onStep={() => moveFileHistory("forward")}
              onJump={jumpFileHistory}
            />
          </span>
        }
      />
      {showFileViewToggle && (
        <>
          <span aria-hidden className="mx-0.5 h-3.5 w-px bg-border" />
          <PrChangesNav
            key={
              continuous
                ? (shownPath ?? "empty")
                : diffTarget.kind === "file"
                  ? diffTarget.key
                  : "empty"
            }
            contentRef={contentRef}
            path={path}
            scrollToChange={scrollToChange}
            keyboard={keyboard}
            disabled={!interactionEnabled || !fileReadReady}
          />
          <DiffFileViewToggle
            full={fullFile}
            onChange={setFileMode}
            disabled={!interactionEnabled || composerOpen}
            reason={composerOpen ? LAYOUT_COMPOSER_HELD : interactionReason}
            fullDisabled={fullFileReason !== undefined}
            fullReason={fullFileReason}
          />
        </>
      )}
    </div>
  );
  const continuousBody = continuous && (
    <>
      <PrChatFileNavigation
        request={effectiveNavigationRequest}
        scope={{
          repoPath: repoPath ?? "",
          number: number ?? 0,
          lens: lens ?? "origin",
          headSha: blameRev ?? "",
        }}
        contentRef={contentRef}
        shownPath={shownPath}
        kind={shownSource ? "source" : fullFile ? "full" : "diff"}
        allFiles={scope.allFiles}
        enabled={interactionEnabled && !composerOpen}
        settled={flowReady}
        canExpandFull={fullFileReason === undefined}
        onNavigate={(visit) => navigateFile(visit, { instant: true })}
        onExpandFull={() =>
          shownPath && setNavigationFull({ scope: scopeKey, path: shownPath })
        }
        onConsumed={consumeNavigation}
      />
      {flowRows.length === 0 ? (
        <DiffPlaceholder message="Select a file to see its changes" />
      ) : (
        <PrContinuousFiles
          key={statsScopeKey}
          rows={flowRows}
          active={shownPath}
          jump={flowJump}
          follow={continuous.follow}
          navigationPrefs={navigationPrefs}
          gotoBinding={gotoBinding}
          stickyInset={0}
          enabled={interactionEnabled}
          scrollRef={contentRef}
          onVisible={(path) =>
            setFlowState((old) => {
              // An observer from the preceding render can report a visible
              // file while an explicit tree jump is queued. Never overwrite
              // that newer navigation intent with the older scroll sample.
              if (
                old.key === scopeKey &&
                old.jump?.sequence !== flowJump?.sequence
              )
                return old;
              return {
                key: scopeKey,
                path,
                previews: flowPreviews,
                jump: old.key === scopeKey ? old.jump : null,
              };
            })
          }
          onClosePreview={closePreview}
          renderHeaderActions={(row, scrollToChange, keyboard) => (
            <>
              {fullFile && (
                <span className="sr-only">
                  Before: MR base · After: MR head
                </span>
              )}
              {fileActions(row.path, scrollToChange, keyboard)}
              {continuous.onToggleHeight && (
                <FitFileHeightButton
                  follow={continuous.follow}
                  enabled={interactionEnabled}
                  onToggle={(hadFocus) => {
                    if (hadFocus)
                      restoreHeightFocus.current = !continuous.follow;
                    continuous.onToggleHeight?.();
                  }}
                />
              )}
            </>
          )}
          serialFullRow={
            preferFullFile && comparisonSupported && snapshotReady
              ? (row) => !row.temporary && compatibleFile(row.path)
              : undefined
          }
          renderFile={(row, allowFull = true) => {
            const active = row.path === shownPath;
            if (row.temporary && blameRev) {
              if (snapshot.data === undefined)
                return (
                  <SourceHeadPreparation
                    path={row.path}
                    pending={snapshot.isPending}
                    paused={snapshot.isPaused}
                    error={snapshot.isError}
                  />
                );
              return (
                <Suspense
                  fallback={<DiffPlaceholder message="Loading file…" />}
                >
                  <PrSourceFile
                    repoPath={repoPath ?? ""}
                    path={row.path}
                    headSha={blameRev}
                    lens={lens ?? "origin"}
                    hideHeading
                    statusLabel={
                      changesIncomplete
                        ? "Not in loaded changes"
                        : "No MR changes"
                    }
                    reportRead={ignoreSlotRead}
                    onOpenImport={active ? importLinks.onOpen : undefined}
                    importDisabled={importDisabled}
                  />
                </Suspense>
              );
            }
            if (
              !row.temporary &&
              allowFull &&
              (preferFullFile || navigationPath === row.path) &&
              compatibleFile(row.path) &&
              comparisonSupported &&
              snapshotReady &&
              blameRev &&
              number !== undefined
            ) {
              return (
                <PrFullFileSlot
                  repoPath={repoPath ?? ""}
                  view={{
                    kind: "full",
                    path: row.path,
                    headSha: blameRev,
                    lens: lens ?? "origin",
                    number,
                  }}
                  discussions={discussions}
                  reportRead={ignoreSlotRead}
                  onRetry={onRetry}
                  onUseDiff={() => setFileMode(false, row.path)}
                  onOpenImport={active ? importLinks.onOpen : undefined}
                  importDisabled={importDisabled}
                />
              );
            }
            const patch = fileDiffLookup?.(row.path);
            // Only settled, path-keyed sections can be paired with review actions.
            // An omitted section in a partial answer isn't an empty patch.
            const rowDiff =
              fileDiff &&
              !dataIsPlaceholder &&
              (patch !== undefined || !changesIncomplete)
                ? {
                    filePath: row.path,
                    text: patch ?? "",
                    isBinary: sectionIsBinary(patch ?? ""),
                    isTruncated: false,
                  }
                : undefined;
            return (
              <PrFileDiffSlot
                aiFindings={aiFindings}
                path={row.path}
                entity={diffEntity}
                fileDiff={rowDiff}
                missingPatch={missingPatchRecovery(
                  row.path,
                  active,
                  patch ?? rowDiff?.text,
                )}
                isPending={isPending}
                isError={isError}
                isPaused={isPaused}
                isFetching={isFetching}
                onRetry={onRetry}
                dataIsPlaceholder={dataIsPlaceholder}
                threads={threads}
                discussionExpansion={discussionExpansion}
                drafts={drafts}
                repoPath={repoPath}
                lens={lens}
                number={number}
                previewRev={previewRev}
                anchorCommit={blameRev}
                contextEnabled={comparisonSupported && interactionEnabled}
                composerOpen={composerOpen}
                lineWidget={
                  interactionEnabled || continuous.comparisonHeld
                    ? continuous.lineWidgetFor(row.path)
                    : undefined
                }
                onQuote={onQuote}
                onReply={onReply}
                onResolve={onResolve}
                pendingWrites={pendingWrites}
                provider={provider}
                apply={apply}
                fileDiffLookup={fileDiffLookup}
                mentions={mentions}
                reportRead={ignoreSlotRead}
                onOpenImport={active ? importLinks.onOpen : undefined}
                getImportSource={active ? importLinks.getSource : undefined}
                importDisabled={importDisabled}
              />
            );
          }}
        />
      )}
    </>
  );

  const canQuickOpen =
    snapshotReady && interactionEnabled && !composerOpen && !localEntry;
  useHotkeyAction(
    "review-quick-open",
    () => setQuickOpenKey(scopeKey),
    canQuickOpen && quickOpenKey !== scopeKey,
  );

  return (
    <DiffPresentationOwner identity={presentationIdentity}>
      <DetailRailRow>
        <PrFilesTree
          key={`${repoPath ?? ""}:${lens ?? ""}:${number ?? ""}`}
          files={treeFiles}
          aiFindingCounts={aiFindingCounts}
          defaultWidth={fileRailWidth}
          binaryPaths={binaryPaths}
          openedFiles={{
            paths: openedPaths,
            current: !localEntry && shownSource ? shownPath : null,
            disabled: !interactionEnabled || composerOpen,
            onSelect: (path) =>
              navigateFile({ path, kind: "source", allFiles: true }),
            onClose: closePreview,
          }}
          effectivePath={localEntry ? null : shownPath}
          extraSections={
            localWorktree &&
            (localWorktree.status.entries.length > 0 ? (
              <MrLocalChangesTree
                key={localWorktree.path}
                worktree={localWorktree}
                selected={localEntry?.path ?? null}
                onSelect={selectLocalFile}
                disabled={!interactionEnabled || composerOpen}
              />
            ) : (
              <div className="px-2 pb-1">
                <MrLocalWorktreeIndicator worktree={localWorktree} />
              </div>
            ))
          }
          revealRequest={
            treeReveal?.active &&
            treeReveal.key === scopeKey &&
            treeFiles.some(
              (file) =>
                file.path === treeReveal.path &&
                !(file.sourceOnly && file.undecodable),
            )
              ? treeReveal
              : undefined
          }
          onSelectPath={selectFile}
          repoPath={repoPath}
          historyLens={lens}
          blameRev={blameRev}
          allFiles={scope.allFiles}
          layout={fileListLayout}
          sourceLabel={sourceLabel}
          header={(treeActions) => (
            <div className="review-workbench-files-toolbar flex min-w-0 flex-1 items-center gap-1">
              <DisabledReasonButton
                variant="ghost"
                size="icon-xs"
                className="shrink-0 rounded-sm"
                aria-label={`File scope: ${scope.allFiles ? "All files" : changesLabel}`}
                aria-pressed={scope.allFiles}
                title={`${scope.allFiles ? "All files" : changesLabel} · ${scope.allFiles ? `Show ${changesLabel}` : "Show all files"}`}
                disabled={
                  !interactionEnabled ||
                  composerOpen ||
                  (!snapshotReady && !scope.allFiles)
                }
                reason={
                  !interactionEnabled
                    ? interactionReason
                    : composerOpen
                      ? LAYOUT_COMPOSER_HELD
                      : !snapshotReady
                        ? "Reload this request to read its complete commit version."
                        : undefined
                }
                onClick={toggleFileScope}
              >
                <FileListScopeIcon allFiles={scope.allFiles} />
              </DisabledReasonButton>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label="Quick Open"
                title={
                  quickOpenBinding
                    ? `Quick Open (${formatBinding(quickOpenBinding)})`
                    : "Quick Open"
                }
                disabled={!canQuickOpen}
                onClick={() => setQuickOpenKey(scopeKey)}
              >
                <FolderOpenIcon aria-hidden />
              </Button>
              <FileListLayoutToggle
                tree={fileListLayout === "tree"}
                onToggle={() =>
                  changeFileListLayout(
                    fileListLayout === "tree" ? "flat" : "tree",
                  )
                }
              />
              {treeActions}
            </div>
          )}
          notice={
            scope.allFiles && snapshot.data === undefined ? (
              <div
                role="status"
                className="shrink-0 border-b px-3 py-2 text-xs text-muted-foreground"
              >
                {snapshot.isError ? (
                  <>
                    <p>Couldn't load all files.</p>
                    <Button
                      variant="ghost"
                      size="xs"
                      aria-label="Retry loading all files"
                      onClick={() => void snapshot.refetch()}
                    >
                      {t("Retry")}
                    </Button>
                  </>
                ) : snapshot.isPaused ? (
                  "All files will load when you're back online."
                ) : (
                  <span className="flex items-center gap-1.5">
                    <Spinner className="size-3" />
                    Loading all files…
                  </span>
                )}
              </div>
            ) : undefined
          }
        />
        <main className="review-workbench-diff @container/review-diff relative flex min-h-0 min-w-0 flex-1 flex-col">
          {localEntry && localWorktree ? (
            <MrLocalFileDiff
              key={JSON.stringify([localWorktree.path, localEntry.path])}
              worktree={localWorktree}
              entry={localEntry}
              onClose={closeLocalFile}
            />
          ) : waitingClosedSelection ? (
            <DiffPlaceholder message={t("Restoring selected file…")} />
          ) : (
            <>
              {!continuous && shownPath && (
                <div
                  className="review-workbench-file-controls flex min-w-0 shrink-0 items-center gap-2 border-b px-2.5"
                  data-review-combine-controls={
                    !continuous && !fullFile ? "" : undefined
                  }
                >
                  {fullFile && (
                    <span
                      title="Before: MR base · After: MR head"
                      className="min-w-0 truncate text-xs text-muted-foreground"
                    >
                      Before: MR base · After: MR head
                    </span>
                  )}
                  <div className="ml-auto">{fileActions()}</div>
                </div>
              )}
              <DefinitionSourceOpenContext.Provider
                value={{
                  open: (target) => {
                    if (
                      !repoPath ||
                      number === undefined ||
                      !blameRev ||
                      !snapshotReady ||
                      changesIncomplete ||
                      navigationRequest ||
                      target.repoPath !== repoPath ||
                      target.sha !== blameRev ||
                      changedPaths.has(target.path)
                    )
                      return false;
                    setDefinitionRequest({
                      id: `definition:${++definitionSequence.current}`,
                      repoPath,
                      number,
                      lens: lens ?? "origin",
                      headSha: blameRev,
                      path: target.path,
                      line: target.line,
                      kind: "source",
                      side: "new",
                    });
                    return true;
                  },
                }}
              >
                <ReviewDefinitionNavigation
                  contentRef={contentRef}
                  externalImport={externalImport}
                  quickOpen={quickOpenKey === scopeKey}
                  closeQuickOpen={() => setQuickOpenKey(null)}
                  changedPaths={files.map((file) => file.path)}
                  scope={{
                    repoPath: repoPath ?? "",
                    number: number ?? 0,
                    headSha: blameRev ?? "",
                    lens: lens ?? "origin",
                    path: shownPath,
                    // Unchanged source panes settle through their own immutable marker,
                    // rather than waiting on the selected changed file's patch.
                    enabled:
                      interactionEnabled &&
                      snapshotReady &&
                      (shownSource || fileReadReady) &&
                      !composerOpen,
                    comparisonSupported,
                  }}
                />
              </DefinitionSourceOpenContext.Provider>
              {continuous ? (
                continuousBody
              ) : (
                <div
                  ref={contentRef}
                  className="review-workbench-code min-h-0 flex-1"
                >
                  <PrChatFileNavigation
                    request={effectiveNavigationRequest}
                    scope={{
                      repoPath: repoPath ?? "",
                      number: number ?? 0,
                      lens: lens ?? "origin",
                      headSha: blameRev ?? "",
                    }}
                    contentRef={contentRef}
                    shownPath={shownPath}
                    kind={view?.kind}
                    allFiles={scope.allFiles}
                    enabled={interactionEnabled && !composerOpen}
                    settled={
                      !diffSlots.holding &&
                      !diffSlots.read.loading &&
                      !diffSlots.read.placeholder
                    }
                    canExpandFull={fullFileReason === undefined}
                    onNavigate={navigateFile}
                    onExpandFull={() =>
                      shownPath &&
                      setNavigationFull({ scope: scopeKey, path: shownPath })
                    }
                    onConsumed={consumeNavigation}
                  />
                  <FileSlots
                    slots={diffSlots}
                    target={diffTarget}
                    busy={diffSlots.holding || diffSlots.read.loading}
                  >
                    {(view) =>
                      view.kind === "file" ? (
                        view.file.kind === "full" ? (
                          <PrFullFileSlot
                            repoPath={view.repo}
                            view={view.file}
                            discussions={{
                              threads,
                              expansion: discussionExpansion,
                              onQuote,
                              onReply,
                              onResolve,
                              pendingWrites,
                              provider,
                              apply,
                              fileDiffLookup,
                              mentions,
                            }}
                            reportRead={diffSlots.reportRead}
                            onRetry={onRetry}
                            onUseDiff={() => setFileMode(false, view.file.path)}
                            onOpenImport={importLinks.onOpen}
                            importDisabled={importDisabled}
                          />
                        ) : view.file.kind === "source" ? (
                          snapshot.data === undefined &&
                          view.repo === repoPath &&
                          view.file.headSha === blameRev &&
                          view.file.lens === (lens ?? "origin") ? (
                            <SourceHeadPreparation
                              path={view.file.path}
                              pending={snapshot.isPending}
                              paused={snapshot.isPaused}
                              error={snapshot.isError}
                            />
                          ) : (
                            <Suspense
                              fallback={
                                <DiffPlaceholder message="Loading file…" />
                              }
                            >
                              <PrSourceFile
                                repoPath={view.repo}
                                path={view.file.path}
                                headSha={view.file.headSha}
                                lens={view.file.lens}
                                statusLabel={view.file.statusLabel}
                                reportRead={diffSlots.reportRead}
                                onOpenImport={importLinks.onOpen}
                                importDisabled={importDisabled}
                              />
                            </Suspense>
                          )
                        ) : (
                          <PrFileDiffSlot
                            aiFindings={
                              view.file.headSha === blameRev &&
                              view.repo === repoPath
                                ? aiFindings
                                : undefined
                            }
                            path={view.file.path}
                            entity={view.entity}
                            fileDiff={fileDiff}
                            missingPatch={missingPatchRecovery(
                              view.file.path,
                              view.file.path === shownPath &&
                                view.repo === repoPath &&
                                view.file.headSha === blameRev,
                              fileDiffLookup?.(view.file.path) ??
                                (fileDiff?.filePath === view.file.path
                                  ? fileDiff.text
                                  : undefined),
                            )}
                            isPending={isPending}
                            isError={isError}
                            isPaused={isPaused}
                            isFetching={isFetching}
                            onRetry={onRetry}
                            dataIsPlaceholder={dataIsPlaceholder}
                            threads={threads}
                            discussionExpansion={discussionExpansion}
                            drafts={drafts}
                            repoPath={view.repo}
                            lens={view.file.lens}
                            number={view.file.number}
                            previewRev={previewRev}
                            anchorCommit={view.file.headSha}
                            contextEnabled={
                              comparisonSupported && interactionEnabled
                            }
                            composerOpen={composerOpen}
                            lineWidget={lineWidget}
                            onQuote={onQuote}
                            onReply={onReply}
                            onResolve={onResolve}
                            pendingWrites={pendingWrites}
                            provider={provider}
                            apply={apply}
                            fileDiffLookup={fileDiffLookup}
                            mentions={mentions}
                            reportRead={diffSlots.reportRead}
                            onOpenImport={importLinks.onOpen}
                            getImportSource={importLinks.getSource}
                            importDisabled={importDisabled}
                          />
                        )
                      ) : (
                        <DiffPlaceholder message="Select a file to see its changes" />
                      )
                    }
                  </FileSlots>
                </div>
              )}
            </>
          )}
        </main>
        {!localEntry && importLinks.choices && (
          <PrImportTargetPicker
            key={importLinks.choices.request}
            specifier={importLinks.choices.specifier}
            paths={importLinks.choices.paths}
            onChoose={importLinks.chooseTarget}
            onClose={importLinks.dismissChoices}
          />
        )}
      </DetailRailRow>
    </DiffPresentationOwner>
  );
}

function FullFileLoading({
  path,
  message = "Preparing the MR head…",
}: {
  path: string;
  message?: string;
}) {
  useReportPaneSettled(false);
  return <PrFullFileLoading filePath={path} message={message} />;
}

function FullFileReadGate({ settled }: { settled: boolean }) {
  useReportPaneSettled(settled);
  return null;
}

/** A restored source waits for its exact head tree instead of reading the
 *  underlying changed selection while the file-list cache is cold. */
function SourceHeadPreparation({
  path,
  pending,
  paused,
  error,
}: {
  path: string;
  pending: boolean;
  paused: boolean;
  error: boolean;
}) {
  useReportPaneSettled(!pending || paused);
  if (error)
    return (
      <DiffPlaceholder message="Could not prepare this MR file. Retry loading all files." />
    );
  if (paused)
    return <DiffPlaceholder message={offlinePendingMessage("this file")} />;
  return <PrFullFileLoading filePath={path} message="Preparing the MR head…" />;
}

/** Each slot prepares its own captured head; a held source never follows the
 *  newly selected file's repository, MR, or lens. */
function PrFullFileSlot({
  repoPath,
  view,
  discussions,
  reportRead,
  onRetry,
  onUseDiff,
  onOpenImport,
  importDisabled,
}: {
  repoPath: string;
  view: Extract<PrFileView, { kind: "full" }>;
  discussions: ComponentProps<typeof PrFullFileDiff>["discussions"];
  reportRead: (read: SlotRead) => void;
  onRetry?: () => void;
  onUseDiff?: () => void;
} & PrImportWiring) {
  const t = useT();
  const snapshot = usePrSnapshotFiles(
    repoPath,
    view.number,
    view.headSha,
    view.lens,
    true,
  );
  const sourceReady =
    !snapshot.isPlaceholderData && Array.isArray(snapshot.data);
  // The comparison child owns busy state once its paired read mounts.
  useSlotRead(sourceReady ? ignoreSlotRead : reportRead, {
    isPlaceholderData: snapshot.isPlaceholderData,
    isPending: snapshot.isPending,
    isPaused: snapshot.isPaused,
  });
  const pane = resolveDetailPane({
    pending: snapshot.isPending,
    error: snapshot.isError,
    hasData: snapshot.data !== undefined,
    paused: snapshot.isPaused,
    fetching: snapshot.isFetching,
  });
  const failed = refreshFailed(snapshot);
  const { hostRef, retryRef } = useRetryFocusRescue(pane === "error");

  let body;
  if (pane === "offline") {
    body = <DiffPlaceholder message={offlinePendingMessage("this file")} />;
  } else if (pane === "skeleton") {
    body = <FullFileLoading path={view.path} />;
  } else if (pane === "error") {
    body = (
      <DiffPlaceholder
        message="Could not prepare this MR head"
        action={
          <div className="flex max-w-md flex-col items-center gap-2 px-4 text-center text-xs">
            <p>{presentError(snapshot.error).summary}</p>
            <Button
              ref={retryRef}
              variant="outline"
              size="sm"
              aria-label="Retry loading full file"
              onClick={() => {
                onRetry?.();
                void snapshot.refetch();
              }}
            >
              {t("Retry")}
            </Button>
          </div>
        }
      />
    );
  } else if (!sourceReady) {
    body = (
      <DiffPlaceholder message="Could not verify the MR head. Reload this request or use Diff." />
    );
  } else {
    body = (
      <Suspense
        fallback={
          <FullFileLoading
            path={view.path}
            message="Loading full comparison…"
          />
        }
      >
        <PrFullFileDiff
          repoPath={repoPath}
          number={view.number}
          discussions={discussions}
          headSha={view.headSha}
          path={view.path}
          lens={view.lens}
          reportRead={reportRead}
          onRetry={onRetry}
          onUseDiff={onUseDiff}
          onOpenImport={onOpenImport}
          importDisabled={importDisabled}
        />
      </Suspense>
    );
  }
  return (
    <div
      ref={hostRef}
      tabIndex={-1}
      data-review-full-file-slot
      className="flex h-full min-h-0 flex-col outline-none"
    >
      {!sourceReady && (
        <FullFileReadGate
          settled={
            (!snapshot.isPending || snapshot.isPaused) &&
            !snapshot.isPlaceholderData
          }
        />
      )}
      <DegradedListNotice
        noun="MR head"
        degraded={pane === "content-degraded"}
        message={detailNoticeMessage({
          noun: "MR head",
          isError: failed,
          stale: snapshot.isPlaceholderData,
        })}
        onRetry={
          failed
            ? () => {
                onRetry?.();
                void snapshot.refetch();
              }
            : undefined
        }
        className="border-b px-3 py-1.5"
      />
      <div className="min-h-0 flex-1">{body}</div>
    </div>
  );
}

const NEARBY_CODE_PREPARATION: Partial<
  Record<PrDiffContextResource["state"], string>
> = {
  loading: "Loading nearby code…",
  paused: offlinePendingMessage("nearby code"),
};

const NEARBY_CODE_REFUSAL: Record<
  NonNullable<PrDiffContextResource["reason"]>,
  string
> = {
  "too-large": "Nearby code is too large to display safely.",
  binary: "Nearby code is unavailable for binary or non-UTF-8 files.",
  invalid: "Couldn't verify nearby code against these changes.",
  mismatch: "Couldn't verify nearby code against these changes.",
};

function NearbyCodeNotice({ resource }: { resource: PrDiffContextResource }) {
  const preparation = NEARBY_CODE_PREPARATION[resource.state];
  let failure: string | undefined;
  if (resource.state === "error")
    failure = `Couldn't load nearby code. ${presentError(resource.error).summary}`;
  else if (resource.state === "unavailable")
    failure = NEARBY_CODE_REFUSAL[resource.reason ?? "invalid"];
  return (
    <>
      <DegradedListNotice
        noun="nearby code"
        degraded={failure !== undefined}
        message={failure}
        onRetry={resource.retry}
        className="shrink-0 border-b px-3 py-1.5"
      />
      {preparation !== undefined && (
        <InfoNote className="shrink-0">
          <span role="status" aria-label="Nearby code">
            {preparation}
          </span>
        </InfoNote>
      )}
    </>
  );
}

/** One file's diff in the Files pane's slot: its section of the pull request's
 *  patch, and the threads and drafts anchored to it, so a held file never shows
 *  the next one's. */
function PrFileDiffSlot({
  aiFindings,
  path,
  entity,
  fileDiff,
  missingPatch,
  isPending,
  isError,
  isPaused,
  isFetching,
  onRetry,
  dataIsPlaceholder,
  threads,
  discussionExpansion,
  drafts,
  repoPath,
  lens,
  number,
  previewRev,
  anchorCommit,
  lineWidget,
  onQuote,
  onReply,
  onResolve,
  pendingWrites,
  provider,
  apply,
  fileDiffLookup,
  mentions,
  reportRead,
  onOpenImport,
  getImportSource,
  importDisabled,
  contextEnabled,
  composerOpen,
}: {
  aiFindings?: readonly { finding: ReviewFinding; render: () => ReactNode }[];
  path: string;
  /** The pull request (lens and number) this slot's view belongs to. */
  entity: string;
  /** The parent's diff for ITS selected file; absent with no patch loaded. */
  fileDiff: ComponentProps<typeof DiffContent>["data"];
  missingPatch?: {
    active: boolean;
    available: boolean;
    onRecoveredStats: (path: string, stats: RecoveryLineCounts) => void;
  };
  isPending: boolean;
  isError: boolean;
  isPaused?: boolean;
  isFetching: boolean;
  onRetry?: () => void;
  dataIsPlaceholder?: boolean;
  threads?: ReviewThreadOut[];
  discussionExpansion: InlineDiscussionExpansion;
  drafts?: ReviewDraft[];
  repoPath?: string;
  lens?: RemoteLens;
  number?: number;
  previewRev?: string;
  /** The pull request's head, gating the binary-size lookups. */
  anchorCommit?: string | null;
  contextEnabled: boolean;
  composerOpen: boolean;
  /** The parent's composer, for its selected file: only a shown slot opens it. */
  lineWidget?: LineWidget;
  reportRead: (read: SlotRead) => void;
} & DiffThreadWiring &
  PrImportWiring) {
  useSlotRead(reportRead, {
    isPlaceholderData: dataIsPlaceholder ?? false,
    isPending,
    isPaused,
  });
  // The parent builds the diff of its selected file; a held slot's file is
  // another section of the same in-memory patch, or failing a lookup, the diff
  // it showed for this file of this pull request. A slot with no diff of its
  // own shows its read's pending or failed state, never another file's.
  const own =
    fileDiff !== undefined && fileDiff.filePath === path ? fileDiff : undefined;
  const shown = useSlotRetained(
    entity,
    path,
    dataIsPlaceholder ? undefined : own,
  );
  const section =
    fileDiff !== undefined && own === undefined
      ? fileDiffLookup?.(path)
      : undefined;
  const data =
    own ??
    (section !== undefined
      ? {
          filePath: path,
          text: section,
          isBinary: sectionIsBinary(section),
          isTruncated: false,
        }
      : shown);

  // Anchors for THIS slot's file only: threads (with a known line, not outdated)
  // AND pending-review drafts on this path. Multiple items on the same side+line
  // collapse into ONE stacked anchor (the diff library keeps a single render per
  // side+line — last write wins — so threads + a draft here must share it).
  const oldPath = data ? sectionOldFilePath(data.text) : undefined;
  const discussionGroups = useMemo(
    () => groupInlineDiscussions(threads, path, oldPath),
    [threads, path, oldPath],
  );
  const lineAnchors = useMemo<DiffLineAnchor[]>(() => {
    const openThreads = new Map(
      [...discussionGroups].flatMap(([key, group]) => {
        const open = group.threads.filter(discussionExpansion.open);
        return open.length ? [[key, open] as const] : [];
      }),
    );
    const draftsBySideLine = new Map<string, ReviewDraft[]>();
    // Drafts only render when the store owner keys (repoPath/lens/number) are present.
    if (repoPath !== undefined && lens !== undefined && number !== undefined) {
      for (const d of drafts ?? []) {
        if (d.path !== path || d.line <= 0) continue;
        const key = `${d.side}:${d.line}`;
        const bucket = draftsBySideLine.get(key);
        if (bucket) bucket.push(d);
        else draftsBySideLine.set(key, [d]);
      }
    }
    const findingGroups = new Map<
      string,
      { finding: ReviewFinding; render: () => ReactNode }[]
    >();
    if (contextEnabled && !dataIsPlaceholder && own)
      for (const item of aiFindings ?? []) {
        if (item.finding.path !== path) continue;
        const key = item.finding.side + ":" + item.finding.line;
        findingGroups.set(key, [...(findingGroups.get(key) ?? []), item]);
      }
    const keys = new Set([
      ...openThreads.keys(),
      ...draftsBySideLine.keys(),
      ...findingGroups.keys(),
    ]);
    return [...keys].map((key) => {
      const [side, line] = key.split(":");
      const threadGroup = openThreads.get(key) ?? [];
      const draftGroup = draftsBySideLine.get(key) ?? [];
      return {
        side: side as "old" | "new",
        line: Number(line),
        render: () => (
          <div className="flex flex-col gap-2">
            {findingGroups.get(key)?.map((item) => (
              <div key={item.finding.id}>{item.render()}</div>
            ))}
            {threadGroup.length > 0 && (
              <InlineReviewThreads
                threads={threadGroup}
                expansion={discussionExpansion}
                onQuote={onQuote}
                onReply={onReply}
                onResolve={onResolve}
                pendingWrites={pendingWrites}
                provider={provider}
                apply={apply}
                fileDiffLookup={fileDiffLookup}
                mentions={mentions}
              />
            )}
            {repoPath !== undefined &&
              lens !== undefined &&
              number !== undefined &&
              draftGroup.map((d) => (
                <DraftCommentCard
                  key={d.id}
                  repoPath={repoPath}
                  lens={lens}
                  number={number}
                  draft={d}
                />
              ))}
          </div>
        ),
      };
    });
  }, [
    path,
    aiFindings,
    contextEnabled,
    dataIsPlaceholder,
    own,
    discussionGroups,
    discussionExpansion,
    drafts,
    repoPath,
    lens,
    number,
    onQuote,
    onReply,
    onResolve,
    pendingWrites,
    provider,
    apply,
    fileDiffLookup,
    mentions,
  ]);

  const widget = useSlotWidget(lineWidget);
  const nearbyCode = usePrDiffContext({
    repoPath,
    number,
    headSha: anchorCommit,
    lens: lens ?? "origin",
    path,
    data,
    enabled: contextEnabled && !dataIsPlaceholder && !isPending,
    composerOpen,
  });
  const diffContext = nearbyCode.context;
  const renderData = useMemo(
    () => (data && diffContext ? { ...data, text: diffContext.patch } : data),
    [data, diffContext],
  );
  // Keep the view switch mounted outside the keyed file slots so its focus
  // survives a Diff/Full file swap. The settled text diff can visually share
  // the path toolbar; warnings, waiting and held slots keep separate rows.
  const compactFileHeader =
    data !== undefined &&
    !data.isBinary &&
    !isPending &&
    !isError &&
    !isPaused &&
    !dataIsPlaceholder &&
    (nearbyCode.state === "ready" || nearbyCode.state === "idle");
  if (missingPatch)
    return (
      <MissingGitLabPatch
        path={path}
        headSha={anchorCommit ?? ""}
        repoPath={repoPath ?? ""}
        number={number ?? 0}
        lens={lens ?? "origin"}
        reportRead={reportRead}
        recovery={missingPatch}
        discussions={{
          threads,
          expansion: discussionExpansion,
          onQuote,
          onReply,
          onResolve,
          pendingWrites,
          provider,
          mentions,
        }}
      />
    );
  const committedImagePreview =
    provider === "gitlab" &&
    (lens ?? "origin") === "origin" &&
    !isPending &&
    !dataIsPlaceholder &&
    !composerOpen &&
    renderData?.filePath === path &&
    (renderData.isBinary || isSvgDiffPath(path)) &&
    imageMime(path) &&
    repoPath &&
    number &&
    anchorCommit &&
    FULL_OID_RE.test(anchorCommit) ? (
      <PrDiffImage
        repoPath={repoPath}
        number={number}
        headSha={anchorCommit}
        path={path}
        lens={lens ?? "origin"}
      />
    ) : undefined;
  const codeContent = (
    <div
      className="flex h-full min-h-0 flex-col"
      data-review-compact-file-header={compactFileHeader ? "" : undefined}
    >
      <NearbyCodeNotice resource={nearbyCode} />
      <div className="min-h-0 flex-1">
        <DiffContent
          externalChangeNavigation
          filePath={path}
          data={renderData}
          isPending={isPending}
          isError={isError}
          isPaused={isPaused}
          isFetching={isFetching}
          onRetry={onRetry}
          dataIsPlaceholder={dataIsPlaceholder}
          repoPath={repoPath}
          previewRev={previewRev}
          committedImagePreview={committedImagePreview}
          anchorCommit={anchorCommit}
          presentationScope={
            repoPath && number !== undefined
              ? JSON.stringify(["mr", repoPath, lens ?? "origin", number])
              : undefined
          }
          presentationLens={lens}
          fileContent={diffContext?.content}
          lineAnchors={lineAnchors}
          lineWidget={widget}
        />
      </div>
    </div>
  );
  const pending = isPending || dataIsPlaceholder || data === undefined;
  const nonCode =
    pending ||
    data?.isBinary ||
    !data?.text.trim() ||
    classifyHeaderOnlyDiff(data?.text ?? "") !== null;
  const content = nonCode ? (
    <PrFileContextMarker
      className="h-full"
      path={path}
      headSha={anchorCommit}
      oldPath={data ? sectionOldFilePath(data.text) : undefined}
      pending={pending}
    >
      {codeContent}
    </PrFileContextMarker>
  ) : (
    codeContent
  );
  const discussionContent = (
    <InlineDiscussionGutters
      path={path}
      groups={discussionGroups}
      expansion={discussionExpansion}
      enabled={!nonCode}
    >
      {content}
    </InlineDiscussionGutters>
  );
  return onOpenImport ? (
    <PrCodeImportLinks
      path={path}
      oldPath={
        data && !dataIsPlaceholder ? sectionOldFilePath(data.text) : undefined
      }
      onOpen={onOpenImport}
      getSource={getImportSource}
      disabled={importDisabled || dataIsPlaceholder}
    >
      {discussionContent}
    </PrCodeImportLinks>
  ) : (
    discussionContent
  );
}

function MissingGitLabPatch({
  path,
  headSha,
  repoPath,
  number,
  lens,
  reportRead,
  recovery,
  discussions,
}: Omit<ComponentProps<typeof PrFullFileDiff>, "recovery"> & {
  recovery: NonNullable<Parameters<typeof PrFileDiffSlot>[0]["missingPatch"]>;
}) {
  const t = useT();
  const expanded = recovery.active && recovery.available;
  useReportPaneSettled(!expanded);
  return (
    <div
      tabIndex={-1}
      className="h-full min-h-0 outline-none"
      aria-label={t("GitLab file changes")}
    >
      {expanded ? (
        <Suspense
          fallback={
            <PrFileContextMarker
              className="h-full"
              path={path}
              headSha={headSha}
              pending
            >
              <PrFullFileLoading message={t("Loading both file versions…")} />
            </PrFileContextMarker>
          }
        >
          <PrFullFileDiff
            key={JSON.stringify([repoPath, lens, number, headSha, path])}
            path={path}
            headSha={headSha}
            repoPath={repoPath}
            number={number}
            lens={lens}
            reportRead={reportRead}
            discussions={discussions}
            recovery
            onRecoveredStats={recovery.onRecoveredStats}
          />
        </Suspense>
      ) : (
        <PrFileContextMarker className="h-full" path={path} headSha={headSha}>
          <DiffPlaceholder
            message={t(
              "This file’s diff wasn’t loaded with the merge request.",
            )}
            action={
              !recovery.available ? (
                <p className="px-4 text-center text-xs">
                  {t("Open MR Link to review this file in GitLab.")}
                </p>
              ) : undefined
            }
          />
        </PrFileContextMarker>
      )}
    </div>
  );
}

/**
 * The GitLab-only MR time-tracking summary for the header meta area: a compact
 * "Xh est · Ym spent" (zero parts omitted). For an OPEN MR it's a popover
 * trigger wrapping the same estimate/add-spent controls as the issue rail; for a
 * closed/merged MR it's a static line, and it renders nothing at all when there's
 * no time to show. GitHub is zero-diff — the caller only mounts this behind the
 * `timeTracking` flag.
 */
export function MrTimeTracking({
  repoPath,
  number,
  open,
  disabledReason,
  held = false,
}: {
  repoPath: string;
  number: number;
  /** Whether the MR is open — only then are the editing controls offered. */
  open: boolean;
  /** Set when the viewer lacks the access these edits need: the estimate and
   *  spent controls disable, with this text as their hint. The summary is a
   *  read and stays live. */
  disabledReason?: string;
  /** The view is holding this MR while another loads behind it. The view's
   *  `inert` can't reach the portaled popover, so this shuts it, and the writes
   *  refuse until the hold ends. */
  held?: boolean;
}) {
  const t = useT();
  const stats = useGlMrTimeStats(repoPath, number);
  const setEstimate = useSetMrTimeEstimate(repoPath);
  const addSpent = useAddMrSpentTime(repoPath);
  const [popoverOpen, setPopoverOpen] = useState(false);
  if (held && popoverOpen) setPopoverOpen(false);

  const data = stats.data;
  const humanEstimate = data?.humanTimeEstimate ?? "";
  const humanSpent = data?.humanTotalTimeSpent ?? "";
  const hasAny =
    (data?.timeEstimate ?? 0) > 0 || (data?.totalTimeSpent ?? 0) > 0;

  // Nothing to show and the MR is closed → render nothing (GitHub also lands
  // here via `hasAny` staying false, but the caller already gates on the flag).
  if (!hasAny && !open) return null;

  const summary = (
    <span className="flex items-center gap-1">
      <ClockIcon className="size-3 shrink-0" aria-hidden />
      {hasAny
        ? [
            humanEstimate ? `${humanEstimate} est` : null,
            humanSpent ? `${humanSpent} spent` : null,
          ]
            .filter(Boolean)
            .join(" · ")
        : "Track time"}
    </span>
  );

  // Closed MR: a static, non-interactive summary.
  if (!open) {
    return (
      <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
        {summary}
      </span>
    );
  }

  return (
    <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="xs"
            className="text-muted-foreground"
            aria-label="Time tracking"
          />
        }
      >
        {summary}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64">
        <p className="text-xs font-medium text-muted-foreground">
          Time tracking
        </p>
        {stats.isPending ? (
          <p className="text-[11px] text-muted-foreground">{t("Loading…")}</p>
        ) : (
          <TimeTrackingControls
            stats={data}
            editable
            pending={setEstimate.isPending || addSpent.isPending}
            disabledReason={disabledReason}
            idPrefix="mr"
            onSetEstimate={(duration) => {
              if (!held) setEstimate.mutate({ number, duration });
            }}
            onAddSpent={(duration) => {
              if (!held) addSpent.mutate({ number, duration });
            }}
          />
        )}
      </PopoverContent>
    </Popover>
  );
}
