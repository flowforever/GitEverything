import { CaretLeftIcon, PushPinIcon } from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import {
  type AriaRole,
  createContext,
  type ReactNode,
  useContext,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  type OpenedFilesModel,
  OpenedFilesSection,
} from "@/components/opened-files";
import { usePanelActive } from "@/components/panel-portal";
import {
  RailFlyoutHeading,
  RailFlyoutLayer,
  RailFlyoutTrigger,
  useRailFlyout,
} from "@/components/rail-flyout";
import { ResizeSeparator } from "@/components/resize-separator";
import { Button } from "@/components/ui/button";
import { LoadingBlock, LoadingFileRows } from "@/components/workspace-loading";
import "@/features/diff/diff-toolbar.css";
import { shortcutAria, shortcutTitle } from "@/lib/hotkeys/hint";
import { useEffectiveBindings, useHotkeyAction } from "@/lib/hotkeys/hotkeys";
import { useT } from "@/lib/i18n/runtime";
import type { AppSettings } from "@/lib/settings/api";
import {
  settingsKeys,
  useSaveSettings,
  useSettings,
} from "@/lib/settings/queries";
import { useDiffLayoutStore } from "@/lib/stores/diff-layout";
import { useContainerWidth } from "@/lib/use-container-width";
import { cn } from "@/lib/utils";

// Below this the surrounding pane can't hold the 288px rail plus a diff wide
// enough to read, so the rail is forced to its strip whatever the preference.
const RAIL_MIN_CONTAINER_PX = 512;
// The row's two 8px insets and 8px gap belong to the shell, not the diff.
const DETAIL_ROW_GUTTER_PX = 24;

// Names the landmark when the caller's own label belongs to a list role nested
// inside it — one name per element, or landmark navigation announces it twice.
const LANDMARK_LABEL = "File list";

// Width of the row the rail sits in; `null` until measured, and outside a
// DetailRailRow. Unknown reads as "wide" so the rail never flashes collapsed.
const RailWidthContext = createContext<number | null>(null);

/**
 * The rail + detail row. Measures itself so `DetailRail` can decide whether the
 * pane has room for the file list — the measurement has to live on the row, not
 * the rail, since the rail's own width is the thing being decided.
 */
export function DetailRailRow({ children }: { children: ReactNode }) {
  const [measureRef, width] = useContainerWidth<HTMLDivElement>();
  return (
    <div ref={measureRef} className="ge-detail-row flex min-h-0 min-w-0 flex-1">
      <RailWidthContext value={width}>{children}</RailWidthContext>
    </div>
  );
}

/** Read the same persisted rail size and narrow-width policy as the real
 * file tree, with no file controls or resize actions before the read settles. */
export function DetailRailSkeleton({
  defaultWidth = 288,
}: {
  defaultWidth?: number;
}) {
  const rowWidth = useContext(RailWidthContext);
  const preferredWidth = useDiffLayoutStore((s) => s.fileRailWidth);
  const settings = useSettings();
  const collapsed =
    settings.data?.diffFileListCollapsed ||
    (rowWidth !== null && rowWidth < RAIL_MIN_CONTAINER_PX);
  if (collapsed)
    return <span aria-hidden hidden data-loading-rail-collapsed="" />;
  const maxWidth =
    rowWidth !== null && rowWidth > 0
      ? Math.min(560, Math.max(0, rowWidth - 224 - DETAIL_ROW_GUTTER_PX))
      : 560;
  const width = Math.round(
    Math.min(
      maxWidth,
      Math.max(Math.min(160, maxWidth), preferredWidth ?? defaultWidth),
    ),
  );
  return (
    <aside
      aria-hidden
      data-loading-file-rail=""
      className="gd-workspace-list-rail ge-file-list-rail flex min-w-0 shrink-0 flex-col overflow-hidden"
      style={{ width }}
    >
      <div className="ge-file-list-toolbar flex shrink-0 items-center gap-2 px-2">
        <LoadingBlock className="size-4" />
        <LoadingBlock className="size-4" />
        <LoadingBlock className="size-4" />
        <LoadingBlock className="ml-auto size-4" />
      </div>
      <div className="px-2 py-1">
        <LoadingBlock className="h-7 w-full" />
      </div>
      <LoadingFileRows />
    </aside>
  );
}

/**
 * The collapsible file-list rail shared by the diff detail views. Two state
 * layers: the persisted `diffFileListCollapsed` preference governs while the
 * row has room, and a narrow row forces the strip — an explicit expand there is
 * local, never written back, and drops when the row regains room.
 */
export function DetailRail({
  ariaLabel,
  className,
  header,
  headerClassName,
  defaultWidth = 288,
  role,
  beforeList,
  beforeTree,
  afterList,
  openedFiles,
  extraSections,
  embedded = false,
  flyoutScope = ariaLabel,
  children,
}: {
  ariaLabel: string;
  className?: string;
  /** Rendered start-aligned in the expanded caret strip (e.g. a file count),
   *  which owns the row's height — it must not grow past one short line. */
  header?: ReactNode;
  headerClassName?: string;
  /** Initial width for this view; a user resize always wins. */
  defaultWidth?: number;
  role?: AriaRole;
  beforeList?: ReactNode;
  beforeTree?: ReactNode;
  afterList?: ReactNode;
  openedFiles?: OpenedFilesModel;
  extraSections?: ReactNode;
  /** Parent owns rail width and disclosure; reuse tree, toolbar and opened files. */
  embedded?: boolean;
  flyoutScope?: string;
  children: ReactNode;
}) {
  const t = useT();
  const rowWidth = useContext(RailWidthContext);
  const railId = useId();
  const preferredWidth = useDiffLayoutStore((s) => s.fileRailWidth);
  const setWidth = useDiffLayoutStore((s) => s.setFileRailWidth);
  const maxWidth =
    rowWidth !== null && rowWidth > 0
      ? Math.min(560, Math.max(0, rowWidth - 224 - DETAIL_ROW_GUTTER_PX))
      : 560;
  const minWidth = Math.min(160, maxWidth);
  const width = Math.round(
    Math.min(maxWidth, Math.max(minWidth, preferredWidth ?? defaultWidth)),
  );
  const settings = useSettings();
  const saveSettings = useSaveSettings();
  const queryClient = useQueryClient();
  const panelActive = usePanelActive();
  const [transientExpand, setTransientExpand] = useState(false);
  const railRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  // The expanded-ness a focus-carrying toggle asked for, or null when nothing is
  // pending: each branch renders a different button node, so without the move
  // focus drops to <body>. Armed on a committed flip, and on a rejected write's
  // rollback only while the rail holds focus AND the row is still wide (a narrow
  // rollback can't produce the transition the arm waits for). Every `expanded`
  // or `narrow` commit consumes the arm, so it can't linger to fire on a later
  // width crossing, pulling focus into a rail the user never touched.
  const refocus = useRef<boolean | null>(null);

  const narrow = rowWidth !== null && rowWidth < RAIL_MIN_CONTAINER_PX;
  // Guarded state-during-render reset — React sanctions this over an effect,
  // which would paint one stale strip frame after the row regains room; same
  // idiom as ui/dialog.tsx and confirm-dialog-host.tsx.
  if (!narrow && transientExpand) setTransientExpand(false);
  const expanded = narrow
    ? transientExpand
    : !settings.data?.diffFileListCollapsed;

  const treeId = useId();
  const flyout = useRailFlyout(railRef, !expanded, flyoutScope);

  // Rejected-write rollback as an effect event so `narrow` is read at rejection
  // time, not capture time: a rollback landing while the row is narrow can't
  // transition `expanded` (the strip is width-forced), so arming there would
  // leave a live arm for a later width crossing to fire as a focus steal.
  const rollbackCollapsePref = useEffectEvent(
    (previous: AppSettings, attempted: AppSettings) => {
      // Only roll back if this call's change is still the latest: otherwise a
      // late-failing earlier write would stomp a newer successful one.
      const latest = queryClient.getQueryData<AppSettings>(
        settingsKeys.settings,
      );
      if (latest?.diffFileListCollapsed !== attempted.diffFileListCollapsed)
        return;
      // Re-armed for the rollback's own commit, only while the rail still holds
      // focus — a user who has moved on must not have it stolen back.
      refocus.current =
        !narrow && railRef.current?.contains(document.activeElement)
          ? !previous.diffFileListCollapsed
          : null;
      queryClient.setQueryData(settingsKeys.settings, previous);
    },
  );

  const toggle = () => {
    const held = Boolean(railRef.current?.contains(document.activeElement));
    refocus.current = null;
    if (narrow) {
      refocus.current = held ? !transientExpand : null;
      setTransientExpand((prev) => !prev);
      return;
    }
    const current = settings.data;
    if (!current) return;
    const updated = {
      ...current,
      diffFileListCollapsed: !current.diffFileListCollapsed,
    };
    refocus.current = held ? current.diffFileListCollapsed : null;
    // Patch the cache before persisting: the rail has to flip in this commit so
    // the focus move lands on the button that replaced the one focus was on, and
    // so a second press reads the new value instead of re-issuing the old flip.
    queryClient.setQueryData(settingsKeys.settings, updated);
    void saveSettings
      .mutateAsync(updated)
      .catch(() => rollbackCollapsePref(current, updated));
  };
  // Only the visible tab's rail answers the action: <Activity> keeps hidden
  // panels mounted, and its effect teardown is deferred.
  useHotkeyAction("toggle-diff-file-list", toggle, panelActive && !embedded);
  const shortcut = useEffectiveBindings().get("toggle-diff-file-list");

  // Rides the commit that actually renders the new branch — a frame scheduled
  // from the handler could still beat react-query's notify-batched re-render.
  // `narrow` is a trigger, not a read: a ResizeObserver width update can batch
  // with the flip, leaving `expanded` still, and an arm left unconsumed there
  // would fire on the next widening instead.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `flyout` reads latest refs; `narrow` is the trigger — a width crossing must consume a pending arm even when `expanded` holds still.
  useLayoutEffect(() => {
    if (refocus.current === null) return;
    const matched = refocus.current === expanded;
    refocus.current = null;
    if (matched) {
      if (expanded) toggleRef.current?.focus();
      else flyout.focusTrigger();
    }
  }, [expanded, narrow]);

  if (embedded) {
    return (
      <div
        className={cn(
          "ge-embedded-file-rail flex h-full min-h-0 min-w-0 flex-col",
          className,
        )}
      >
        {header && (
          <div className="ge-file-list-toolbar flex shrink-0 items-center px-2">
            <div className={cn("min-w-0 flex-1", headerClassName)}>
              {header}
            </div>
          </div>
        )}
        {beforeList}
        {extraSections}
        {beforeTree}
        <div
          className="flex min-h-0 flex-1 flex-col"
          role={role}
          aria-label={ariaLabel}
        >
          {children}
        </div>
        {afterList}
        {openedFiles && <OpenedFilesSection model={openedFiles} />}
      </div>
    );
  }
  return (
    <aside
      ref={railRef}
      id={railId}
      aria-label={role ? LANDMARK_LABEL : ariaLabel}
      className={cn(
        "gd-workspace-list-rail ge-file-list-rail relative flex min-w-0 shrink-0 flex-col",
        !expanded && "ge-sidebar-docked",
        className,
      )}
      style={expanded ? { width } : undefined}
    >
      {!expanded && (
        <RailFlyoutTrigger
          controller={flyout}
          label="Expand file list"
          title={shortcutTitle("Expand file list", shortcut)}
          keyshortcuts={shortcutAria(shortcut)}
          controls={treeId}
          onExpand={toggle}
          buttonRef={toggleRef}
        />
      )}
      <RailFlyoutLayer
        id={treeId}
        kind="tree"
        collapsed={!expanded}
        controller={flyout}
        width={Math.max(width, 320)}
      >
        {!expanded && (
          <RailFlyoutHeading
            title={t("File tree")}
            subtitle={t(ariaLabel)}
            actions={
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={t("Pin file list")}
                title={t("Pin file list")}
                onClick={toggle}
              >
                <PushPinIcon aria-hidden />
              </Button>
            }
          />
        )}
        <div className="ge-file-list-toolbar flex shrink-0 items-center justify-end gap-2 border-b px-0.5">
          {header ? (
            <div className={cn("mr-auto min-w-0 pl-2.5", headerClassName)}>
              {header}
            </div>
          ) : null}
          {expanded && (
            <Button
              ref={toggleRef}
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-expanded="true"
              aria-label="Collapse file list"
              title={shortcutTitle("Collapse file list", shortcut)}
              aria-keyshortcuts={shortcutAria(shortcut)}
              onClick={toggle}
            >
              <CaretLeftIcon />
            </Button>
          )}
        </div>
        {beforeList}
        {extraSections}
        {beforeTree}
        <div
          className="flex min-h-0 flex-1 flex-col"
          role={role}
          aria-label={role ? ariaLabel : undefined}
        >
          {children}
        </div>
        {afterList}
        <div className="shrink-0">
          {openedFiles && <OpenedFilesSection model={openedFiles} />}
        </div>
      </RailFlyoutLayer>
      {expanded && maxWidth > minWidth && (
        <ResizeSeparator
          label="Resize file list"
          className="gd-resize-separator--quiet"
          controls={railId}
          value={width}
          min={minWidth}
          max={maxWidth}
          onValueChange={setWidth}
          step={16}
          largeStep={48}
          valueText={`${width} pixels`}
          style={{ right: -4 }}
        />
      )}
    </aside>
  );
}
