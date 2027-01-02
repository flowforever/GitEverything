import {
  ArrowSquareOutIcon,
  BookOpenIcon,
  DotsThreeIcon,
  FolderIcon,
  GearIcon,
  GitBranchIcon,
  LinkIcon,
  MagnifyingGlassIcon,
  TrayIcon,
  TreeStructureIcon,
  XIcon,
} from "@phosphor-icons/react";
import { useQueries } from "@tanstack/react-query";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  type CSSProperties,
  type DragEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { GlassSelection } from "@/components/glass-motion";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useTitlebarDragRegion } from "@/components/use-titlebar-drag-region";
import {
  providerName,
  useActiveAgentEdits,
} from "@/features/agent-progress/activity";
import { TitleBarUpdateReminder } from "@/features/updates/PreviewUpdateNotice";
import { copyText } from "@/lib/clipboard";
import { recordDiagnostic } from "@/lib/diagnostics";
import { repoOriginPath } from "@/lib/git/api/repo";
import { sameCheckout } from "@/lib/git/worktree-default-path";
import {
  formatBinding,
  hasChordModifier,
  hasPointerModifier,
  isMac,
} from "@/lib/hotkeys/binding";
import { useCloseReviewTabAction } from "@/lib/hotkeys/close-review-tab";
import { effectiveBindings } from "@/lib/hotkeys/default-binding";
import { hasLiveHandler } from "@/lib/hotkeys/handler-registry";
import { shortcutAria, shortcutTitle } from "@/lib/hotkeys/hint";
import { dispatchAction, useHotkeyAction } from "@/lib/hotkeys/hotkeys";
import { focusInOpenModal } from "@/lib/hotkeys/open-modal";
import type { ActionId } from "@/lib/hotkeys/registry";
import { translate, useT } from "@/lib/i18n/runtime";
import { hasMrTextDraft } from "@/lib/pulls/mr-document-drafts";
import { queryClient } from "@/lib/query-client";
import { useConfirm, useConfirmOpen } from "@/lib/stores/confirm";
import { type UiState, useUiStore } from "@/lib/stores/ui";
import {
  documentId,
  focusedRepositoryDocument,
  focusedRepositorySource,
  focusedWorkDocument,
  pendingWorkDocumentConnectionId,
  remoteGroupKey,
  repositoryDocumentId,
  type WorkDocuments,
  workDocumentTabs,
} from "@/lib/stores/work-documents";
import { workspaceHistoryTarget } from "@/lib/stores/workspace-tab-history";
import { toastError } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { confirmReviewAttachmentClose } from "./review-tab-close-guard";
import { workTabColor } from "./work-tab-color";
import {
  beginWorkRailDrag,
  COMPACT_WORK_RAIL_WIDTH,
  clampWorkRailWidth,
  DEFAULT_WORK_RAIL_WIDTH,
  MAX_WORK_RAIL_WIDTH,
  MIN_WORK_RAIL_WIDTH,
  moveWorkRailDrag,
  type WorkRailDrag,
  type WorkRailTarget,
} from "./work-tab-layout";
import "./work-document-bar.css";

type PointerPoint = { x: number; y: number };
const QUEUE_LEAVE_MS = 160;
const QUEUE_TRANSIT_IDLE_MS = 480;

/** The menu sits to the right of the anchor. Accept movement through the
 *  cone between the last point over the icon and the menu's near edge. */
function isHeadingIntoQueue(
  origin: PointerPoint,
  point: PointerPoint,
  menu: DOMRect,
): boolean {
  if (point.x <= origin.x || point.x > menu.left) return false;
  const progress = (point.x - origin.x) / (menu.left - origin.x);
  const top = origin.y + (menu.top - origin.y) * progress;
  const bottom = origin.y + (menu.bottom - origin.y) * progress;
  return point.y >= top - 8 && point.y <= bottom + 8;
}

export type WorkQueueFlyoutHost = {
  node: HTMLDivElement;
  dismiss: (restoreFocus?: boolean) => void;
};

export async function closeMrDocument(id: string) {
  const doc = useUiStore
    .getState()
    .workDocuments.documents.find((d) => documentId(d) === id);
  if (!doc) return;
  const connection = useUiStore.getState().workDocumentConnection;
  const closingConnection =
    connection !== null &&
    pendingWorkDocumentConnectionId(useUiStore.getState()) === id;
  if (closingConnection) recordDiagnostic("mr_connection_tab_close_started");
  const reviews = queryClient.getQueryData<unknown[]>([
    "repo",
    doc.repoPath,
    "pr",
    "origin",
    doc.number,
    "review-drafts",
  ]);
  const confirmation = confirmReviewAttachmentClose(
    doc,
    () => {
      recordDiagnostic("mr_tab_attachment_close_blocked");
      toastError(
        new Error(
          translate(
            document.documentElement.lang === "zh-CN" ? "zh-CN" : "en",
            "Open the review and finish posting or remove staged review images before closing this tab.",
          ),
        ),
      );
    },
    hasMrTextDraft(doc) || (reviews?.length ?? 0) > 0
      ? () =>
          useConfirm.getState().ask({
            title: "Close MR tab?",
            body: "This MR has an unfinished draft. Your draft is kept when you reopen it in this session.",
            confirmLabel: "Close tab",
            scope: "app",
          })
      : undefined,
  );
  if (
    !(typeof confirmation === "boolean" ? confirmation : await confirmation)
  ) {
    if (closingConnection)
      recordDiagnostic("mr_connection_tab_close_cancelled");
    return;
  }
  // The connection dialog may have been replaced while the draft prompt was
  // pending. Its original target no longer owns this close request.
  if (
    closingConnection &&
    useUiStore.getState().workDocumentConnection !== connection
  ) {
    recordDiagnostic("mr_connection_tab_close_cancelled");
    return;
  }
  useUiStore.getState().closeWorkDocument(id);
  if (closingConnection) {
    const closed = !useUiStore
      .getState()
      .workDocuments.documents.some((entry) => documentId(entry) === id);
    recordDiagnostic(
      closed ? "mr_connection_tab_closed" : "mr_connection_tab_close_cancelled",
    );
    if (closed) {
      // The dialog's former opener was removed along with its tab. Restore
      // focus to the selected workspace entry only if nothing else owns it.
      requestAnimationFrame(() => {
        if (document.activeElement === document.body)
          document
            .getElementById(
              `work-tab-${encodeURIComponent(selectedWorkTab(useUiStore.getState()))}`,
            )
            ?.focus({ preventScroll: true });
      });
    }
  }
}

export const SETTINGS_WORK_TAB_ID = "settings";
export const HELP_WORK_TAB_ID = "help";
export const ALL_WORKTREES_TAB_ID = "all-worktrees";

/** The connection prompt is the foreground surface of an existing, unconnected
 * MR tab even while My Works remains the underlying workspace view. A prompt
 * opened without a tab must not close some other document. */
export function closeableWorkTab(state: UiState): string | null {
  if (state.workDocumentConnection)
    return pendingWorkDocumentConnectionId(state);
  const source = focusedRepositorySource(state);
  if (source) return repositoryDocumentId(source);
  if (state.view === "settings") return SETTINGS_WORK_TAB_ID;
  if (state.view === "help") return HELP_WORK_TAB_ID;
  if (state.view === "all-worktrees") return ALL_WORKTREES_TAB_ID;
  return focusedWorkDocument(state) ?? focusedRepositoryDocument(state);
}

export async function closeDocumentTab(id: string) {
  if (id === HELP_WORK_TAB_ID) {
    useUiStore.getState().closeHelp();
    return;
  }
  if (id === ALL_WORKTREES_TAB_ID) {
    useUiStore.getState().closeAllWorktrees();
    return;
  }
  if (id === SETTINGS_WORK_TAB_ID) {
    useUiStore.getState().requestCloseSettingsTab();
    return;
  }
  if (
    useUiStore
      .getState()
      .workDocuments.documents.some((document) => documentId(document) === id)
  )
    await closeMrDocument(id);
  else useUiStore.getState().closeWorkDocument(id);
}

/** The second real left-click closes the exact tab; no window-chrome
 * double-click handler, synthetic keyboard activation or nested control. */
type TabClickMemory = {
  current: { id: string; target: HTMLButtonElement } | null;
};
function closeFromRepeatedTabClick(
  event: MouseEvent<HTMLButtonElement>,
  id: string,
  blocked: boolean,
  memory: TabClickMemory,
): boolean {
  const previous = memory.current;
  const primary = event.button === 0 && !hasPointerModifier(event);
  memory.current =
    event.detail === 1 && primary && !blocked
      ? { id, target: event.currentTarget }
      : null;
  if (event.detail < 2) return false;
  if (
    event.detail === 2 &&
    previous?.id === id &&
    previous.target === event.currentTarget &&
    primary &&
    !blocked &&
    !useConfirm.getState().request &&
    !focusInOpenModal() &&
    // The first click may have opened a Settings leave confirmation. Do
    // not close another tab underneath that guarded foreground surface.
    !(
      useUiStore.getState().view === "settings" &&
      id !== SETTINGS_WORK_TAB_ID &&
      useUiStore.getState().settingsLeaveGuard
    )
  ) {
    event.preventDefault();
    event.stopPropagation();
    void closeDocumentTab(id);
  }
  return true;
}

export function useCloseActiveWorkTabShortcut(
  id: string | null,
  enabled = true,
) {
  // Keep the established action ID so existing keyboard overrides still work.
  useCloseReviewTabAction(id ? () => void closeDocumentTab(id) : null, enabled);
}

/** Both action IDs share the same close lifecycle and confirmation gate. */
export function useWorkspaceTabCloseActions(
  id: string | null,
  enabled: boolean,
) {
  const confirming = useConfirmOpen();
  const canClose = enabled && !confirming;
  useCloseActiveWorkTabShortcut(id, canClose);
  useHotkeyAction(
    "work-close-document",
    () => {
      if (id) void closeDocumentTab(id);
    },
    id !== null && canClose,
  );
}

const FIXED_TABS = [
  { id: "home", label: "My works", panel: "work-home-panel" },
  {
    id: "repositories",
    label: "Repositories",
    panel: "work-repositories-panel",
  },
];

const workTabIds = (
  documents: WorkDocuments,
  settingsTabOpen: boolean,
  helpTabOpen: boolean,
  allWorktreesTabOpen: boolean,
) => [
  ...FIXED_TABS.map((tab) => tab.id),
  ...workDocumentTabs(documents).map((tab) => tab.id),
  ...(settingsTabOpen ? [SETTINGS_WORK_TAB_ID] : []),
  ...(helpTabOpen ? [HELP_WORK_TAB_ID] : []),
  ...(allWorktreesTabOpen ? [ALL_WORKTREES_TAB_ID] : []),
];

function selectedWorkTab(state: UiState): string {
  const source = focusedRepositorySource(state);
  if (source) return repositoryDocumentId(source);
  if (state.view === "repo" && state.repoPath === null) return "";
  if (state.view === "help") return HELP_WORK_TAB_ID;
  if (state.view === "all-worktrees") return ALL_WORKTREES_TAB_ID;
  if (state.view === "settings") return SETTINGS_WORK_TAB_ID;
  return state.view === "mywork"
    ? "home"
    : (focusedWorkDocument(state) ??
        focusedRepositoryDocument(state) ??
        "repositories");
}

function activateWorkTab(id: string) {
  const state = useUiStore.getState();
  if (id === "home") state.openMyWork();
  else if (id === "repositories") state.openRepositories();
  else if (id === SETTINGS_WORK_TAB_ID) state.openSettings();
  else if (id === HELP_WORK_TAB_ID) state.openHelp();
  else if (id === ALL_WORKTREES_TAB_ID) state.openAllWorktrees();
  else void state.activateWorkDocument(id);
}

function cycleWorkTab(direction: 1 | -1) {
  const state = useUiStore.getState();
  const ids = workTabIds(
    state.workDocuments,
    state.settingsTabOpen,
    state.helpTabOpen,
    state.allWorktreesTabOpen,
  );
  const index = Math.max(0, ids.indexOf(selectedWorkTab(state)));
  activateWorkTab(ids[(index + direction + ids.length) % ids.length]);
}

export function useWorkTabNavigation(enabled: boolean, _vertical = false) {
  useHotkeyAction("work-next-document", () => cycleWorkTab(1), enabled);
  useHotkeyAction("work-previous-document", () => cycleWorkTab(-1), enabled);
  const mru = useRef<string[]>([]);
  const [switcher, setSwitcher] = useState<{
    ids: string[];
    index: number;
  } | null>(null);
  const origin = useRef<HTMLElement | null>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const listId = useId();
  const readTabs = useCallback(() => {
    const state = useUiStore.getState();
    const current = selectedWorkTab(state);
    const ids = workTabIds(
      state.workDocuments,
      state.settingsTabOpen,
      state.helpTabOpen,
      state.allWorktreesTabOpen,
    );
    mru.current = [
      ...new Set([
        current,
        ...mru.current.filter((id) => ids.includes(id)),
        ...ids,
      ]),
    ].filter((id) => ids.includes(id));
    return mru.current;
  }, []);
  useEffect(() => {
    readTabs();
    return useUiStore.subscribe(() => {
      readTabs();
    });
  }, [readTabs]);
  const move = (direction: 1 | -1) => {
    if (!enabled || focusInOpenModal()) return;
    if (!switcher) {
      const ids = readTabs();
      if (ids.length < 2) return;
      origin.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      setSwitcher({ ids, index: direction === 1 ? 1 : ids.length - 1 });
    } else {
      setSwitcher((old) =>
        old
          ? {
              ...old,
              index: (old.index + direction + old.ids.length) % old.ids.length,
            }
          : old,
      );
    }
  };
  useHotkeyAction("work-mru-next", () => move(1), enabled);
  useHotkeyAction("work-mru-previous", () => move(-1), enabled);
  const dismiss = () => {
    setSwitcher(null);
    origin.current?.focus({ preventScroll: true });
    origin.current = null;
  };
  const accept = (id?: string) => {
    if (!enabled || !switcher) return;
    const picked = id ?? switcher.ids[switcher.index];
    const valid = readTabs().includes(picked);
    setSwitcher(null);
    origin.current = null;
    if (valid) activateWorkTab(picked);
  };
  const onSwitchKey = useEffectEvent((event: KeyboardEvent) => {
    if (!switcher) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    } else if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      accept();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      move(event.key === "ArrowDown" ? 1 : -1);
    }
  });
  const onSwitchRelease = useEffectEvent((event: KeyboardEvent) => {
    if (switcher && (event.key === "Control" || event.key === "Meta")) accept();
  });
  const onSwitchBlur = useEffectEvent(() => {
    setSwitcher(null);
    origin.current = null;
  });
  const switcherOpen = switcher !== null;
  useEffect(() => {
    if (!switcherOpen) return;
    overlay.current?.focus({ preventScroll: true });
    window.addEventListener("keydown", onSwitchKey, true);
    window.addEventListener("keyup", onSwitchRelease);
    window.addEventListener("blur", onSwitchBlur);
    return () => {
      window.removeEventListener("keydown", onSwitchKey, true);
      window.removeEventListener("keyup", onSwitchRelease);
      window.removeEventListener("blur", onSwitchBlur);
    };
  }, [switcherOpen]);
  useEffect(() => {
    if (!enabled) setSwitcher(null);
  }, [enabled]);
  if (!switcher || !enabled) return null;
  const state = useUiStore.getState();
  const tabs = workDocumentTabs(state.workDocuments);
  const label = (id: string) => {
    const fixed = FIXED_TABS.find((t) => t.id === id);
    if (fixed) return fixed.label;
    if (id === SETTINGS_WORK_TAB_ID) return "Settings";
    if (id === HELP_WORK_TAB_ID) return "Help";
    if (id === ALL_WORKTREES_TAB_ID) return "All worktrees";
    const tab = tabs.find((t) => t.id === id);
    return tab?.kind === "mr"
      ? tab.document.title
      : (tab?.document.repoName ?? "Work tab");
  };
  return (
    <div
      className="fixed inset-0 z-[80] flex items-start justify-center pt-[18vh]"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) dismiss();
      }}
    >
      <div
        ref={overlay}
        tabIndex={-1}
        role="listbox"
        aria-label="Recent work tabs"
        aria-activedescendant={listId + "-" + switcher.index}
        className="w-[min(420px,calc(100vw-32px))] max-h-[60vh] overflow-auto rounded-xl border bg-popover p-2 shadow-xl outline-none"
      >
        <p className="px-2 py-1 text-xs text-muted-foreground">
          Recent work tabs
        </p>
        {switcher.ids.map((id, index) => (
          <button
            type="button"
            key={id}
            id={listId + "-" + index}
            role="option"
            aria-selected={index === switcher.index}
            tabIndex={-1}
            onClick={() => accept(id)}
            className={cn(
              "block w-full truncate rounded-md px-3 py-2 text-left text-xs",
              index === switcher.index
                ? "bg-accent text-accent-foreground"
                : "hover:bg-muted",
            )}
          >
            {label(id)}
          </button>
        ))}
      </div>
    </div>
  );
}

export const MR_WINDOW_DRAG_TYPE = "application/x-giteverything-mr-window";
const DETACH_DRAG_THRESHOLD = 9;

function openSidebarEntry(
  action: "global-search" | "show-help" | "open-settings",
) {
  recordDiagnostic(
    action === "global-search"
      ? "workspace_search_started"
      : action === "show-help"
        ? "workspace_help_started"
        : "workspace_settings_started",
  );
  recordDiagnostic(
    dispatchAction(action) ||
      (action === "global-search" &&
        !hasLiveHandler(action) &&
        dispatchAction("command-palette"))
      ? "workspace_navigation_requested"
      : "workspace_navigation_blocked",
  );
}

const defaultTabBindings = effectiveBindings(undefined);
export interface WorkDocumentBarProps {
  bindings?: ReadonlyMap<ActionId, string | null>;
  titleBar?: boolean;
  onDetachMr?: (id: string) => void;
  onDetachRepo?: (id: string) => void;
  onDockMr?: (id: string, beforeId?: string) => void;
  dockDragActive?: boolean;
  vertical?: boolean;
  collapsed?: boolean;
  railWidth?: number;
  onResizeRail?: (width: number, collapsed?: boolean) => void;
  onPreviewRailResize?: (preview: WorkRailTarget | null) => void;
  railResizeEpoch?: number;
  onQueueFlyoutHost?: (host: WorkQueueFlyoutHost | null) => void;
  onSwitchLayout?: () => void;
  navigationBlocked?: boolean;
  activityControl?: ReactNode;
  reviewChatHeaderKey?: string | null;
  onReviewChatHeaderHost?: (host: HTMLDivElement | null) => void;
}

function CompactMergeRequestNumber({ number }: { number: number }) {
  const digits = String(number);
  return (
    <span
      aria-hidden
      className="work-compact-mr-id"
      data-wide={digits.length === 6 || undefined}
    >
      {digits.length > 6
        ? `…${digits.slice(-4)}`
        : digits.length === 5 || digits.length === 6
          ? digits
          : `!${digits}`}
    </span>
  );
}

function WorkTabPreview({
  control,
  label,
  detail,
  activity,
  vertical,
  disabled = false,
}: {
  control: ReactElement;
  label: string;
  detail?: string | null;
  activity?: string;
  vertical: boolean;
  disabled?: boolean;
}) {
  if (disabled) return control;
  return (
    <Tooltip>
      <TooltipTrigger delay={150} render={control} />
      <TooltipContent
        role="tooltip"
        side={vertical ? "right" : "bottom"}
        sideOffset={7}
        align="start"
        className="max-w-[min(360px,calc(100vw-24px))] flex-col items-start gap-1 rounded-lg py-2.5 font-sans shadow-lg"
      >
        <span className="min-w-0 max-w-full break-words font-semibold">
          {label}
        </span>
        {detail && (
          <span className="min-w-0 max-w-full wrap-anywhere font-mono text-[10px] opacity-80">
            {detail}
          </span>
        )}
        {activity && (
          <span className="min-w-0 max-w-full break-words text-[10px]">
            {activity}
          </span>
        )}
      </TooltipContent>
    </Tooltip>
  );
}

function dockTarget(event: DragEvent): string | undefined {
  const element =
    event.target instanceof Element
      ? event.target.closest<HTMLElement>("[data-work-document]")
      : null;
  return element?.dataset.workDocument;
}

function isDockDrag(event: DragEvent) {
  return Array.from(event.dataTransfer.types ?? []).includes(
    MR_WINDOW_DRAG_TYPE,
  );
}

/** Scroll only the MR rail, not the document/outer window scroll containers. */
function revealTab(rail: HTMLDivElement, tab: HTMLElement, vertical: boolean) {
  const bounds = rail.getBoundingClientRect();
  const item = tab.getBoundingClientRect();
  if (vertical) {
    if (item.top < bounds.top) rail.scrollTop -= bounds.top - item.top;
    else if (item.bottom > bounds.bottom)
      rail.scrollTop += item.bottom - bounds.bottom;
    return;
  }
  if (item.left < bounds.left) rail.scrollLeft -= bounds.left - item.left;
  else if (item.right > bounds.right)
    rail.scrollLeft += item.right - bounds.right;
}

export function WorkDocumentBar({
  titleBar = false,
  bindings = defaultTabBindings,
  onDetachMr,
  onDetachRepo,
  onDockMr,
  dockDragActive = false,
  vertical = false,
  collapsed = false,
  railWidth = DEFAULT_WORK_RAIL_WIDTH,
  onResizeRail,
  onPreviewRailResize,
  railResizeEpoch = 0,
  onQueueFlyoutHost,
  onSwitchLayout,
  navigationBlocked = false,
  activityControl,
  reviewChatHeaderKey,
  onReviewChatHeaderHost,
}: WorkDocumentBarProps = {}) {
  const t = useT();
  const documents = useUiStore((state) => state.workDocuments);
  const selected = useUiStore(selectedWorkTab);
  const waitingForCloseSuccessor = useUiStore(
    (state) => state.view === "repo" && state.repoPath === null,
  );
  const settingsTabOpen = useUiStore((state) => state.settingsTabOpen);
  const helpTabOpen = useUiStore((state) => state.helpTabOpen);
  const allWorktreesTabOpen = useUiStore((state) => state.allWorktreesTabOpen);
  const ids = workTabIds(
    documents,
    settingsTabOpen,
    helpTabOpen,
    allWorktreesTabOpen,
  );
  const tabs = workDocumentTabs(documents);
  const checkoutPaths = tabs.flatMap((tab) =>
    tab.kind === "repository" ? [tab.document.repoPath] : [],
  );
  const activeEdits = useActiveAgentEdits(checkoutPaths.length > 0);
  // Only open repository tabs need a local git-config read. MR tabs already
  // carry their authoritative project path, including GitLab subgroups.
  const origins = useQueries(
    {
      queries: checkoutPaths.map((path) => ({
        queryKey: ["repo", path, "work-tab-origin"] as const,
        queryFn: () => repoOriginPath(path),
        staleTime: 60_000,
        networkMode: "always" as const,
        retry: false,
      })),
    },
    queryClient,
  );
  const originByCheckout = new Map(
    checkoutPaths.map((path, index) => [path, origins[index]?.data?.path]),
  );
  // Save verified identities in the shared document model, so all layouts,
  // keyboard cycling and close/dock operations agree on the order.
  useEffect(() => {
    const state = useUiStore.getState().workDocuments;
    const verified = new Map<string, string | null>();
    checkoutPaths.forEach((path, index) => {
      const origin = origins[index];
      if (origin?.isSuccess && origin.data) {
        verified.set(
          path,
          remoteGroupKey(
            origin.data.authority || origin.data.host,
            origin.data.path,
          ),
        );
      }
    });
    let changed = false;
    const repositories = state.repositories?.map((doc) => {
      const key = verified.get(doc.repoPath);
      if (key === undefined || key === doc.originKey) return doc;
      changed = true;
      return { ...doc, originKey: key };
    });
    if (changed) {
      const next = { ...state, repositories };
      useUiStore.setState({
        workDocuments: {
          ...next,
          order: workDocumentTabs(next).map((tab) => tab.id),
        },
      });
    }
  }, [checkoutPaths, origins]);
  const stripRef = useRef<HTMLDivElement>(null);
  useTitlebarDragRegion(stripRef, !vertical && titleBar);
  const lastTabClick = useRef<TabClickMemory["current"]>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    id: string;
    pointerId: number;
    x: number;
    y: number;
    cancelled: boolean;
  } | null>(null);
  const suppressClick = useRef<string | null>(null);
  const fixedDrag = useRef<{
    id: string;
    pointerId: number;
    x: number;
    y: number;
  } | null>(null);
  const draggedFixed = useRef<string | null>(null);
  const [receiving, setReceiving] = useState(false);
  const [resizeActive, setResizeActive] = useState(false);
  const priorResizeEpoch = useRef(railResizeEpoch);
  const resize = useRef<{
    id: number;
    x: number;
    scale: number;
    initial: WorkRailTarget;
    drag: WorkRailDrag;
  } | null>(null);
  const [queueTrigger, setQueueTrigger] = useState<
    "pointer" | "keyboard" | null
  >(null);
  const queuesOpen = queueTrigger !== null;
  const homeButton = useRef<HTMLButtonElement>(null);
  const flyoutRow = useRef<HTMLDivElement>(null);
  const flyoutMenu = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  const queueTransit = useRef(false);
  const lastQueueAnchorPoint = useRef<PointerPoint | null>(null);
  const suppressFlyoutFocus = useRef(false);
  const cancelClose = useCallback(() => {
    window.clearTimeout(closeTimer.current);
    closeTimer.current = undefined;
    queueTransit.current = false;
  }, []);
  const dismissFlyout = useCallback(
    (restoreFocus = false) => {
      cancelClose();
      setQueueTrigger(null);
      if (restoreFocus) {
        suppressFlyoutFocus.current = true;
        homeButton.current?.focus({ preventScroll: true });
        suppressFlyoutFocus.current = false;
      }
    },
    [cancelClose],
  );
  const mountFlyout = useCallback(
    (node: HTMLDivElement | null) => {
      flyoutMenu.current = node;
      onQueueFlyoutHost?.(node ? { node, dismiss: dismissFlyout } : null);
    },
    [onQueueFlyoutHost, dismissFlyout],
  );
  useEffect(() => cancelClose, [cancelClose]);
  // Both vertical layouts share a single hover/keyboard flyout. Switching
  // layouts closes it before the anchor geometry changes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: layout changes retire the existing anchor
  useEffect(() => dismissFlyout(), [vertical, collapsed, dismissFlyout]);
  const flyoutAvailable = vertical && Boolean(onQueueFlyoutHost);
  const previousQueuesOpen = useRef(false);
  useEffect(() => {
    if (previousQueuesOpen.current === queuesOpen) return;
    previousQueuesOpen.current = queuesOpen;
    recordDiagnostic(
      queuesOpen ? "work_queue_popover_opened" : "work_queue_popover_closed",
    );
  }, [queuesOpen]);
  const previousSelected = useRef(selected);
  const returnFocusFromSettingsClose = useRef(false);
  const returnFocusFromHelpClose = useRef(false);
  const returnFocusFromWorktreesClose = useRef(false);
  const returnFocusFromDocumentClose = useRef(false);
  useLayoutEffect(() => {
    const selectionChanged = previousSelected.current !== selected;
    const leftUtility =
      selectionChanged &&
      [SETTINGS_WORK_TAB_ID, HELP_WORK_TAB_ID, ALL_WORKTREES_TAB_ID].includes(
        previousSelected.current,
      );
    const removedPreviousDocument =
      selectionChanged &&
      previousSelected.current !== "" &&
      ![
        "home",
        "repositories",
        SETTINGS_WORK_TAB_ID,
        HELP_WORK_TAB_ID,
        ALL_WORKTREES_TAB_ID,
      ].includes(previousSelected.current) &&
      !workDocumentTabs(documents).some(
        (tab) => tab.id === previousSelected.current,
      );
    if (removedPreviousDocument && document.activeElement === document.body)
      returnFocusFromDocumentClose.current = true;
    const removedFocusedClose =
      (!settingsTabOpen && returnFocusFromSettingsClose.current) ||
      (!helpTabOpen && returnFocusFromHelpClose.current) ||
      (!allWorktreesTabOpen && returnFocusFromWorktreesClose.current);
    previousSelected.current = selected;
    if (selectionChanged) dismissFlyout();
    if (!settingsTabOpen) returnFocusFromSettingsClose.current = false;
    if (!helpTabOpen) returnFocusFromHelpClose.current = false;
    if (!allWorktreesTabOpen) returnFocusFromWorktreesClose.current = false;
    if (
      (leftUtility ||
        removedFocusedClose ||
        (!waitingForCloseSuccessor && returnFocusFromDocumentClose.current)) &&
      document.activeElement === document.body
    )
      document
        .getElementById(`work-tab-${encodeURIComponent(selected)}`)
        ?.focus({ preventScroll: true });
    if (!waitingForCloseSuccessor) returnFocusFromDocumentClose.current = false;
  }, [
    selected,
    waitingForCloseSuccessor,
    documents,
    settingsTabOpen,
    helpTabOpen,
    allWorktreesTabOpen,
    dismissFlyout,
  ]);
  useEffect(() => {
    if (!flyoutAvailable || !queuesOpen) return;
    const onOutsidePointer = (event: globalThis.PointerEvent) => {
      if (
        event.target instanceof Node &&
        !flyoutRow.current?.contains(event.target)
      ) {
        dismissFlyout();
      }
    };
    document.addEventListener("pointerdown", onOutsidePointer, true);
    return () =>
      document.removeEventListener("pointerdown", onOutsidePointer, true);
  }, [flyoutAvailable, queuesOpen, dismissFlyout]);

  useEffect(() => {
    if (!flyoutAvailable || queueTrigger !== "pointer") return;

    // Queue items render through a React portal. Use DOM containment, not
    // synthetic enter/leave ancestry, so entering a queue item never counts
    // as leaving the flyout. This observes movement without blocking clicks.
    const onQueuePointer = (event: globalThis.PointerEvent) => {
      if (event.pointerType !== "mouse" && event.pointerType !== "pen") return;
      const row = flyoutRow.current;
      const menu = flyoutMenu.current;
      if (!row || !menu) return;
      const point = { x: event.clientX, y: event.clientY };
      const target =
        event.type === "pointerout" ? event.relatedTarget : event.target;
      if (target instanceof Node && row.contains(target)) {
        if (event.type === "pointermove") {
          if (menu.contains(target)) lastQueueAnchorPoint.current = null;
          else if (!menu.parentElement?.contains(target))
            lastQueueAnchorPoint.current = point;
        }
        cancelClose();
        return;
      }
      // Make short pauses along a diagonal safe, but do not leave a menu
      // permanently open if the pointer stops outside it.
      const origin = lastQueueAnchorPoint.current;
      const inTransit =
        target instanceof Node &&
        origin !== null &&
        isHeadingIntoQueue(origin, point, menu.getBoundingClientRect());
      if (
        closeTimer.current !== undefined &&
        !inTransit &&
        !queueTransit.current
      )
        return;
      cancelClose();
      queueTransit.current = inTransit;
      closeTimer.current = window.setTimeout(
        () => {
          closeTimer.current = undefined;
          queueTransit.current = false;
          setQueueTrigger((trigger) =>
            trigger === "pointer" ? null : trigger,
          );
        },
        inTransit ? QUEUE_TRANSIT_IDLE_MS : QUEUE_LEAVE_MS,
      );
    };

    document.addEventListener("pointermove", onQueuePointer, true);
    document.addEventListener("pointerout", onQueuePointer, true);
    return () => {
      document.removeEventListener("pointermove", onQueuePointer, true);
      document.removeEventListener("pointerout", onQueuePointer, true);
      cancelClose();
    };
  }, [flyoutAvailable, queueTrigger, cancelClose]);

  function resizeFromPointer(event: PointerEvent<HTMLElement>) {
    const state = resize.current;
    if (state?.id !== event.pointerId) return;
    const next = moveWorkRailDrag(
      state.drag,
      (event.clientX - state.x) / state.scale,
    );
    if (next === state.drag) return;
    state.drag = next;
    onPreviewRailResize?.(next.next);
  }

  function cancelResize() {
    if (!resize.current) return;
    resize.current = null;
    setResizeActive(false);
    onPreviewRailResize?.(null);
  }

  function finishResize(event: PointerEvent<HTMLElement>, commit: boolean) {
    const state = resize.current;
    if (state?.id !== event.pointerId) return;
    const target = state.drag.next;
    cancelResize();
    if (
      commit &&
      state.drag.moved &&
      (target.railWidth !== state.initial.railWidth ||
        target.railCollapsed !== state.initial.railCollapsed)
    ) {
      onResizeRail?.(target.railWidth, target.railCollapsed);
    }
  }

  // A deliberate layout switch during a drag invalidates its pointer owner.
  useLayoutEffect(() => {
    const changed = priorResizeEpoch.current !== railResizeEpoch;
    priorResizeEpoch.current = railResizeEpoch;
    if ((!vertical || changed) && resize.current) {
      resize.current = null;
      setResizeActive(false);
      onPreviewRailResize?.(null);
    }
  }, [vertical, railResizeEpoch, onPreviewRailResize]);

  useLayoutEffect(() => {
    const rail = railRef.current;
    const control = document.getElementById(
      `work-tab-${encodeURIComponent(selected)}`,
    );
    const tab = control?.closest<HTMLElement>(
      "[data-work-document], [data-settings-work-tab], [data-help-work-tab], [data-all-worktrees-work-tab]",
    );
    if (
      !rail ||
      !tab ||
      !rail.contains(tab) ||
      (selected === SETTINGS_WORK_TAB_ID
        ? !settingsTabOpen
        : selected === HELP_WORK_TAB_ID
          ? !helpTabOpen
          : selected === ALL_WORKTREES_TAB_ID
            ? !allWorktreesTabOpen
            : !documents.activeId)
    )
      return;
    const sync = () => revealTab(rail, tab, vertical);
    sync();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(sync);
    observer.observe(rail);
    observer.observe(tab);
    return () => observer.disconnect();
  }, [
    selected,
    documents,
    vertical,
    settingsTabOpen,
    helpTabOpen,
    allWorktreesTabOpen,
  ]);

  useLayoutEffect(() => {
    const cancel = (event: KeyboardEvent) => {
      if (event.key === "Escape" && drag.current) drag.current.cancelled = true;
    };
    window.addEventListener("keydown", cancel, true);
    return () => window.removeEventListener("keydown", cancel, true);
  }, []);

  function beginFixedDrag(event: PointerEvent<HTMLButtonElement>, id: string) {
    draggedFixed.current = null;
    if (
      !titleBar ||
      event.pointerType !== "mouse" ||
      event.button !== 0 ||
      (isMac && event.getModifierState("Control"))
    )
      return;
    fixedDrag.current = {
      id,
      pointerId: event.pointerId,
      x: event.screenX,
      y: event.screenY,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function moveFixedDrag(event: PointerEvent<HTMLButtonElement>, id: string) {
    const start = fixedDrag.current;
    if (!start || start.id !== id || start.pointerId !== event.pointerId)
      return;
    if (!(event.buttons & 1)) {
      fixedDrag.current = null;
      return;
    }
    if (Math.hypot(event.screenX - start.x, event.screenY - start.y) < 5)
      return;
    fixedDrag.current = null;
    draggedFixed.current = id;
    // A real drag stays a drag, even when the subsequent platform mouse-up
    // also generates a click on the pinned tab.
    void getCurrentWindow()
      .startDragging()
      .catch(() => undefined);
  }

  function endFixedDrag(event: PointerEvent<HTMLButtonElement>) {
    if (fixedDrag.current?.pointerId === event.pointerId)
      fixedDrag.current = null;
  }

  function startMrDrag(event: PointerEvent<HTMLButtonElement>, id: string) {
    // Do not capture a touch scroll, right-click, or macOS Ctrl-click.
    if (
      event.pointerType !== "mouse" ||
      event.button !== 0 ||
      (isMac && event.getModifierState("Control"))
    )
      return;
    suppressClick.current = null;
    drag.current = {
      id,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      cancelled: false,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function endMrDrag(event: PointerEvent<HTMLButtonElement>, id: string) {
    const started = drag.current;
    if (!started || started.id !== id || started.pointerId !== event.pointerId)
      return;
    drag.current = null;
    const moved = Math.hypot(
      event.clientX - started.x,
      event.clientY - started.y,
    );
    if (moved < DETACH_DRAG_THRESHOLD && !started.cancelled) return;
    // A pointer capture makes the release target the tab even when it is not
    // under the pointer. Do not let the resulting click activate that tab.
    suppressClick.current = id;
    const rect = stripRef.current?.getBoundingClientRect();
    if (
      !started.cancelled &&
      rect &&
      (event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom)
    )
      onDetachMr?.(id);
  }

  const fixedTabs = FIXED_TABS.map(({ id, label, panel }) => (
    <div
      key={id}
      ref={id === "home" && flyoutAvailable ? flyoutRow : undefined}
      className={cn(
        vertical ? "work-vertical-fixed-row" : "contents",
        id === "home" && flyoutAvailable && "work-queue-flyout-anchor",
      )}
      onBlur={
        id === "home" && flyoutAvailable
          ? (event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) {
                setQueueTrigger((trigger) =>
                  trigger === "keyboard" ? null : trigger,
                );
              }
            }
          : undefined
      }
      onPointerEnter={
        id === "home" && flyoutAvailable
          ? (event) => {
              if (event.pointerType !== "mouse" && event.pointerType !== "pen")
                return;
              cancelClose();
              lastQueueAnchorPoint.current = {
                x: event.clientX,
                y: event.clientY,
              };
              setQueueTrigger("pointer");
            }
          : undefined
      }
    >
      <WorkTabPreview
        vertical={vertical}
        label={t(label)}
        detail={(() => {
          const binding = bindings.get(
            id === "home"
              ? "open-my-work"
              : bindings.has("open-repositories")
                ? "open-repositories"
                : "show-repositories",
          );
          return binding ? formatBinding(binding) : null;
        })()}
        disabled={id === "home" && flyoutAvailable}
        control={
          <button
            type="button"
            role="tab"
            id={`work-tab-${id}`}
            data-work-tab={id}
            ref={id === "home" ? homeButton : undefined}
            aria-haspopup={
              id === "home" && flyoutAvailable ? "menu" : undefined
            }
            aria-expanded={
              id === "home" && flyoutAvailable ? queuesOpen : undefined
            }
            onFocus={
              id === "home" && flyoutAvailable
                ? (event) => {
                    if (
                      !suppressFlyoutFocus.current &&
                      event.currentTarget.matches(":focus-visible")
                    ) {
                      setQueueTrigger((trigger) => trigger ?? "keyboard");
                    }
                  }
                : undefined
            }
            onKeyDown={
              id === "home" && flyoutAvailable
                ? (event) => {
                    if (
                      hasChordModifier(event) ||
                      event.nativeEvent.isComposing
                    )
                      return;
                    if (event.key === "Escape" && queuesOpen) {
                      event.preventDefault();
                      event.stopPropagation();
                      dismissFlyout();
                    } else if (
                      event.key === "ArrowRight" ||
                      (queuesOpen && event.key === "ArrowDown")
                    ) {
                      event.preventDefault();
                      event.stopPropagation();
                      setQueueTrigger("keyboard");
                      requestAnimationFrame(() => {
                        flyoutRow.current
                          ?.querySelector<HTMLElement>('[role="menuitemradio"]')
                          ?.focus();
                      });
                    }
                  }
                : undefined
            }
            aria-selected={selected === id}
            aria-keyshortcuts={shortcutAria(
              bindings.get(
                id === "home"
                  ? "open-my-work"
                  : bindings.has("open-repositories")
                    ? "open-repositories"
                    : "show-repositories",
              ),
            )}
            aria-controls={id === "home" || selected === id ? panel : undefined}
            tabIndex={
              selected === id ||
              (vertical &&
                id === "home" &&
                !FIXED_TABS.some((tab) => tab.id === selected))
                ? 0
                : -1
            }
            onPointerDown={(event) => beginFixedDrag(event, id)}
            onPointerMove={(event) => moveFixedDrag(event, id)}
            onPointerUp={endFixedDrag}
            onPointerCancel={endFixedDrag}
            onLostPointerCapture={endFixedDrag}
            onClick={(event) => {
              const dragged = event.detail > 0 && draggedFixed.current === id;
              draggedFixed.current = null;
              if (!dragged) {
                if (id === "home" && flyoutAvailable) dismissFlyout();
                activateWorkTab(id);
              }
            }}
            className={cn(
              "work-document-pill flex h-8 shrink-0 items-center gap-2 rounded-sm border border-transparent px-2.5 text-xs focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
              selected === id
                ? "is-current font-semibold"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
            )}
          >
            {id === "home" ? (
              <TrayIcon className="size-3.5" aria-hidden />
            ) : (
              <FolderIcon className="size-3.5" aria-hidden />
            )}
            <span
              className={
                vertical && collapsed
                  ? "sr-only"
                  : vertical
                    ? "min-w-0 truncate"
                    : "work-tab-fixed-label"
              }
            >
              {t(label)}
            </span>
          </button>
        }
      />
      {id === "home" && flyoutAvailable && queuesOpen && (
        <div className="work-queue-flyout-position">
          <div className="work-queue-flyout" ref={mountFlyout} />
        </div>
      )}
    </div>
  ));

  return (
    <div
      ref={stripRef}
      data-glass-group="workspace"
      role={vertical ? undefined : "tablist"}
      aria-label={vertical ? undefined : t("Work documents")}
      data-vertical={vertical || undefined}
      id={vertical ? "work-vertical-sidebar" : undefined}
      style={
        vertical
          ? ({
              "--work-rail-width": `${railWidth}px`,
              "--work-compact-rail-width": `${COMPACT_WORK_RAIL_WIDTH}px`,
            } as CSSProperties)
          : undefined
      }
      data-collapsed={(vertical && collapsed) || undefined}
      data-queue-popover-open={(flyoutAvailable && queuesOpen) || undefined}
      data-titlebar={titleBar || undefined}
      data-tauri-drag-region={titleBar ? "" : undefined}
      data-dock-target={receiving || dockDragActive || undefined}
      className={cn(
        "work-document-strip work-titlebar-tabs",
        vertical
          ? "work-vertical-tabs"
          : "flex min-w-0 shrink-0 items-center gap-1 border-b px-3",
      )}
      onClickCapture={(event) => {
        // A close control may remove its tab before the next physical click.
        // Never count that click (or a popup/fixed-tab click) toward closing a
        // different tab that happens to move under the pointer.
        const target =
          event.target instanceof Element
            ? event.target.closest<HTMLButtonElement>("button[data-work-tab]")
            : null;
        if (
          !target ||
          !event.currentTarget.contains(target) ||
          target.dataset.workTab === "home" ||
          target.dataset.workTab === "repositories"
        )
          lastTabClick.current = null;
      }}
      onDragOver={(event) => {
        if (!onDockMr || !isDockDrag(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        if (!receiving) setReceiving(true);
      }}
      onDragLeave={(event) => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !event.currentTarget.contains(event.relatedTarget)
        )
          setReceiving(false);
      }}
      onDrop={(event) => {
        setReceiving(false);
        if (!onDockMr || !isDockDrag(event)) return;
        event.preventDefault();
        const id = event.dataTransfer.getData(MR_WINDOW_DRAG_TYPE);
        if (id) onDockMr(id, dockTarget(event));
      }}
      onKeyDown={(event) => {
        if (
          hasChordModifier(event) ||
          event.nativeEvent.isComposing ||
          event.keyCode === 229
        )
          return;
        if (
          !(
            vertical
              ? ["ArrowUp", "ArrowDown", "Home", "End"]
              : ["ArrowLeft", "ArrowRight", "Home", "End"]
          ).includes(event.key) ||
          !(event.target instanceof HTMLElement) ||
          !event.target.closest("[data-work-tab]")
        )
          return;
        event.preventDefault();
        const focused =
          event.target instanceof HTMLElement
            ? event.target
                .closest("[data-work-tab]")
                ?.getAttribute("data-work-tab")
            : null;
        const group = vertical
          ? focused === "home" || focused === "repositories"
            ? ids.slice(0, FIXED_TABS.length)
            : ids.slice(FIXED_TABS.length)
          : ids;
        const index = Math.max(0, group.indexOf(focused ?? selected));
        const forward = event.key === "ArrowRight" || event.key === "ArrowDown";
        const next =
          event.key === "Home"
            ? 0
            : event.key === "End"
              ? group.length - 1
              : (index + (forward ? 1 : -1) + group.length) % group.length;
        const id = group[next];
        if (!id) return;
        activateWorkTab(id);
        document
          .getElementById(`work-tab-${encodeURIComponent(id)}`)
          ?.focus({ preventScroll: true });
      }}
    >
      <GlassSelection
        selector='[data-work-tab][aria-selected="true"]'
        selection={selected}
        wrapper=".work-document-pill"
      />
      {titleBar && (
        <div
          className="work-titlebar-lights"
          aria-hidden
          data-tauri-drag-region=""
        />
      )}
      {!vertical && onSwitchLayout && (
        <WorkLayoutControls
          onClick={onSwitchLayout}
          blocked={navigationBlocked}
          bindings={bindings}
        />
      )}
      {vertical ? (
        <div
          className="work-vertical-fixed"
          role="tablist"
          aria-orientation="vertical"
          aria-label={t("Workspace")}
        >
          {!collapsed && (
            <p className="work-sidebar-heading">{t("Workspace")}</p>
          )}
          {fixedTabs[0]}
          {fixedTabs[1]}
        </div>
      ) : (
        fixedTabs
      )}
      <div
        aria-hidden
        className="work-titlebar-divider"
        data-tauri-drag-region={titleBar ? "" : undefined}
      />
      <div
        className={vertical ? "work-vertical-scroll" : "contents"}
        ref={vertical ? railRef : undefined}
      >
        {vertical && !collapsed && (
          <p className="work-sidebar-heading work-open-tabs-heading">
            {t("Open tabs")}
          </p>
        )}
        <div
          ref={vertical ? undefined : railRef}
          role={vertical ? "tablist" : undefined}
          aria-orientation={vertical ? "vertical" : undefined}
          aria-label={vertical ? t("Open tabs") : undefined}
          className="work-titlebar-rail"
          data-tauri-drag-region={titleBar ? "" : undefined}
        >
          {tabs.map((tab, index) => {
            const { id } = tab;
            const source =
              tab.kind === "repository"
                ? tab.document.sourceSnapshot
                : undefined;
            const title =
              source && tab.kind === "repository"
                ? `${tab.document.repoName} @ ${source.commit.slice(0, 7)}`
                : tab.kind === "repository"
                  ? tab.document.repoName
                  : tab.document.title;
            const tabEdits =
              tab.kind === "repository"
                ? activeEdits.filter((event) =>
                    sameCheckout(event.worktreePath, tab.document.repoPath),
                  )
                : [];
            const fileCount = new Set(tabEdits.flatMap((event) => event.paths))
              .size;
            const providers = Array.from(
              new Set(tabEdits.map((event) => providerName(event.provider))),
            ).join(" + ");
            const activity = providers
              ? `${providers} · ${
                  fileCount === 1
                    ? t("1 file being edited")
                    : t("{count} files being edited").replace(
                        "{count}",
                        String(fileCount),
                      )
                }`
              : undefined;
            const tooltip =
              tab.kind === "repository"
                ? tab.document.repoPath
                : `${tab.document.host}/${tab.document.repoFullName} · !${tab.document.number}`;
            const closeLabel =
              tab.kind === "repository"
                ? `Close repository ${tab.document.repoName}`
                : `Close ${tab.document.repoFullName} !${tab.document.number}`;
            const compact = vertical && collapsed;
            const detach = source
              ? undefined
              : tab.kind === "mr"
                ? onDetachMr
                : onDetachRepo;
            const dragReview = tab.kind === "mr" && onDetachMr;
            const pill = (
              <div
                data-work-document={id}
                data-document-kind={tab.kind}
                data-repo-color={workTabColor(
                  tab.kind === "repository"
                    ? originByCheckout.get(tab.document.repoPath)
                    : tab.document.repoFullName,
                )}
                className={cn(
                  "work-document-pill work-titlebar-document flex h-8 shrink-0 items-center rounded-sm border border-transparent",
                  selected === id ? "is-current" : "hover:bg-muted/60",
                )}
              >
                <WorkTabPreview
                  vertical={vertical}
                  label={title}
                  detail={tooltip}
                  activity={activity}
                  control={
                    <button
                      type="button"
                      role="tab"
                      id={`work-tab-${encodeURIComponent(id)}`}
                      data-work-tab={id}
                      aria-selected={selected === id}
                      aria-controls={
                        selected === id
                          ? source
                            ? "work-source-panel"
                            : tab.kind === "repository"
                              ? "work-repository-panel"
                              : "work-mr-panel"
                          : undefined
                      }
                      tabIndex={
                        selected === id ||
                        (vertical &&
                          index === 0 &&
                          selected !== SETTINGS_WORK_TAB_ID &&
                          !tabs.some((doc) => doc.id === selected))
                          ? 0
                          : -1
                      }
                      onClick={(event) => {
                        if (suppressClick.current === id && event.detail > 0) {
                          suppressClick.current = null;
                          lastTabClick.current = null;
                          return;
                        }
                        if (
                          closeFromRepeatedTabClick(
                            event,
                            id,
                            navigationBlocked,
                            lastTabClick,
                          )
                        )
                          return;
                        if (flyoutAvailable) dismissFlyout();
                        activateWorkTab(id);
                      }}
                      onPointerDown={
                        dragReview
                          ? (event) => startMrDrag(event, id)
                          : undefined
                      }
                      onPointerUp={
                        dragReview ? (event) => endMrDrag(event, id) : undefined
                      }
                      onLostPointerCapture={() => {
                        if (drag.current?.id === id) drag.current = null;
                      }}
                      onPointerCancel={() => {
                        if (drag.current?.id === id) drag.current = null;
                      }}
                      aria-label={
                        vertical
                          ? tab.kind === "mr"
                            ? `!${tab.document.number} ${title}`
                            : title
                          : undefined
                      }
                      className={cn(
                        "relative flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-sm px-2 text-left text-xs focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                        selected === id
                          ? "font-semibold"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <span className="work-tab-project-key flex shrink-0 items-center gap-1.5 font-mono text-muted-foreground">
                        {tab.kind === "repository" ? (
                          vertical && collapsed ? (
                            <span aria-hidden className="inline-flex">
                              <svg
                                className="size-5"
                                viewBox="0 0 24 24"
                                fill="none"
                              >
                                <path
                                  d="M3 6h6l2.5 3H21v11H3z"
                                  stroke="currentColor"
                                  strokeWidth="1.4"
                                  strokeLinejoin="round"
                                />
                                <text
                                  x="12"
                                  y="17.2"
                                  textAnchor="middle"
                                  fill="currentColor"
                                  className="font-sans text-[8.5px] font-semibold"
                                >
                                  {Array.from(
                                    title.trim(),
                                  )[0]?.toLocaleUpperCase() || "R"}
                                </text>
                              </svg>
                            </span>
                          ) : (
                            <FolderIcon
                              aria-hidden
                              className="inline-block size-3"
                            />
                          )
                        ) : vertical && collapsed ? (
                          <CompactMergeRequestNumber
                            number={tab.document.number}
                          />
                        ) : (
                          <>
                            <GitBranchIcon aria-hidden className="size-3.5" />!
                            {tab.document.number}
                          </>
                        )}
                      </span>
                      <span
                        className={cn(
                          tab.kind === "repository" && "work-tab-project-key",
                          vertical && collapsed
                            ? "sr-only"
                            : "min-w-0 truncate",
                        )}
                      >
                        {title}
                      </span>
                      {activity && (
                        <span
                          aria-hidden="true"
                          data-agent-tab-activity
                          className={cn(
                            "inline-flex shrink-0 items-center gap-1 text-[10px] font-medium tabular-nums text-primary",
                            vertical && collapsed && "absolute start-1 top-1",
                          )}
                        >
                          <span className="size-1.5 rounded-full bg-current" />
                          {!(vertical && collapsed) && fileCount}
                        </span>
                      )}
                    </button>
                  }
                />
                {!compact && (
                  <button
                    type="button"
                    aria-label={closeLabel}
                    title={shortcutTitle(
                      closeLabel,
                      selected === id
                        ? bindings.get("work-close-review")
                        : undefined,
                    )}
                    aria-keyshortcuts={
                      selected === id
                        ? shortcutAria(bindings.get("work-close-review"))
                        : undefined
                    }
                    onClick={() => void closeDocumentTab(id)}
                    className="mr-1 shrink-0 rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <XIcon className="size-3" />
                  </button>
                )}
              </div>
            );
            if (!compact && !detach) {
              return (
                <div key={id} className="contents">
                  {pill}
                </div>
              );
            }
            const url = tab.kind === "mr" ? tab.document.url : undefined;
            return (
              <div key={id} className="contents">
                <ContextMenu>
                  <ContextMenuTrigger render={pill} />
                  <ContextMenuContent
                    side="bottom"
                    className="min-w-48 rounded-lg p-1"
                  >
                    {detach && (
                      <ContextMenuItem onClick={() => detach(id)}>
                        <ArrowSquareOutIcon />
                        {t("Open in New Window")}
                      </ContextMenuItem>
                    )}
                    {url && (
                      <ContextMenuItem
                        onClick={() => void copyText(url, "MR link copied")}
                      >
                        <LinkIcon />
                        {t("Copy MR Link")}
                      </ContextMenuItem>
                    )}
                    {(detach || url) && <ContextMenuSeparator />}
                    <ContextMenuItem onClick={() => void closeDocumentTab(id)}>
                      <XIcon /> {t("Close Tab")}
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              </div>
            );
          })}
          {settingsTabOpen && (
            <UtilityWorkTab
              kind="settings"
              selected={selected === SETTINGS_WORK_TAB_ID}
              vertical={vertical}
              compact={vertical && collapsed}
              railEntry={vertical && tabs.length === 0}
              closeBinding={bindings.get("work-close-review")}
              navigationBlocked={navigationBlocked}
              lastTabClick={lastTabClick}
              onFocusedClose={() => {
                returnFocusFromSettingsClose.current = true;
              }}
            />
          )}
          {helpTabOpen && (
            <UtilityWorkTab
              kind="help"
              selected={selected === HELP_WORK_TAB_ID}
              vertical={vertical}
              compact={vertical && collapsed}
              railEntry={vertical && tabs.length === 0 && !settingsTabOpen}
              closeBinding={bindings.get("work-close-review")}
              navigationBlocked={navigationBlocked}
              lastTabClick={lastTabClick}
              onFocusedClose={() => {
                returnFocusFromHelpClose.current = true;
              }}
            />
          )}
          {allWorktreesTabOpen && (
            <UtilityWorkTab
              kind="all-worktrees"
              selected={selected === ALL_WORKTREES_TAB_ID}
              vertical={vertical}
              compact={vertical && collapsed}
              railEntry={vertical && tabs.length === 0 && !settingsTabOpen}
              closeBinding={bindings.get("work-close-review")}
              navigationBlocked={navigationBlocked}
              lastTabClick={lastTabClick}
              onFocusedClose={() => {
                returnFocusFromWorktreesClose.current = true;
              }}
            />
          )}
          {titleBar && (
            <div
              className="work-titlebar-empty"
              aria-hidden
              data-tauri-drag-region=""
            />
          )}
        </div>
      </div>
      {vertical && onResizeRail && (
        <div
          role="separator"
          tabIndex={0}
          className="work-rail-resizer"
          data-resizing={resizeActive || undefined}
          aria-label={t("Resize sidebar")}
          aria-orientation="vertical"
          aria-controls="work-vertical-sidebar"
          aria-valuemin={COMPACT_WORK_RAIL_WIDTH}
          aria-valuemax={MAX_WORK_RAIL_WIDTH}
          aria-valuenow={collapsed ? COMPACT_WORK_RAIL_WIDTH : railWidth}
          aria-valuetext={collapsed ? t("Compact vertical tabs") : undefined}
          onPointerDown={(event) => {
            if (event.button !== 0 || resize.current) return;
            const rail = stripRef.current;
            const visibleWidth =
              rail?.offsetWidth ||
              (collapsed ? COMPACT_WORK_RAIL_WIDTH : railWidth);
            const physicalWidth =
              rail?.getBoundingClientRect().width || visibleWidth;
            const initial = { railWidth, railCollapsed: collapsed };
            resize.current = {
              id: event.pointerId,
              x: event.clientX,
              scale: physicalWidth / visibleWidth || 1,
              initial,
              drag: beginWorkRailDrag(initial, visibleWidth),
            };
            setResizeActive(true);
            event.currentTarget.setPointerCapture?.(event.pointerId);
          }}
          onPointerMove={resizeFromPointer}
          onPointerUp={(event) => finishResize(event, true)}
          onPointerCancel={(event) => finishResize(event, false)}
          onLostPointerCapture={(event) => finishResize(event, false)}
          onKeyDown={(event) => {
            if (hasChordModifier(event)) return;
            if (event.key === "Escape" && resize.current) {
              const id = resize.current.id;
              cancelResize();
              if (event.currentTarget.hasPointerCapture?.(id)) {
                event.currentTarget.releasePointerCapture(id);
              }
              event.preventDefault();
              event.stopPropagation();
              return;
            }
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
              return;
            event.preventDefault();
            event.stopPropagation();
            if (resize.current) return;
            if (
              event.key === "Home" ||
              (!collapsed &&
                event.key === "ArrowLeft" &&
                railWidth - 8 <= MIN_WORK_RAIL_WIDTH)
            ) {
              if (!collapsed) onResizeRail(railWidth, true);
            } else if (event.key === "End") {
              onResizeRail(MAX_WORK_RAIL_WIDTH, false);
            } else if (collapsed) {
              if (event.key === "ArrowRight") onResizeRail(railWidth, false);
            } else {
              onResizeRail(
                clampWorkRailWidth(
                  railWidth + (event.key === "ArrowRight" ? 8 : -8),
                ),
                false,
              );
            }
          }}
        />
      )}
      {titleBar && (
        <div
          className="work-titlebar-grip"
          aria-hidden
          data-tauri-drag-region=""
        />
      )}
      {!vertical && (receiving || dockDragActive) && (
        <div className="work-titlebar-drop-hint" aria-hidden>
          Drop here to dock
        </div>
      )}
      {!vertical &&
        (tabs.length > 0 ||
          settingsTabOpen ||
          helpTabOpen ||
          allWorktreesTabOpen) && (
          <DropdownMenu>
            <DropdownMenuTrigger
              className="work-titlebar-more"
              aria-label={t("More work tabs")}
              title={t("More work tabs")}
            >
              <DotsThreeIcon className="size-5" aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="max-w-80 min-w-52 rounded-lg p-1"
            >
              {tabs.map(({ document, id, kind }) => (
                <DropdownMenuItem
                  key={id}
                  aria-current={selected === id || undefined}
                  onClick={() => activateWorkTab(id)}
                >
                  {kind === "mr" ? <GitBranchIcon /> : <FolderIcon />}
                  <span className="truncate">
                    {kind === "mr"
                      ? `!${document.number} ${document.title}`
                      : document.repoName}
                  </span>
                </DropdownMenuItem>
              ))}
              {helpTabOpen && (
                <DropdownMenuItem
                  aria-current={selected === HELP_WORK_TAB_ID || undefined}
                  onClick={() => activateWorkTab(HELP_WORK_TAB_ID)}
                >
                  <BookOpenIcon /> {t("Help")}
                </DropdownMenuItem>
              )}
              {allWorktreesTabOpen && (
                <DropdownMenuItem
                  aria-current={selected === ALL_WORKTREES_TAB_ID || undefined}
                  onClick={() => activateWorkTab(ALL_WORKTREES_TAB_ID)}
                >
                  <TreeStructureIcon /> {t("Worktrees")}
                </DropdownMenuItem>
              )}
              {settingsTabOpen && (
                <DropdownMenuItem
                  aria-current={selected === SETTINGS_WORK_TAB_ID || undefined}
                  onClick={() => activateWorkTab(SETTINGS_WORK_TAB_ID)}
                >
                  <GearIcon /> {t("Settings")}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      {!vertical && <TitleBarUpdateReminder />}
      {!vertical && (
        <button
          type="button"
          className="work-titlebar-more work-global-search"
          aria-label={t("Global search")}
          aria-keyshortcuts={shortcutAria(bindings.get("global-search"))}
          title={shortcutTitle(
            t("Global search"),
            bindings.get("global-search"),
          )}
          onClick={() => openSidebarEntry("global-search")}
        >
          <MagnifyingGlassIcon className="size-4" aria-hidden />
        </button>
      )}
      {!vertical && activityControl}
      {!vertical && reviewChatHeaderKey && (
        <ReviewChatHeaderSeat
          documentKey={reviewChatHeaderKey}
          onHost={onReviewChatHeaderHost}
        />
      )}
    </div>
  );
}

function UtilityWorkTab({
  kind,
  selected,
  vertical,
  compact,
  railEntry,
  closeBinding,
  navigationBlocked,
  lastTabClick,
  onFocusedClose,
}: {
  kind: "settings" | "help" | "all-worktrees";
  selected: boolean;
  vertical: boolean;
  compact: boolean;
  railEntry: boolean;
  closeBinding: string | null | undefined;
  navigationBlocked: boolean;
  lastTabClick: TabClickMemory;
  onFocusedClose: () => void;
}) {
  const t = useT();
  const label = t(
    kind === "settings" ? "Settings" : kind === "help" ? "Help" : "Worktrees",
  );
  const closeLabel = t(
    kind === "settings"
      ? "Close Settings tab"
      : kind === "help"
        ? "Close Help tab"
        : "Close Worktrees tab",
  );
  const close = () => void closeDocumentTab(kind);
  const Icon =
    kind === "settings"
      ? GearIcon
      : kind === "help"
        ? BookOpenIcon
        : TreeStructureIcon;
  const pill = (
    <div
      data-settings-work-tab={kind === "settings" ? "" : undefined}
      data-help-work-tab={kind === "help" ? "" : undefined}
      data-all-worktrees-work-tab={kind === "all-worktrees" ? "" : undefined}
      data-document-kind={kind}
      className={cn(
        "work-document-pill work-titlebar-document flex h-8 shrink-0 items-center rounded-sm border border-transparent",
        selected ? "is-current bg-muted" : "hover:bg-muted/60",
      )}
    >
      <WorkTabPreview
        vertical={vertical}
        label={label}
        detail={t(
          kind === "settings"
            ? "Application settings"
            : kind === "help"
              ? "User guide"
              : "All worktrees",
        )}
        control={
          <button
            type="button"
            role="tab"
            id={`work-tab-${kind}`}
            data-work-tab={kind}
            aria-label={label}
            aria-selected={selected}
            aria-controls={selected ? `work-${kind}-panel` : undefined}
            tabIndex={selected || railEntry ? 0 : -1}
            onClick={(event) => {
              if (
                closeFromRepeatedTabClick(
                  event,
                  kind,
                  navigationBlocked,
                  lastTabClick,
                )
              )
                return;
              activateWorkTab(kind);
            }}
            className={cn(
              "flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-sm px-2 text-left text-xs focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
              selected
                ? "font-semibold"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon aria-hidden className="size-4 shrink-0" />
            <span className={compact ? "sr-only" : "truncate"}>{label}</span>
          </button>
        }
      />
      {!compact && (
        <button
          type="button"
          aria-label={closeLabel}
          title={shortcutTitle(closeLabel, selected ? closeBinding : undefined)}
          aria-keyshortcuts={selected ? shortcutAria(closeBinding) : undefined}
          className="mr-1 shrink-0 rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          onClick={(event) => {
            if (!selected && event.currentTarget === document.activeElement) {
              onFocusedClose();
            }
            close();
          }}
        >
          <XIcon className="size-3" />
        </button>
      )}
    </div>
  );
  return compact ? (
    <ContextMenu>
      <ContextMenuTrigger render={pill} />
      <ContextMenuContent side="bottom" className="min-w-48 rounded-lg p-1">
        <ContextMenuItem onClick={close}>
          <XIcon /> {t("Close Tab")}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  ) : (
    pill
  );
}

function WorkLayoutButton({
  current = "horizontal",
  onClick,
}: {
  current?: "horizontal" | "vertical" | "compact";
  onClick: () => void;
}) {
  const t = useT();
  const currentLabel = t(
    current === "horizontal"
      ? "Horizontal tabs"
      : current === "vertical"
        ? "Expanded vertical tabs"
        : "Compact vertical tabs",
  );
  const actionLabel = t(
    current === "horizontal"
      ? "Use vertical tabs"
      : current === "vertical"
        ? "Use compact vertical tabs"
        : "Use horizontal tabs",
  );
  return (
    <button
      type="button"
      className="work-titlebar-more work-layout-toggle"
      data-layout={current}
      aria-label={actionLabel}
      title={`${currentLabel} · ${actionLabel}`}
      onClick={onClick}
    >
      <svg
        className="size-4"
        aria-hidden
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.15"
      >
        <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" />
        {current === "horizontal" ? (
          <path d="M2 6h12" />
        ) : current === "vertical" ? (
          <path d="M7.5 3v10M3.5 6h2m-2 2h2m-2 2h2" strokeLinecap="round" />
        ) : (
          <path d="M5 3v10M3.25 6h.1m-.1 2h.1m-.1 2h.1" strokeLinecap="round" />
        )}
      </svg>
    </button>
  );
}

function WorkLayoutControls({
  current,
  onClick,
  blocked,
  bindings,
}: {
  current?: "horizontal" | "vertical" | "compact";
  onClick: () => void;
  blocked: boolean;
  bindings: ReadonlyMap<ActionId, string | null>;
}) {
  const t = useT();
  const canBack = useUiStore(
    (state) => workspaceHistoryTarget(state, -1) !== null,
  );
  const canForward = useUiStore(
    (state) => workspaceHistoryTarget(state, 1) !== null,
  );
  const confirmOpen = useConfirmOpen();
  const connection = useUiStore(
    (state) => state.workDocumentConnection !== null,
  );
  const disabled = blocked || confirmOpen || connection;
  const go = (direction: -1 | 1) => {
    if (disabled || focusInOpenModal()) return;
    useUiStore.getState().goWorkspaceHistory(direction);
  };
  useHotkeyAction("workspace-history-back", () => go(-1), !disabled && canBack);
  useHotkeyAction(
    "workspace-history-forward",
    () => go(1),
    !disabled && canForward,
  );
  const backBinding = bindings.get("workspace-history-back");
  const forwardBinding = bindings.get("workspace-history-forward");
  return (
    <div className="work-layout-controls">
      <WorkLayoutButton current={current} onClick={onClick} />
      <button
        type="button"
        className="work-titlebar-more work-tab-history"
        aria-label={t("Previous visited tab")}
        title={shortcutTitle(t("Previous visited tab"), backBinding)}
        aria-keyshortcuts={shortcutAria(backBinding)}
        disabled={disabled || !canBack}
        onClick={() => go(-1)}
      >
        <svg
          className="size-4"
          aria-hidden
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.15"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M9.5 3.5 5 8l4.5 4.5M5 8h8" />
        </svg>
      </button>
      <button
        type="button"
        className="work-titlebar-more work-tab-history"
        aria-label={t("Next visited tab")}
        title={shortcutTitle(t("Next visited tab"), forwardBinding)}
        aria-keyshortcuts={shortcutAria(forwardBinding)}
        disabled={disabled || !canForward}
        onClick={() => go(1)}
      >
        <svg
          className="size-4"
          aria-hidden
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.15"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M6.5 3.5 11 8l-4.5 4.5M11 8H3" />
        </svg>
      </button>
    </div>
  );
}

/** The active MR's only trailing titlebar seat. Its identity is retired on
 * document/layout changes, so hidden panels cannot retain another MR's action. */
function ReviewChatHeaderSeat({
  documentKey,
  onHost,
}: {
  documentKey: string;
  onHost?: (host: HTMLDivElement | null) => void;
}) {
  return (
    <div
      key={documentKey}
      ref={onHost}
      className="work-titlebar-review-chat-host contents"
      data-review-chat-header={documentKey}
    />
  );
}

export function VerticalWorkTitleBar({
  native,
  collapsed,
  title,
  bindings,
  onSwitchLayout,
  navigationBlocked = false,
  dockDragActive,
  workspaceHeaderKey,
  onWorkspaceHeaderHost,
  activityControl,
  reviewChatHeaderKey,
  onReviewChatHeaderHost,
}: {
  native: boolean;
  collapsed: boolean;
  title: string;
  bindings: ReadonlyMap<ActionId, string | null>;
  onSwitchLayout: () => void;
  navigationBlocked?: boolean;
  dockDragActive: boolean;
  workspaceHeaderKey?: string | null;
  onWorkspaceHeaderHost?: (host: HTMLDivElement | null) => void;
  activityControl?: ReactNode;
  reviewChatHeaderKey?: string | null;
  onReviewChatHeaderHost?: (host: HTMLDivElement | null) => void;
}) {
  const t = useT();
  const drag = native ? "" : undefined;
  const titlebarRef = useRef<HTMLElement>(null);
  useTitlebarDragRegion(titlebarRef, native);
  useLayoutEffect(() => {
    const titlebar = titlebarRef.current;
    const content = titlebar
      ?.closest(".gd-desktop-shell")
      ?.querySelector<HTMLElement>(".gd-desktop-content");
    const toggle = titlebar?.querySelector<HTMLElement>(
      ".work-layout-controls",
    );
    if (!titlebar || !content || !toggle || !workspaceHeaderKey) return;
    const measure = () => {
      const visibleHeading = Array.from(
        content.querySelectorAll<HTMLElement>("[data-workspace-toolbar-align]"),
      ).find((el) => el.getClientRects().length > 0);
      const style = getComputedStyle(titlebar);
      const zoom = Number.parseFloat(style.zoom || "1") || 1;
      const gap = Number.parseFloat(style.columnGap) || 0;
      const naturalLeft = visibleHeading
        ? visibleHeading.getBoundingClientRect().left
        : content.getBoundingClientRect().left + 8;
      const controlRight = toggle.getBoundingClientRect().right;
      // Compact workspace navigation is independent of titlebar utilities:
      // hold the actual body gutter at 8px. Only the titlebar's own controls
      // must clear the layout/history cluster. When they cannot share the
      // body's leading line, start after the cluster without shifting the page.
      const compactAlignment = collapsed && !native;
      const available = (naturalLeft - controlRight) / zoom - 2 * gap;
      titlebar.style.setProperty(
        "--work-titlebar-leading-space",
        `${Math.max(native ? 12 : compactAlignment ? -gap : 0, available)}px`,
      );
    };
    measure();
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(measure);
    observer?.observe(content);
    observer?.observe(titlebar);
    observer?.observe(toggle);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [workspaceHeaderKey, native, collapsed]);
  return (
    <header
      ref={titlebarRef}
      className="work-vertical-chrome work-titlebar-tabs"
      data-titlebar={native || undefined}
      data-tauri-drag-region={drag}
    >
      {native && (
        <div
          className="work-titlebar-lights"
          aria-hidden
          data-tauri-drag-region=""
        />
      )}
      <WorkLayoutControls
        current={collapsed ? "compact" : "vertical"}
        onClick={onSwitchLayout}
        blocked={navigationBlocked}
        bindings={bindings}
      />
      {workspaceHeaderKey && (
        <div
          className="work-titlebar-leading-space"
          aria-hidden
          data-tauri-drag-region={drag}
        />
      )}
      {workspaceHeaderKey && (
        <div
          key={workspaceHeaderKey}
          data-workspace-header={workspaceHeaderKey}
          ref={onWorkspaceHeaderHost}
          className="work-titlebar-workspace-host"
        />
      )}
      <div
        className="work-vertical-chrome-title"
        title={title}
        data-tauri-drag-region={drag}
      >
        {title}
      </div>
      <div
        className="work-vertical-chrome-spacer"
        aria-hidden
        data-tauri-drag-region={drag}
      />
      {dockDragActive && (
        <span className="work-titlebar-drop-hint" aria-hidden>
          {t("Drop here to dock")}
        </span>
      )}
      <TitleBarUpdateReminder />
      <button
        type="button"
        className="work-titlebar-more work-global-search"
        aria-label={t("Global search")}
        aria-keyshortcuts={shortcutAria(bindings.get("global-search"))}
        title={shortcutTitle(t("Global search"), bindings.get("global-search"))}
        onClick={() => openSidebarEntry("global-search")}
      >
        <MagnifyingGlassIcon className="size-4" aria-hidden />
      </button>
      {activityControl}
      {reviewChatHeaderKey && (
        <ReviewChatHeaderSeat
          documentKey={reviewChatHeaderKey}
          onHost={onReviewChatHeaderHost}
        />
      )}
    </header>
  );
}
