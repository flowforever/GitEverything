import {
  ChatCircleIcon,
  CircleDashedIcon,
  GitBranchIcon,
  GitCommitIcon,
  GitPullRequestIcon,
  ListBulletsIcon,
  ListChecksIcon,
  PlayIcon,
  PushPinIcon,
  PuzzlePieceIcon,
  RobotIcon,
  ShieldCheckIcon,
  SidebarSimpleIcon,
  TagIcon,
  TerminalIcon,
  TreeStructureIcon,
} from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  lazy,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { useGlassRouteFade } from "@/components/glass-motion";
import { LazyPanelFallback } from "@/components/lazy-panel-fallback";
import { openedFileFallback, useOpenedFiles } from "@/components/opened-files";
import {
  RailFlyoutHeading,
  RailFlyoutLayer,
  RailFlyoutTrigger,
  useRailFlyout,
} from "@/components/rail-flyout";
import { ResizeSeparator } from "@/components/resize-separator";
import { Button } from "@/components/ui/button";
import { WorkspaceChatToggle } from "@/components/workspace-chat-toggle";
import { ActionsPanel } from "@/features/actions/ActionsPanel";
import { RunDetailView } from "@/features/actions/RunDetailView";
import { RunSlots } from "@/features/actions/run-slots";
import { useRunNotifications } from "@/features/actions/useRunNotifications";
import type { AgentFollowHighlight } from "@/features/agent-progress/use-follow-latest";
import { CodeTodoDetailView } from "@/features/code-todos/CodeTodoDetailView";
import { CodeTodosPanel } from "@/features/code-todos/CodeTodosPanel";
import { CommitBox } from "@/features/commit/CommitBox";
import { CommitDialog } from "@/features/commit/CommitDialog";
import { BranchDiffView } from "@/features/compare/BranchDiffView";
import { ComparePanel } from "@/features/compare/ComparePanel";
import { DiffPlaceholder } from "@/features/diff/DiffPlaceholder";
import { DiffRestingFallback } from "@/features/diff/DiffRestingFallback";
import { RepoGlobalFindContext } from "@/features/diff/repo-global-find-context";
import { DiscussionsPanel } from "@/features/discussions/DiscussionsPanel";
import { DiscussionView } from "@/features/discussions/DiscussionView";
import { useBuiltinStatus } from "@/features/extensions/builtins";
import { useRepositoryDashboardPalette } from "@/features/extensions/dashboard-palette";
import { ExtensionDashboardPanel } from "@/features/extensions/ExtensionDashboardPanel";
import { repoStatusProjection } from "@/features/extensions/HostContextProjection";
import { PassiveExtensionShelf } from "@/features/extensions/PassiveExtensionShelf";
import { useExtensionContributions } from "@/features/extensions/registry";
import { useRepositoryRoutePalette } from "@/features/extensions/repository-route-palette";
import { UserModeActionSlot } from "@/features/extensions/UserModeActions";
import { BlameDialog } from "@/features/history/BlameDialog";
import { BlameFilePickerDialog } from "@/features/history/BlameFilePickerDialog";
import { CommitDetailView } from "@/features/history/CommitDetailView";
import { HistoryPanel, StatusLogSync } from "@/features/history/HistoryPanel";
import {
  type HistoryChangesSelection,
  HistoryWorkspaceDetail,
} from "@/features/history/HistoryWorkspaceDetail";
import { IssuesPanel } from "@/features/issues/IssuesPanel";
import { JiraIssueView } from "@/features/issues/JiraIssueView";
import { LocalIssueView } from "@/features/issues/LocalIssueView";
import { RemoteIssueView } from "@/features/issues/RemoteIssueView";
import { PolyglotRunOutput } from "@/features/project-tools/PolyglotRunOutput";
import {
  PolyglotToolsProvider,
  PolyglotToolsRail,
} from "@/features/project-tools/PolyglotToolsRail";
import { ProjectTaskRunOutput } from "@/features/project-tools/ProjectTaskRunOutput";
import {
  ProjectToolsProvider,
  ProjectToolsRail,
} from "@/features/project-tools/ProjectToolsRail";
import { ProjectsBoardPanel } from "@/features/projects/ProjectsBoardPanel";
import { CreateLocalPrDialog } from "@/features/pulls/CreateLocalPrDialog";
import {
  DefinitionSourceOpenContext,
  useDefinitionSourceOpening,
} from "@/features/pulls/definition/open-unchanged-source";
import { LocalPrView } from "@/features/pulls/LocalPrView";
import type { PrDiffSearchHandle } from "@/features/pulls/PrDiffSearch";
import { PullRequestsPanel } from "@/features/pulls/PullRequestsPanel";
import { RemotePrView } from "@/features/pulls/RemotePrView";
import { useCleanupResolveWorktrees } from "@/features/pulls/useCleanupResolveWorktrees";
import { useWatchPrHeads } from "@/features/pulls/useWatchPrHeads";
import { RunTaskPicker } from "@/features/scripts/RunTaskPicker";
import { TaskRunConfirm } from "@/features/scripts/TaskRunConfirm";
import { TaskRunView } from "@/features/scripts/TaskRunView";
import { TasksPanel } from "@/features/scripts/TasksPanel";
import { FindingDetailView } from "@/features/security-findings/FindingDetailView";
import { FindingsPanel } from "@/features/security-findings/FindingsPanel";
import { TagDetailView } from "@/features/tags/TagDetailView";
import { TagsPanel } from "@/features/tags/TagsPanel";
import { retireWorkspaceTerminals } from "@/features/terminal/terminal-lifecycle";
import { appDisplayName } from "@/lib/app-display-name";
import { recordDiagnostic } from "@/lib/diagnostics";
import {
  forgeFeatureReady,
  repoKeys,
  useForgeSessionHealth,
  useForgeStatus,
  useRepoStatus,
} from "@/lib/git/queries";
import {
  bindingToAriaKeyshortcuts,
  formatBinding,
} from "@/lib/hotkeys/binding";
import { useEffectiveBindings, useHotkeyAction } from "@/lib/hotkeys/hotkeys";
import { useT } from "@/lib/i18n/runtime";
import { useJiraLink, useJiraPermissions } from "@/lib/jira/queries";
import { localPrKey } from "@/lib/pulls/queries";
import { useLensGate, useSetRepoLens } from "@/lib/repo-lens/queries";
import { useScripts, useTaskRepoKeys } from "@/lib/scripts/queries";
import { taskInScope } from "@/lib/scripts/scope";
import type { AppSettings } from "@/lib/settings/api";
import {
  settingsKeys,
  useAiEnabled,
  useRepoAlias,
  useSaveSettings,
  useSettings,
} from "@/lib/settings/queries";
import { useTaskRunStore } from "@/lib/stores/taskRun";
import {
  type RepoTab,
  type SelectedFile,
  type SelectedFinding,
  useUiStore,
} from "@/lib/stores/ui";
import { useContainerWidth } from "@/lib/use-container-width";
import { cn } from "@/lib/utils";
import { ChangesPanel } from "./ChangesPanel";
import { useWorkingPathVisibility } from "./hidden-working-paths";
import { InsightsPanel } from "./insights/InsightsPanel";
import { OpRecoveryBanner } from "./OpRecoveryBanner";
import { PrCreateBanner } from "./PrCreateBanner";
import { PublishPendingBanner } from "./PublishPendingBanner";
import { RepoHeader } from "./RepoHeader";
import { RepoKeywordSearch } from "./RepoKeywordSearch";
import { RepositoryMenu } from "./RepositoryMenu";
import { RepoWorkbenchTabs } from "./RepoWorkbenchTabs";
import { RepoWorktreesPage } from "./RepoWorktreesPage";
import {
  type RepoSearchSnapshot,
  repoSearchKey,
  worktreeEntry,
} from "./repo-keyword-search";
import { repositorySidebarWidth } from "./repository-sidebar-width";
import { secondaryTabRows } from "./secondary-tabs";
import { TabPanel } from "./TabPanel";
import { useNavLensSync } from "./use-nav-lens-sync";
import { usePrNotifications } from "./usePrNotifications";
import { useRepoVisibilityProbe } from "./useRepoVisibilityProbe";
import { WorktreeRemovalBanner } from "./WorktreeRemovalBanner";

import "./repo-workbench.css";

// Base OS window title. In a `tauri dev` session (Vite serving) it gets a
// "(Dev)" suffix so the dev instance is tellable apart in the taskbar / Alt-Tab
// from an installed release — matching the tray tooltip set in `tray.rs`.
const APP_TITLE = import.meta.env.DEV
  ? `${appDisplayName} (Dev)`
  : appDisplayName;

// The Insights board pulls in Recharts; lazy-load it so that chunk stays off
// the boot path and only loads once the user first opens the Insights tab.
const WorkspaceTerminal = lazy(() =>
  import("@/features/terminal/WorkspaceTerminalPanel").then((m) => ({
    default: m.WorkspaceTerminalPanel,
  })),
);
const InsightsBoard = lazy(() =>
  import("./insights/InsightsBoard").then((m) => ({
    default: m.InsightsBoard,
  })),
);

// The Agent surface (write-capable sessions) is a heavy, AI-only graph; lazy it
// the same way so its chunk stays off the boot path until the Agent tab is first
// opened. Gated by `aiEnabled` too — with Hide AI on, it never loads.
const SessionList = lazy(() =>
  import("@/features/sessions/SessionList").then((m) => ({
    default: m.SessionList,
  })),
);
const SessionView = lazy(() =>
  import("@/features/sessions/SessionView").then((m) => ({
    default: m.SessionView,
  })),
);

// Lazy keeps the @git-diff-view stack off the boot chunk. Its first render per
// page load suspends ~300 ms even with the module cached (react-dom throttles
// the reveal), so the Changes boundary below paints the pane's resting frame.
const DiffViewer = lazy(() =>
  import("@/features/diff/DiffViewer").then((m) => ({
    default: m.DiffViewer,
  })),
);

// Remount key per finding variant: the category number sequences overlap, so
// the type tag has to be part of the key or two same-numbered findings would
// share one mounted detail pane.
const FINDING_KEY: {
  [K in SelectedFinding["type"]]: (
    f: Extract<SelectedFinding, { type: K }>,
  ) => string;
} = {
  alert: (f) => `a${f.number}`,
  codeScanning: (f) => `c${f.number}`,
  secretScanning: (f) => `s${f.number}`,
  glFinding: (f) => `gl:${f.category}:${f.id}`,
  advisory: (f) => `g${f.ghsaId}`,
  // Both halves: an annotation uuid is unique only within its own report.
  bbFinding: (f) => `bb:${f.reportUuid}:${f.annotationUuid}`,
};

// TS reduces the indexed union of entries to an uncallable intersection, so the
// correlation the map already encodes is asserted once, here.
function findingKey(f: SelectedFinding): string {
  return (FINDING_KEY[f.type] as (finding: SelectedFinding) => string)(f);
}

export function RepositoryView({
  detailOnly = false,
  actionsOnly = false,
  detachedReviewDocument = false,
  titlebarHost,
  reviewChatHost,
}: {
  detailOnly?: boolean;
  actionsOnly?: boolean;
  detachedReviewDocument?: boolean;
  titlebarHost?: HTMLElement | null;
  reviewChatHost?: HTMLElement | null;
}) {
  const t = useT();
  const repoPath = useUiStore((s) => s.repoPath);
  const closeRepo = useUiStore((s) => s.closeRepo);
  const repoName = useUiStore((s) => s.repoName);
  const repoTab = useUiStore((s) => s.repoTab);
  const repoMotionContent = useRef<HTMLElement>(null);
  useGlassRouteFade(repoMotionContent, repoTab);
  const setRepoTab = useUiStore((s) => s.setRepoTab);
  const [dashboardSelection, setDashboardSelection] = useState<{
    repo: string;
    key: string;
  } | null>(null);
  // The panel previously reset its selection via key={repoPath}; keep the
  // same lifetime now that the host also accepts an explicit palette target.
  if (dashboardSelection && dashboardSelection.repo !== repoPath)
    setDashboardSelection(null);
  const extensions = useExtensionContributions(
    Boolean(repoPath && !detailOnly && !actionsOnly),
  );
  const extensionVerifying =
    extensions.registry.isFetching || extensions.registry.isPending;
  const hasExtensions = extensions.dashboards.length > 0;
  useEffect(() => {
    // A revoked/uninstalled contribution must not leave a dead Repo tab.
    // While refreshing, its panel shows only a neutral verification state.
    if (
      !detailOnly &&
      !actionsOnly &&
      repoTab === "extensions" &&
      !extensionVerifying &&
      !hasExtensions
    ) {
      setRepoTab("changes");
    }
  }, [
    repoTab,
    extensionVerifying,
    hasExtensions,
    detailOnly,
    actionsOnly,
    setRepoTab,
  ]);
  const navHiddenTabs = useUiStore((s) => s.navHiddenTabs);
  useEffect(() => {
    if (!repoPath || detailOnly || actionsOnly || extensionVerifying) return;
    // Same hidden-tab history invariant as agent visibility: removing the
    // final dashboard also removes its obsolete Back/Forward destinations.
    // Preserve other owners' hidden tabs, including Hide AI.
    const hidden = navHiddenTabs.includes("extensions");
    if (hidden === !hasExtensions) return;
    useUiStore
      .getState()
      .setNavHiddenTabs(
        hasExtensions
          ? navHiddenTabs.filter((tab) => tab !== "extensions")
          : [...navHiddenTabs, "extensions"],
      );
  }, [
    repoPath,
    detailOnly,
    actionsOnly,
    extensionVerifying,
    hasExtensions,
    navHiddenTabs,
  ]);
  const requestCreate = useUiStore((s) => s.requestCreate);
  const selectedCommitHash = useUiStore((s) => s.selectedCommitHash);
  const [historyChanges, setHistoryChanges] =
    useState<HistoryChangesSelection | null>(null);
  const historyDiffOpen = Boolean(
    historyChanges &&
      historyChanges.repo === repoPath &&
      historyChanges.hash === selectedCommitHash,
  );
  if (historyChanges && !historyDiffOpen) setHistoryChanges(null);

  const compareCommitHash = useUiStore((s) => s.compareCommitHash);
  const compareBranch = useUiStore((s) => s.compareBranch);
  const selectedPr = useUiStore((s) => s.selectedPr);
  const selectedIssue = useUiStore((s) => s.selectedIssue);
  const selectedDiscussion = useUiStore((s) => s.selectedDiscussion);
  const selectedRunId = useUiStore((s) => s.selectedRunId);
  const selectedFinding = useUiStore((s) => s.selectedFinding);
  const selectedTag = useUiStore((s) => s.selectedTag);
  const selectedTodo = useUiStore((s) => s.selectedTodo);
  const localPrCreate = useUiStore((s) => s.localPrCreate);
  const closeLocalPrCreate = useUiStore((s) => s.closeLocalPrCreate);
  const openCommitDialog = useUiStore((s) => s.openCommitDialog);
  // The detail panes run off deferred selections so rapidly arrowing a list
  // (commits, PRs) only loads + renders the item landed on, not every one
  // passed. The lists' own highlights use the live values, so they stay snappy.
  // With nothing on screen yet the lag buys nothing and would paint the empty
  // state for a frame, so a null deferred value falls back to the live one; the
  // lag stays whenever a previous item is shown (reveal guards and holds read it).
  const deferredCommitHash =
    useDeferredValue(selectedCommitHash) ?? selectedCommitHash;
  const deferredCompareCommitHash =
    useDeferredValue(compareCommitHash) ?? compareCommitHash;
  const deferredPr = useDeferredValue(selectedPr) ?? selectedPr;
  const deferredIssue = useDeferredValue(selectedIssue) ?? selectedIssue;
  const deferredDiscussion =
    useDeferredValue(selectedDiscussion) ?? selectedDiscussion;
  const deferredTag = useDeferredValue(selectedTag) ?? selectedTag;
  const deferredTodo = useDeferredValue(selectedTodo) ?? selectedTodo;
  const deferredRunId = useDeferredValue(selectedRunId);
  // A repo switch renders once with the new repo before the deferred run id
  // catches up; that render shows no run, so the old id never fetches against
  // the new repo. The live id needs no gate: the store sets it with its repo.
  const deferredRunRepo = useDeferredValue(repoPath);
  const runId =
    deferredRunId === null
      ? selectedRunId
      : deferredRunRepo === repoPath
        ? deferredRunId
        : null;
  const [filePreview, setFilePreview] = useState<{
    repo: string;
    scope: string;
    path: string;
  } | null>(null);
  const [browseRows, setBrowseRows] = useState<{
    repoPath: string;
    rows: SelectedFile[];
  } | null>(null);
  const updateBrowseRows = useCallback((repo: string, rows: SelectedFile[]) => {
    setBrowseRows({ repoPath: repo, rows });
  }, []);
  const [followHighlight, setFollowHighlight] =
    useState<AgentFollowHighlight | null>(null);
  const status = useRepoStatus(repoPath ?? "");
  const sourceScope = JSON.stringify([
    repoPath,
    status.data?.branch?.name,
    status.data?.branch?.oid,
  ]);
  const previewPath =
    filePreview?.repo === repoPath && filePreview.scope === sourceScope
      ? filePreview.path
      : null;
  const opened = useOpenedFiles(sourceScope, previewPath);
  const pickPreview = (path: string | null) => {
    if (path && repoPath) {
      useUiStore.getState().selectFile(null);
      setFilePreview({ repo: repoPath, scope: sourceScope, path });
    } else setFilePreview(null);
  };
  const definitionVisibility = useWorkingPathVisibility(
    repoPath ?? "",
    repoTab === "changes",
  );
  const definitionOpening = useDefinitionSourceOpening((target) => {
    if (
      target.repoPath !== repoPath ||
      target.sha !== "worktree" ||
      definitionVisibility.ruleFor(target.path) ||
      !status.isSuccess ||
      status.isPlaceholderData ||
      status.data.entries.some(
        (entry) => entry.path === target.path || entry.origPath === target.path,
      )
    )
      return false;
    pickPreview(target.path);
    return true;
  });
  const worktreeSearchRef = useRef<HTMLDivElement>(null);
  const worktreeGlobalFind = useRef<PrDiffSearchHandle>(null);
  const worktreeSnapshot = useMemo<RepoSearchSnapshot | null>(
    () =>
      repoPath && status.data && !status.isPlaceholderData
        ? { kind: "worktree", repoPath, status: status.data }
        : null,
    [repoPath, status.data, status.isPlaceholderData],
  );
  const alias = useRepoAlias(repoPath);
  // The write-capable agent is an AI feature — hide its tab when AI is hidden.
  const aiEnabled = useAiEnabled();
  const branchHead = status.data?.branch;
  const currentName = branchHead?.name ?? null;
  // A detached HEAD (mid-rebase, or a raw `git checkout <sha>`) has no branch
  // name — show `detached @ <oid>` in the OS title bar so it keeps context
  // instead of collapsing to the bare repo name (mirrors BranchSwitcher's
  // label). `currentName` stays the real branch name for Compare, which is
  // correctly unavailable while detached.
  const headLabel = branchHead?.detached
    ? `detached @ ${branchHead.oid?.slice(0, 7) ?? "?"}`
    : currentName;
  const gh = useForgeStatus(repoPath ?? "");
  // Palette create actions: discussion stays a GitHub-only write; the issue /
  // PR / release creates follow their per-action forge flags (GitHub + GitLab).
  const canGh =
    Boolean(gh.data?.installed && gh.data?.authenticated && gh.data?.repo) &&
    gh.data?.provider === "github";
  const canCreateIssue = forgeFeatureReady(gh.data, "issueCreate");
  const canCreatePr = forgeFeatureReady(gh.data, "mrCreate");
  const canCreateRelease = forgeFeatureReady(gh.data, "releaseCreate");
  // Jira create is a separate axis (a linked project, not the git host); gate on
  // a link AND the project's createIssues permission. These queries dedupe with
  // IssuesPanel's identical keys, so registering the fallback here adds no fetch.
  const jiraLink = useJiraLink(repoPath ?? "");
  const jiraPerms = useJiraPermissions(repoPath ?? "", jiraLink.data);
  const canCreateJira =
    !!jiraLink.data && (jiraPerms.data?.createIssues ?? false);
  // Tab switches are transitions: a heavy first render of the target panel
  // never blocks the click, and hidden Activities pre-render at low priority.
  const [, startTabTransition] = useTransition();
  // Mount the (lazy, Recharts-heavy) Insights board only once its tab is first
  // opened, then keep it mounted — <Activity> preserves its state. This keeps
  // its chunk + heavy queries off the boot path until the user opens Insights.
  const [insightsSeen, setInsightsSeen] = useState(false);
  if (repoTab === "insights" && !insightsSeen) setInsightsSeen(true);
  // Same latch for the (lazy) Agent surface: mount it once its tab is first
  // opened, then keep it mounted so <Activity> preserves session state. Keeps
  // the agent chunk off the boot path until the user opens the Agent tab.
  const [agentSeen, setAgentSeen] = useState(false);
  const [chatOrigin, setChatOrigin] = useState<{
    repoPath: string;
    tab: RepoTab;
  } | null>(null);
  if (repoTab === "agent" && !agentSeen) setAgentSeen(true);
  // Palette "Blame file…": the picker (open state) and, once a file is picked,
  // the path to blame (worktree blame — no rev). Kept here (always mounted) so
  // the palette can reach it from any tab.
  const [blamePickerOpen, setBlamePickerOpen] = useState(false);
  const [blamePath, setBlamePath] = useState<string | null>(null);
  // Palette "Run a task…": the picker's open state, kept here (always mounted) so
  // the palette can reach it from any tab. Gated on tasks being enabled + present.
  const [runTaskPickerOpen, setRunTaskPickerOpen] = useState(false);
  const scripts = useScripts();
  const { keys: taskRepoKeys, settled: taskKeysSettled } =
    useTaskRepoKeys(repoPath);
  const terminalStatus = useBuiltinStatus("ge.repo-terminal");
  const terminalEnabled =
    isTauri() &&
    (getCurrentWindow().label === "main" ||
      getCurrentWindow().label.startsWith("repo-work-")) &&
    terminalStatus === "enabled" &&
    !detailOnly &&
    !actionsOnly;
  useEffect(() => {
    if (terminalStatus === "disabled" || terminalStatus === "unavailable")
      retireWorkspaceTerminals();
    if (
      repoTab === "terminal" &&
      terminalStatus !== "loading" &&
      !terminalEnabled
    )
      setRepoTab("changes");
  }, [terminalStatus, terminalEnabled, repoTab, setRepoTab]);
  const tasksStatus = useBuiltinStatus("ge.repo-tasks");
  const projectStatus = useBuiltinStatus("ge.project.node");
  const cargoStatus = useBuiltinStatus("ge.project.cargo");
  const goStatus = useBuiltinStatus("ge.project.go");
  const pythonStatus = useBuiltinStatus("ge.project.python");
  const mavenStatus = useBuiltinStatus("ge.project.maven");
  const gradleStatus = useBuiltinStatus("ge.project.gradle");
  const languageTasks = [
    cargoStatus,
    goStatus,
    pythonStatus,
    mavenStatus,
    gradleStatus,
  ].includes("enabled");
  const languageLoading = [
    cargoStatus,
    goStatus,
    pythonStatus,
    mavenStatus,
    gradleStatus,
  ].includes("loading");
  const tasksBuiltin = tasksStatus === "enabled";
  const projectBuiltin = projectStatus === "enabled";
  const tasksEnabled = tasksBuiltin && (scripts.data?.enabled ?? false);
  // Only this repo's tasks (plus the global ones) count: the picker offers
  // exactly those, so a repo holding nothing but other repos' tasks drops the
  // palette action rather than opening an empty picker. Held until the identity
  // settles, matching the picker — an unsettled classification may only ever
  // withhold the action, never offer another repo's task as runnable.
  const hasTasks =
    taskKeysSettled &&
    (scripts.data?.tasks ?? []).some((t) => taskInScope(t, taskRepoKeys));
  // A running task shows a dot on the "More" trigger when you're on another tab.
  const taskRunning = useTaskRunStore((s) => s.activeRun?.status === "running");
  const hasTaskOutput = useTaskRunStore((s) => s.activeRun !== null);
  const taskAvailable =
    tasksBuiltin || projectBuiltin || languageTasks || hasTaskOutput;
  useEffect(() => {
    if (!tasksBuiltin && tasksStatus !== "loading") {
      setRunTaskPickerOpen(false);
      useTaskRunStore.getState().cancelPending();
    }
    if (
      !taskAvailable &&
      tasksStatus !== "loading" &&
      projectStatus !== "loading" &&
      !languageLoading &&
      repoTab === "tasks"
    )
      setRepoTab("changes");
  }, [
    tasksBuiltin,
    tasksStatus,
    projectStatus,
    languageLoading,
    taskAvailable,
    repoTab,
    setRepoTab,
  ]);
  // Sidebar collapse: persisted, and only ever flipped by the user (the toggle,
  // the shortcut, or the palette) — the app never collapses it on their behalf.
  const settings = useSettings();
  const saveSettings = useSaveSettings();
  const queryClient = useQueryClient();
  const sidebarCollapsed = settings.data?.sidebarCollapsed ?? false;
  // GitLab reviews belong to their own document, even if a snapshot has a selection.
  const embedsRemotePr =
    detailOnly || (!!gh.data?.provider && gh.data.provider !== "gitlab");
  const pullListOnly =
    !detailOnly &&
    repoTab === "pulls" &&
    (selectedPr === null || (selectedPr.kind === "remote" && !embedsRemotePr));
  const tagListOnly = !detailOnly && repoTab === "tags" && selectedTag === null;
  const listOnly = pullListOnly || tagListOnly;
  const fullPanel =
    repoTab === "worktrees" ||
    repoTab === "projects" ||
    repoTab === "insights" ||
    repoTab === "extensions" ||
    repoTab === "terminal";
  const hasSidebar = !detailOnly && !fullPanel && !listOnly;
  const canResize = !detailOnly && !fullPanel && !listOnly && !sidebarCollapsed;
  const sidebarRef = useRef<HTMLElement>(null);
  const [splitRef, splitWidth] = useContainerWidth<HTMLDivElement>();
  const [preferredSidebarWidth, setSidebarWidth] = useState<number | null>(
    null,
  );
  const {
    min: minSidebar,
    max: maxSidebar,
    width: sidebarWidth,
  } = repositorySidebarWidth(
    splitWidth,
    preferredSidebarWidth,
    repoTab === "history" && !historyDiffOpen ? "overview" : "detail",
  );
  const sidebarToggleRef = useRef<HTMLButtonElement>(null);
  const sidebarPanelsId = useId();
  const sidebarFlyout = useRailFlyout(
    sidebarRef,
    hasSidebar && sidebarCollapsed,
    JSON.stringify([repoPath, repoTab, sourceScope]),
  );
  const openedPaths = opened.paths.filter(
    (path) =>
      !definitionVisibility.ruleFor(path) &&
      !status.data?.entries.some(
        (entry) => entry.path === path || entry.origPath === path,
      ),
  );
  const closeOpened = (path: string) => {
    opened.close(path);
    if (previewPath !== path) return;
    const next = openedFileFallback(openedPaths, path);
    pickPreview(next);
    if (!next) {
      const first =
        browseRows?.repoPath === repoPath ? browseRows.rows[0] : undefined;
      const entry = status.data?.entries.find(
        (e) =>
          !definitionVisibility.ruleFor(e.path) &&
          (e.staged !== null || e.unstaged !== null),
      );
      const fallback =
        first ??
        (entry && {
          path: entry.path,
          staged: entry.unstaged === null,
          untracked: entry.unstaged === "untracked",
        });
      if (fallback) useUiStore.getState().selectFile(fallback);
    }
  };
  const openedModel = {
    paths: openedPaths,
    current: previewPath,
    onSelect: pickPreview,
    onClose: closeOpened,
    disabled: status.isError || status.isPlaceholderData,
  };
  const bindings = useEffectiveBindings();
  const sidebarBinding = bindings.get("toggle-sidebar") ?? null;
  // Holds the collapse value whose commit should hand focus to the toggle (null
  // = nothing pending). Each mode renders its own toggle, so the hand-off can
  // only happen once the new one exists — and it is consumed on that commit
  // rather than from a frame scheduled in the handler, because the preference
  // lives in react-query, whose notify-batched re-render can land after one.
  const refocusToggleRef = useRef<boolean | null>(null);
  // A hand-off frame is scheduled but hasn't landed. Focus sits on <body> for
  // that whole window (longer still if the window is backgrounded, where rAF is
  // suspended), so a rejection arriving inside it must read as "focus is ours".
  const handoffRef = useRef(false);

  // OS notifications for PR/check and workflow-run events while this repo is open.
  usePrNotifications(repoPath ?? "");
  useRunNotifications(repoPath ?? "");
  // Auto re-review open LOCAL PRs whose head branch gets new commits — pr-sync,
  // gated by the runner's opt-in + the heads that mode already covered. (Remote PR
  // heads come from usePrNotifications above and the background sync poller.)
  useWatchPrHeads(repoPath ?? "");
  // Reclaim any local-PR resolve worktrees leaked by a crash mid-resolve (runs
  // once per repo, after the local-PR list loads so active ones are spared).
  useCleanupResolveWorktrees(repoPath ?? "");
  // Refresh the repo's stored visibility badge on every open (fire-and-forget).
  useRepoVisibilityProbe(repoPath);

  function changeTab(tab: RepoTab) {
    if (tab === "tasks" && !taskAvailable) return;
    if (tab === "agent" && repoTab !== "agent" && repoPath)
      setChatOrigin({ repoPath, tab: repoTab });
    startTabTransition(() => setRepoTab(tab));
  }
  useRepositoryDashboardPalette({
    repo: repoPath,
    enabled:
      !detailOnly && !actionsOnly && !extensionVerifying && hasExtensions,
    dashboards: extensions.dashboards,
    open: (key) => {
      if (!repoPath) return;
      setDashboardSelection({ repo: repoPath, key });
      changeTab("extensions");
    },
  });

  useRepositoryRoutePalette({
    repo: repoPath,
    enabled:
      !detailOnly && !actionsOnly && !extensionVerifying && hasExtensions,
    dashboards: extensions.dashboards,
    navigate: changeTab,
  });

  /** The one writer for the collapse preference.
   *  @returns whether it actually changed — false while settings are still
   *  loading, or when the preference already held `next`. Callers arming
   *  follow-up work on the transition gate on it. */
  function setSidebarCollapsed(next: boolean): boolean {
    const current = settings.data;
    if (!current || current.sidebarCollapsed === next) return false;
    recordDiagnostic(
      next ? "repo_sidebar_collapse_started" : "repo_sidebar_expand_started",
    );
    // Focus sitting in the sidebar (or in flight to it, mid hand-off) is about
    // to be hidden (the panels) or unmounted (this mode's toggle, the rail), so
    // it can't be re-homed until the new mode has rendered its own toggle — arm
    // the hand-off for that commit rather than focusing a node this flip is
    // about to take away.
    if (
      handoffRef.current ||
      sidebarRef.current?.contains(document.activeElement)
    ) {
      refocusToggleRef.current = next;
    }
    const updated = { ...current, sidebarCollapsed: next };
    // Patch the cache before persisting: the flip has to land this render, or a
    // fast double-press reads the stale value and re-issues it — one flip, not
    // two. A failed write restores the previous value synchronously, so the
    // hand-off can ride the rollback's own commit.
    queryClient.setQueryData(settingsKeys.settings, updated);
    // Awaited in a detached chain rather than a per-call onError: react-query
    // drops per-call callbacks once the observer has no listeners, and this
    // writer must keep reporting `changed` synchronously to its callers.
    void saveSettings
      .mutateAsync(updated)
      .then(() => recordDiagnostic("repo_sidebar_saved"))
      .catch(() => {
        recordDiagnostic("repo_sidebar_save_failed");
        // Only roll back if this call's change is still the latest: otherwise a
        // late-failing earlier write would stomp a newer successful one (two
        // fast presses where the first write rejects after the second lands).
        const latest = queryClient.getQueryData<AppSettings>(
          settingsKeys.settings,
        );
        if (latest?.sidebarCollapsed !== next) return;
        if (
          handoffRef.current ||
          sidebarRef.current?.contains(document.activeElement)
        ) {
          refocusToggleRef.current = !next;
        }
        queryClient.setQueryData(settingsKeys.settings, current);
      });
    return true;
  }

  function toggleSidebar() {
    setSidebarCollapsed(!sidebarCollapsed);
  }

  // Tab switching mirrors GitHub Desktop's Ctrl+1–4 by default.
  useHotkeyAction(
    "refresh-current-page",
    () => {
      if (!repoPath) return;
      const options = { cancelRefetch: false };
      void queryClient.invalidateQueries(
        { queryKey: repoKeys.all(repoPath) },
        options,
      );
      if (repoTab === "pulls")
        void queryClient.invalidateQueries(
          { queryKey: localPrKey(repoPath) },
          options,
        );
    },
    !!repoPath &&
      !detailOnly &&
      !(repoTab === "pulls" && embedsRemotePr && selectedPr?.kind === "remote"),
  );

  useHotkeyAction(
    "repo-search",
    () => worktreeGlobalFind.current?.show(),
    repoTab === "changes" && !!worktreeSnapshot && !status.isError,
  );
  useHotkeyAction("tab-changes", () => changeTab("changes"));
  useHotkeyAction("tab-history", () => changeTab("history"));
  useHotkeyAction("tab-compare", () => changeTab("compare"));
  useHotkeyAction("tab-pulls", () => changeTab("pulls"));
  useHotkeyAction("tab-issues", () => changeTab("issues"));
  useHotkeyAction("tab-projects", () => changeTab("projects"));
  useHotkeyAction("tab-discussions", () => changeTab("discussions"));
  useHotkeyAction("tab-actions", () => changeTab("actions"));
  useHotkeyAction("tab-findings", () => changeTab("findings"));
  useHotkeyAction("tab-tags", () => changeTab("tags"));
  useHotkeyAction("tab-insights", () => changeTab("insights"));
  useHotkeyAction("tab-code-todos", () => changeTab("code-todos"));
  useHotkeyAction("tab-tasks", () => changeTab("tasks"), taskAvailable);
  // The Agent tab only exists when AI features are shown (palette-only binding).
  useHotkeyAction("tab-agent", () => changeTab("agent"), aiEnabled);
  useHotkeyAction("toggle-sidebar", toggleSidebar, hasSidebar);
  useHotkeyAction("back-to-repositories", closeRepo);
  // Palette "Run a task…": open the picker from any tab (only when there are
  // tasks to run and running is enabled).
  useHotkeyAction(
    "run-task",
    () => setRunTaskPickerOpen(true),
    tasksEnabled && hasTasks,
  );

  // Create actions registered here (always mounted) so the command palette can
  // reach them from any tab: each switches to the owning tab and flags its panel
  // to open its dialog. The panels also register these while visible (newest
  // wins), so on-tab the panel's own handler opens directly with full context.
  useHotkeyAction("create-local-issue", () => requestCreate("local-issue"));
  useHotkeyAction("create-issue", () => requestCreate("issue"), canCreateIssue);
  useHotkeyAction(
    "create-jira-issue",
    () => requestCreate("jira-issue"),
    canCreateJira,
  );
  useHotkeyAction("create-pr", () => requestCreate("pr"), canCreatePr);
  useHotkeyAction("create-local-pr", () => requestCreate("local-pr"));
  useHotkeyAction(
    "create-discussion",
    () => requestCreate("discussion"),
    canGh,
  );
  useHotkeyAction(
    "create-release",
    () => requestCreate("release"),
    canCreateRelease,
  );
  useHotkeyAction("create-tag", () => requestCreate("tag"));
  // Palette-only "Blame file…": open the fuzzy tracked-file picker from any tab.
  useHotkeyAction("blame-file", () => setBlamePickerOpen(true));
  // Palette "Open commit dialog": enabled whenever a repo is open — the dialog
  // explains an un-committable state itself, so opening it empty still tells the
  // user where they stand.
  useHotkeyAction("open-commit-dialog", openCommitDialog);

  // Fork/upstream lens (PR + Issues surfaces). Wired ONCE here — not in the
  // panels, which can be mounted together under <Activity> (double-register).
  // Absolute set-actions (idempotent), gated on the lens applying (GitHub fork).
  const lensGate = useLensGate(repoPath ?? "");
  const setRepoLens = useSetRepoLens(repoPath ?? "");
  useNavLensSync(repoPath);
  useHotkeyAction("repo-lens-origin", () => setRepoLens("origin"), lensGate);
  useHotkeyAction(
    "repo-lens-upstream",
    () => setRepoLens("upstream"),
    lensGate,
  );

  // Palette "Reconnect forge session": github/gitlab open the reconnect dialog
  // (mode from health — a signed-out host needs a fresh login, since `gh auth
  // refresh` errors when no account exists; anything else refreshes); bitbucket
  // has no in-app flow, so it deep-links to Settings → Accounts. Gated on a
  // known provider (nothing to reconnect otherwise).
  const openReconnect = useUiStore((s) => s.openReconnect);
  const openSettings = useUiStore((s) => s.openSettings);
  const sessionHealth = useForgeSessionHealth(repoPath ?? "");
  const forgeProvider = gh.data?.provider ?? null;
  useHotkeyAction(
    "reconnect-forge-session",
    () => {
      if (forgeProvider === "github" || forgeProvider === "gitlab") {
        openReconnect({
          provider: forgeProvider,
          host:
            gh.data?.host ??
            sessionHealth.data?.host ??
            (forgeProvider === "gitlab" ? "gitlab.com" : "github.com"),
          mode:
            sessionHealth.data?.state === "notConnected" ? "login" : "refresh",
        });
      } else if (forgeProvider === "bitbucket") {
        openSettings("accounts");
      }
    },
    // Gate on health having RESOLVED for github/gitlab: the mode below is derived from
    // `sessionHealth.data`, and while it's undefined the derivation would default to
    // "refresh" — wrong for a never-signed-in host. Defaulting to "login" instead was
    // rejected because `gh auth login` re-requests the DEFAULT scope set (silently
    // narrowing extra granted scopes like `workflow`), while `refresh` preserves them —
    // so the mode decision must never be made blind. A rate limit hides it too: the
    // credential is fine, and a fresh sign-in draws on the same exhausted quota.
    // forge_status's `probeError` catches the limit health misses: GraphQL-only
    // exhaustion refuses the repo lookup while the session still reads healthy.
    // Bitbucket needs no health probe (it deep-links to Settings), so it stays enabled
    // on a known provider alone.
    forgeProvider === "bitbucket" ||
      (forgeProvider !== null &&
        sessionHealth.data !== undefined &&
        sessionHealth.data.state !== "rateLimited" &&
        gh.data?.probeError !== "rateLimited"),
  );

  // "repo • branch" in the OS title bar (and Alt-Tab) while a repo is open. No
  // cleanup here: a branch switch updates the title in one pass instead of
  // flashing through the bare base title (the cleanup used to run on every
  // dep change, racing the async setTitle).
  useEffect(() => {
    if (detailOnly) return;
    const display = alias ?? repoName;
    if (!display) return;
    const title = headLabel ? `${display} • ${headLabel}` : display;
    getCurrentWindow()
      .setTitle(`${title} — ${APP_TITLE}`)
      .catch(() => undefined);
  }, [repoName, alias, headLabel, detailOnly]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the handoff depends only on a committed sidebar transition.
  useLayoutEffect(() => {
    if (refocusToggleRef.current === null) return;
    const matched = refocusToggleRef.current === sidebarCollapsed;
    refocusToggleRef.current = null;
    if (!matched) return;
    // One frame, inside the commit that rendered the new mode's toggle: a Base
    // UI menu returns focus to its (now unmounted) trigger as it closes and
    // would otherwise win.
    handoffRef.current = true;
    requestAnimationFrame(() => {
      handoffRef.current = false;
      if (sidebarCollapsed) sidebarFlyout.focusTrigger();
      else sidebarToggleRef.current?.focus();
    });
  }, [sidebarCollapsed]);

  // Reset to the bare title only when the repo view unmounts (repo closed).
  useEffect(() => {
    return () => {
      getCurrentWindow()
        .setTitle(APP_TITLE)
        .catch(() => undefined);
    };
  }, []);

  if (!repoPath) return null;

  const secondaryTabs = secondaryTabRows(aiEnabled, bindings).filter(
    (row) => row.tab !== "tasks" || taskAvailable,
  );
  const sidebarSpecs = {
    changes: [t("File tree"), TreeStructureIcon],
    history: [t("History"), GitCommitIcon],
    compare: [t("Compare"), GitBranchIcon],
    pulls: [t("Merge requests"), GitPullRequestIcon],
    issues: [t("Issues"), CircleDashedIcon],
    discussions: [t("Discussions"), ChatCircleIcon],
    actions: [t("Actions"), PlayIcon],
    findings: [t("Findings"), ShieldCheckIcon],
    tags: [t("Tags"), TagIcon],
    "code-todos": [t("Code TODOs"), ListBulletsIcon],
    tasks: [t("Tasks"), ListChecksIcon],
    agent: [t("Agent"), RobotIcon],
    // Full-panel routes have no left list; these labels are never shown.
    worktrees: [t("Worktrees"), GitBranchIcon],
    projects: [t("Projects"), ListChecksIcon],
    insights: [t("Insights"), ListChecksIcon],
    extensions: [t("Extensions"), PuzzlePieceIcon],
    terminal: [t("Terminal"), TerminalIcon],
  } as const;
  const [sidebarLabel, sidebarIcon] = sidebarSpecs[repoTab];
  // Tooltip = the action with its effective shortcut appended, e.g. "Collapse
  // sidebar (Ctrl+Shift+B)"; unbound leaves the bare label. `aria-keyshortcuts`
  // carries the chord on the ARIA channel so it stays out of the button's name.
  const sidebarToggleLabel = sidebarCollapsed
    ? "Expand sidebar"
    : "Collapse sidebar";
  const sidebarToggleTitle =
    sidebarBinding === null
      ? sidebarToggleLabel
      : `${sidebarToggleLabel} (${formatBinding(sidebarBinding)})`;
  // Keep the switch with its panel, on the same rail even when collapsed.
  function sidebarToggleButton(className: string) {
    return (
      <button
        ref={sidebarToggleRef}
        type="button"
        aria-label={sidebarToggleLabel}
        aria-expanded={!sidebarCollapsed}
        aria-controls={sidebarPanelsId}
        aria-keyshortcuts={
          sidebarBinding === null
            ? undefined
            : bindingToAriaKeyshortcuts(sidebarBinding)
        }
        title={sidebarToggleTitle}
        onClick={toggleSidebar}
        className={className}
      >
        <SidebarSimpleIcon className="size-4" />
      </button>
    );
  }
  // Panel activity for the ASIDE's tabs: a collapsed sidebar draws none of them
  // (and a hidden <Activity> already holds no query observers), so the
  // polls and scans (line counts, runs, findings, the TODO git-grep) stand down
  // with the panel that would show them. The main pane keeps its own condition:
  // its detail view is what the user is looking at while the sidebar is closed.
  function sidebarTabActive(tab: RepoTab): boolean {
    return (
      repoTab === tab && (!sidebarCollapsed || sidebarFlyout.open === "tree")
    );
  }
  // One source for panel visibility: ChangesPanel gates its line-count poll on
  // the same flag that shows the panel, so the two can't drift apart.
  const changesActive = sidebarTabActive("changes");

  const workspace = () => (
    <>
      {!detailOnly && (
        <RepositoryMenu repoPath={repoPath}>
          {(repositoryActions) => (
            <RepoWorkbenchTabs
              repositoryActions={repositoryActions}
              renderHeader={(tools, navigation) => (
                <RepoHeader
                  repoPath={repoPath}
                  titlebarHost={titlebarHost}
                  tools={tools}
                  chatAction={
                    aiEnabled && (
                      <WorkspaceChatToggle
                        open={repoTab === "agent"}
                        label={t("AI Chat")}
                        title={t("AI Chat")}
                        onToggle={() =>
                          changeTab(
                            repoTab === "agent"
                              ? chatOrigin?.repoPath === repoPath
                                ? chatOrigin.tab
                                : "changes"
                              : "agent",
                          )
                        }
                      />
                    )
                  }
                  navigation={
                    <>
                      {navigation}
                      <UserModeActionSlot
                        surface="repo"
                        contextKey={repoPath}
                        active={
                          !detailOnly && !actionsOnly && !detachedReviewDocument
                        }
                      />
                      {worktreeSnapshot && (
                        <RepoKeywordSearch
                          key={repoSearchKey(worktreeSnapshot)}
                          searchRef={worktreeGlobalFind}
                          snapshot={worktreeSnapshot}
                          enabled={repoTab === "changes" && !status.isError}
                          contentRef={worktreeSearchRef}
                          onNavigate={(match) => {
                            const entry = worktreeEntry(
                              worktreeSnapshot,
                              match,
                            );
                            if (match.source === "unchanged") {
                              pickPreview(match.path);
                            } else if (entry) {
                              setFilePreview(null);
                              useUiStore.getState().selectFile({
                                path: match.path,
                                staged: match.staged === true,
                                untracked:
                                  entry.unstaged === "untracked" &&
                                  !match.staged,
                              });
                            }
                          }}
                        />
                      )}
                    </>
                  }
                />
              )}
              repoPath={repoPath}
              tab={repoTab}
              tools={secondaryTabs}
              showAutomation={aiEnabled}
              showExtensions={
                hasExtensions ||
                (repoTab === "extensions" && extensionVerifying)
              }
              showTerminal={
                terminalEnabled ||
                (repoTab === "terminal" && terminalStatus === "loading")
              }
              taskRunning={taskRunning}
              onSelect={(tab) => {
                changeTab(tab);
              }}
            />
          )}
        </RepositoryMenu>
      )}
      <OpRecoveryBanner repoPath={repoPath} />
      <WorktreeRemovalBanner repoPath={repoPath} />
      <PublishPendingBanner repoPath={repoPath} />
      <PrCreateBanner repoPath={repoPath} />
      {/* Outside every TabPanel: a hidden tab's <Activity> pauses effects, and
          the log must follow HEAD for readers on whichever tab is shown. */}
      <StatusLogSync key={repoPath} repoPath={repoPath} />
      {!detailOnly &&
        !actionsOnly &&
        !listOnly &&
        (repoTab === "changes" ||
          repoTab === "history" ||
          repoTab === "worktrees") && (
          <PassiveExtensionShelf
            key={JSON.stringify([repoPath, repoTab])}
            slot={
              repoTab === "changes"
                ? "repo.changes"
                : repoTab === "history"
                  ? "repo.history"
                  : "repo.worktrees"
            }
            dashboards={extensions.passiveDashboards}
          />
        )}
      <div
        ref={splitRef}
        className="repo-workbench-split flex min-h-0 flex-1"
        data-repo-tab={repoTab}
      >
        <aside
          ref={sidebarRef}
          data-repository-split-rail={canResize ? "" : undefined}
          style={canResize ? { width: sidebarWidth } : undefined}
          className={cn(
            "relative shrink-0 flex-col",
            repoTab === "history" && "min-h-0",
            !detailOnly && "ge-repo-list-pane",
            detailOnly || fullPanel ? "hidden" : "flex",
            listOnly
              ? "w-full"
              : sidebarCollapsed
                ? "ge-sidebar-docked"
                : "w-[clamp(288px,32vw,384px)]",
          )}
        >
          {hasSidebar && !sidebarCollapsed && repoTab !== "changes" && (
            <div
              className={cn(
                "ge-repo-list-toolbar flex shrink-0 items-center px-1",
                sidebarCollapsed ? "justify-center" : "justify-end",
              )}
            >
              {sidebarToggleButton(
                "rounded-md p-1.5 text-muted-foreground hover:bg-accent",
              )}
            </div>
          )}
          {hasSidebar && sidebarCollapsed && (
            <RailFlyoutTrigger
              controller={sidebarFlyout}
              label={sidebarToggleLabel}
              title={sidebarToggleTitle}
              controls={sidebarPanelsId}
              keyshortcuts={
                sidebarBinding === null
                  ? undefined
                  : bindingToAriaKeyshortcuts(sidebarBinding)
              }
              onExpand={toggleSidebar}
              buttonRef={sidebarToggleRef}
            />
          )}
          <RailFlyoutLayer
            id={sidebarPanelsId}
            kind="tree"
            collapsed={hasSidebar && sidebarCollapsed}
            controller={sidebarFlyout}
            width={Math.max(sidebarWidth, 320)}
          >
            {hasSidebar && sidebarCollapsed && (
              <RailFlyoutHeading
                title={sidebarLabel}
                icon={sidebarIcon}
                actions={
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label={t("Pin sidebar")}
                    title={t("Pin sidebar")}
                    onClick={toggleSidebar}
                  >
                    <PushPinIcon aria-hidden />
                  </Button>
                }
              />
            )}
            <TabPanel active={changesActive}>
              <ChangesPanel
                repoPath={repoPath}
                active={changesActive}
                toolbarEnd={
                  hasSidebar && !sidebarCollapsed && repoTab === "changes"
                    ? sidebarToggleButton(
                        "ml-auto inline-grid size-6 shrink-0 place-items-center rounded-sm text-muted-foreground hover:bg-accent focus-visible:ring-1 focus-visible:ring-ring",
                      )
                    : undefined
                }
                onFollowHighlight={setFollowHighlight}
                onBrowseRows={updateBrowseRows}
                previewPath={previewPath}
                onPreview={pickPreview}
                openedFiles={openedModel}
                showOpenedFiles
              />
            </TabPanel>
            <TabPanel active={sidebarTabActive("history")}>
              <HistoryPanel repoPath={repoPath} />
            </TabPanel>
            <TabPanel active={sidebarTabActive("compare")}>
              <ComparePanel repoPath={repoPath} />
            </TabPanel>
            <TabPanel
              active={
                !detailOnly && (pullListOnly || sidebarTabActive("pulls"))
              }
            >
              <PullRequestsPanel repoPath={repoPath} listOnly={pullListOnly} />
            </TabPanel>
            <TabPanel active={sidebarTabActive("issues")}>
              <IssuesPanel repoPath={repoPath} />
            </TabPanel>
            <TabPanel active={false}>
              {/* The board fills the content pane, so this tab has no list of
                  its own here — say so rather than leaving a blank column, and
                  name the control that hands the board this width. The toggle's
                  own title string is reused, so the chord is the user's live
                  binding (and absent when they've cleared it). */}
              <p className="px-3 py-4 text-xs text-muted-foreground">
                The project board fills the pane on the right.{" "}
                <span className="font-medium">{sidebarToggleTitle}</span> hands
                it this width too.
              </p>
            </TabPanel>
            <TabPanel active={sidebarTabActive("discussions")}>
              <DiscussionsPanel repoPath={repoPath} />
            </TabPanel>
            <TabPanel active={sidebarTabActive("actions")}>
              <ActionsPanel
                repoPath={repoPath}
                active={sidebarTabActive("actions")}
              />
            </TabPanel>
            <TabPanel active={sidebarTabActive("findings")}>
              <FindingsPanel
                repoPath={repoPath}
                active={sidebarTabActive("findings")}
              />
            </TabPanel>
            <TabPanel active={tagListOnly || sidebarTabActive("tags")}>
              <TagsPanel repoPath={repoPath} listOnly={tagListOnly} />
            </TabPanel>
            <TabPanel active={sidebarTabActive("insights")}>
              <InsightsPanel
                repoPath={repoPath}
                active={sidebarTabActive("insights")}
              />
            </TabPanel>
            <TabPanel active={sidebarTabActive("code-todos")}>
              <CodeTodosPanel
                repoPath={repoPath}
                active={sidebarTabActive("code-todos")}
              />
            </TabPanel>
            <TabPanel active={sidebarTabActive("tasks")}>
              {tasksBuiltin && <TasksPanel />}
              {languageTasks && (
                <PolyglotToolsRail
                  repoPath={repoPath}
                  active={repoTab === "tasks"}
                />
              )}
              {projectBuiltin && (
                <ProjectToolsRail
                  repoPath={repoPath}
                  active={repoTab === "tasks"}
                />
              )}
            </TabPanel>
            {aiEnabled && (
              <TabPanel active={sidebarTabActive("agent")}>
                {agentSeen && (
                  <Suspense
                    fallback={
                      <LazyPanelFallback
                        name="agent sessions"
                        className="min-h-0 flex-1 gap-1.5"
                        rows={[
                          "h-7 w-20",
                          "h-8 w-full",
                          "h-14 w-full",
                          "h-14 w-full",
                          "h-14 w-full",
                        ]}
                      />
                    }
                  >
                    <SessionList repoPath={repoPath} />
                  </Suspense>
                )}
              </TabPanel>
            )}
            <div
              hidden={repoTab !== "changes" || detailOnly || fullPanel}
              className="shrink-0"
            >
              <TabPanel active={changesActive}>
                <CommitBox repoPath={repoPath} resizable />
              </TabPanel>
            </div>
          </RailFlyoutLayer>
          {canResize && maxSidebar > minSidebar && (
            <ResizeSeparator
              label={t("Resize repository sidebar")}
              value={sidebarWidth}
              min={minSidebar}
              max={maxSidebar}
              step={8}
              controls={sidebarPanelsId}
              className="-right-1 gd-resize-separator--quiet"
              onValueChange={setSidebarWidth}
            />
          )}
        </aside>
        {/* History, Worktrees and Extensions own their inner scroll regions.
            Bound the flex child to the split's available height. */}
        <main
          ref={repoMotionContent}
          className={cn(
            "min-w-0 flex-1",
            !detailOnly && !fullPanel && "ge-repo-detail-pane",
            (repoTab === "history" ||
              (!detailOnly &&
                (repoTab === "worktrees" ||
                  repoTab === "extensions" ||
                  repoTab === "terminal"))) &&
              "flex min-h-0 flex-col",
            listOnly && "hidden",
          )}
        >
          <TabPanel
            active={repoTab === "extensions" && !detailOnly && !actionsOnly}
          >
            <ExtensionDashboardPanel
              key={repoPath}
              dashboards={extensions.dashboards}
              verifying={extensionVerifying}
              hostRegistry={
                extensions.registry.isSuccess && !extensions.registry.isFetching
                  ? extensions.registry.data
                  : undefined
              }
              hostSnapshot={
                repoPath &&
                repoTab === "extensions" &&
                !detailOnly &&
                !actionsOnly &&
                status.isSuccess &&
                !status.isPlaceholderData &&
                !status.isFetching
                  ? repoStatusProjection(repoPath, status.data)
                  : undefined
              }
              actionContext={
                repoPath && !detailOnly && !actionsOnly
                  ? { kind: "repo", repoPath, navigate: changeTab }
                  : undefined
              }
              selection={{
                key:
                  dashboardSelection?.repo === repoPath
                    ? dashboardSelection.key
                    : null,
                onSelect: (key) => {
                  if (repoPath) setDashboardSelection({ repo: repoPath, key });
                },
              }}
            />
          </TabPanel>
          <TabPanel active={repoTab === "terminal" && terminalEnabled}>
            {repoTab === "terminal" && terminalEnabled && (
              <Suspense
                fallback={
                  <LazyPanelFallback name="terminal" className="flex-1" />
                }
              >
                <WorkspaceTerminal
                  key={repoPath}
                  checkout={repoPath}
                  onOpenTasks={
                    taskAvailable ? () => changeTab("tasks") : undefined
                  }
                  taskOutput={
                    projectBuiltin || languageTasks ? (
                      <>
                        <ProjectTaskRunOutput />
                        <PolyglotRunOutput />
                        <p className="px-3 py-2 text-xs text-muted-foreground">
                          {t(
                            "Project task output uses the existing Task Runner. Use Project tasks to run or select tasks.",
                          )}
                        </p>
                      </>
                    ) : undefined
                  }
                />
              </Suspense>
            )}
          </TabPanel>
          <TabPanel active={repoTab === "worktrees" && !detailOnly}>
            <RepoWorktreesPage key={repoPath} repoPath={repoPath} />
          </TabPanel>
          <TabPanel active={repoTab === "changes"}>
            {/* The reveal lands ~300 ms after the fallback commits (react-dom's
                fallback throttle), so the fallback must equal DiffViewer's
                settled empty state or first open lands in two steps. */}
            <DefinitionSourceOpenContext.Provider value={definitionOpening}>
              <RepoGlobalFindContext
                value={(seed) =>
                  worktreeGlobalFind.current?.show(seed) ?? false
                }
              >
                <div ref={worktreeSearchRef} className="h-full min-h-0 min-w-0">
                  <Suspense
                    fallback={<DiffRestingFallback repoPath={repoPath} />}
                  >
                    <DiffViewer
                      repoPath={repoPath}
                      followHighlight={followHighlight}
                      browsingRows={
                        browseRows?.repoPath === repoPath
                          ? browseRows.rows
                          : null
                      }
                      previewPath={previewPath}
                      onClosePreview={() => {
                        if (!previewPath) return false;
                        closeOpened(previewPath);
                        return true;
                      }}
                    />
                  </Suspense>
                </div>
              </RepoGlobalFindContext>
            </DefinitionSourceOpenContext.Provider>
          </TabPanel>
          <TabPanel active={repoTab === "history"}>
            {deferredCommitHash ? (
              <HistoryWorkspaceDetail
                repoPath={repoPath}
                hash={deferredCommitHash}
                currentHash={selectedCommitHash}
                changes={historyChanges}
                onChange={setHistoryChanges}
              />
            ) : (
              <DiffPlaceholder
                icon={GitCommitIcon}
                message="Select a commit to see its changes"
              />
            )}
          </TabPanel>
          <TabPanel active={repoTab === "compare"}>
            {deferredCompareCommitHash ? (
              <CommitDetailView
                repoPath={repoPath}
                hash={deferredCompareCommitHash}
              />
            ) : compareBranch &&
              currentName &&
              compareBranch !== currentName ? (
              <BranchDiffView
                repoPath={repoPath}
                base={compareBranch}
                compare={currentName}
              />
            ) : (
              <DiffPlaceholder
                icon={GitBranchIcon}
                message="Pick a branch to compare against"
              />
            )}
          </TabPanel>
          <TabPanel active={repoTab === "pulls" && !listOnly}>
            {deferredPr?.kind === "remote" && embedsRemotePr ? (
              <RemotePrView
                repoPath={repoPath}
                number={Number(deferredPr.id)}
                windowTitleSuffix={detailOnly ? APP_TITLE : undefined}
                detachedReviewDocument={detailOnly && detachedReviewDocument}
                titlebarHost={detailOnly ? titlebarHost : undefined}
                reviewChatHost={
                  detailOnly && detachedReviewDocument
                    ? reviewChatHost
                    : undefined
                }
              />
            ) : deferredPr?.kind === "local" ? (
              <LocalPrView repoPath={repoPath} id={deferredPr.id} />
            ) : (
              <DiffPlaceholder
                icon={GitPullRequestIcon}
                message="Select a pull request"
              />
            )}
          </TabPanel>
          <TabPanel active={repoTab === "issues"}>
            {deferredIssue?.kind === "remote" ? (
              <RemoteIssueView
                repoPath={repoPath}
                number={Number(deferredIssue.id)}
              />
            ) : deferredIssue?.kind === "local" ? (
              <LocalIssueView repoPath={repoPath} id={deferredIssue.id} />
            ) : deferredIssue?.kind === "jira" ? (
              <JiraIssueView repoPath={repoPath} issueKey={deferredIssue.id} />
            ) : (
              <DiffPlaceholder
                icon={CircleDashedIcon}
                message="Select an issue"
              />
            )}
          </TabPanel>
          {/* The board IS the surface — it needs the content pane's width for a
              row of 300px columns, so unlike the list/detail tabs it has no
              sidebar half (the aside says so). Gated on the tab being the
              visible one as a backstop for owner-wide reads (a hidden
              <Activity> panel already holds no query observers). */}
          <TabPanel active={repoTab === "projects"}>
            <ProjectsBoardPanel
              repoPath={repoPath}
              active={repoTab === "projects"}
            />
          </TabPanel>
          <TabPanel active={repoTab === "discussions"}>
            {deferredDiscussion ? (
              <DiscussionView
                repoPath={repoPath}
                number={deferredDiscussion.number}
              />
            ) : (
              <DiffPlaceholder
                icon={ChatCircleIcon}
                message="Select a discussion"
              />
            )}
          </TabPanel>
          <TabPanel active={repoTab === "actions"}>
            {runId !== null ? (
              <RunSlots
                key={repoPath}
                runId={runId}
                liveRunId={selectedRunId}
                visible={repoTab === "actions"}
                renderRun={(id) => (
                  <RunDetailView
                    repoPath={repoPath}
                    runId={id}
                    active={repoTab === "actions"}
                  />
                )}
              />
            ) : (
              <DiffPlaceholder
                icon={PlayIcon}
                message="Select a workflow run"
              />
            )}
          </TabPanel>
          <TabPanel active={repoTab === "findings"}>
            {selectedFinding ? (
              <FindingDetailView
                key={findingKey(selectedFinding)}
                repoPath={repoPath}
                active={repoTab === "findings"}
              />
            ) : (
              <DiffPlaceholder
                icon={ShieldCheckIcon}
                message="Select a finding"
              />
            )}
          </TabPanel>
          <TabPanel active={repoTab === "tags" && !tagListOnly}>
            {deferredTag ? (
              <TagDetailView repoPath={repoPath} tag={deferredTag.tag} />
            ) : (
              <DiffPlaceholder icon={TagIcon} message="Select a tag" />
            )}
          </TabPanel>
          <TabPanel active={repoTab === "code-todos"}>
            {deferredTodo ? (
              <CodeTodoDetailView
                repoPath={repoPath}
                path={deferredTodo.path}
                line={deferredTodo.line}
                marker={deferredTodo.marker}
                text={deferredTodo.text}
              />
            ) : (
              <DiffPlaceholder icon={ListChecksIcon} message="Select a TODO" />
            )}
          </TabPanel>
          <TabPanel active={repoTab === "tasks"}>
            <div className="flex h-full min-h-0 flex-col">
              <ProjectTaskRunOutput />
              <PolyglotRunOutput />
              <div className="min-h-0 flex-1">
                <TaskRunView />
              </div>
            </div>
          </TabPanel>
          <TabPanel active={repoTab === "insights"}>
            {insightsSeen && (
              <Suspense
                fallback={
                  <LazyPanelFallback
                    name="insights"
                    className="grid auto-rows-min grid-cols-1 gap-4 overflow-hidden p-4 xl:grid-cols-2"
                    rows={[
                      "h-6 w-24 xl:col-span-2",
                      "h-52 w-full",
                      "h-52 w-full",
                      "h-52 w-full xl:col-span-2",
                    ]}
                  />
                }
              >
                <InsightsBoard
                  repoPath={repoPath}
                  active={repoTab === "insights"}
                />
              </Suspense>
            )}
          </TabPanel>
          {aiEnabled && (
            <TabPanel active={repoTab === "agent"}>
              {agentSeen && (
                <Suspense
                  fallback={
                    <LazyPanelFallback
                      name="the agent session"
                      className="gap-3 p-3"
                      rows={["h-7 w-40", "h-24 w-full", "h-40 w-full"]}
                    />
                  }
                >
                  <SessionView
                    repoPath={repoPath}
                    repoOrigin={
                      chatOrigin?.repoPath === repoPath
                        ? chatOrigin.tab
                        : undefined
                    }
                  />
                </Suspense>
              )}
            </TabPanel>
          )}
        </main>
      </div>
    </>
  );

  return (
    <div
      className={
        actionsOnly
          ? "contents"
          : cn("flex min-h-0 flex-1 flex-col", !detailOnly && "repo-workbench")
      }
    >
      {!actionsOnly && (
        <ProjectToolsProvider
          repoPath={repoPath}
          active={
            !detailOnly &&
            (repoTab === "changes" ||
              repoTab === "tasks" ||
              (repoTab === "terminal" && terminalEnabled))
          }
          onRunStarted={() => {
            if (repoTab !== "terminal") setRepoTab("tasks");
          }}
        >
          <PolyglotToolsProvider
            repoPath={repoPath}
            active={
              !detailOnly &&
              (repoTab === "changes" ||
                repoTab === "tasks" ||
                (repoTab === "terminal" && terminalEnabled))
            }
            onRunStarted={() => {
              if (repoTab !== "terminal") setRepoTab("tasks");
            }}
          >
            {workspace()}
          </PolyglotToolsProvider>
        </ProjectToolsProvider>
      )}
      {/* Palette "Blame file…": pick a tracked file, then blame its worktree
          contents (no rev — "blame this file as it is now"). */}
      <BlameFilePickerDialog
        repoPath={repoPath}
        open={blamePickerOpen}
        onOpenChange={setBlamePickerOpen}
        onPick={setBlamePath}
      />
      {blamePath && (
        <BlameDialog
          repoPath={repoPath}
          path={blamePath}
          open
          onOpenChange={(o) => {
            if (!o) setBlamePath(null);
          }}
        />
      )}
      {/* Hoisted: its success handler navigates to the Pulls tab, so a
          panel-hosted instance would conceal with the tab that launched it
          mid-close and not finish closing until that tab is next shown. One
          instance here serves every opener. */}
      <CreateLocalPrDialog
        repoPath={repoPath}
        defaultHead={localPrCreate?.defaultHead}
        defaultBase={localPrCreate?.defaultBase}
        open={localPrCreate !== null}
        onOpenChange={(o) => {
          if (!o) closeLocalPrCreate();
        }}
      />
      {/* Hoisted: the commit path that outlives the inline box. A collapsed
          sidebar hides the aside's panels, so CommitBox's <Activity> tears down
          its effects and its `commit` hotkey with them. */}
      <CommitDialog repoPath={repoPath} />
      {/* Palette "Run a task…" picker + the shared run-confirmation dialog.
          Hoisted here so both are reachable from any tab. */}
      <RunTaskPicker
        open={tasksBuiltin && runTaskPickerOpen}
        onOpenChange={setRunTaskPickerOpen}
      />
      <TaskRunConfirm />
    </div>
  );
}
