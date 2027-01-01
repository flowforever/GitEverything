import type { UiState } from "./ui";
import {
  focusedRepositoryDocument,
  focusedRepositorySource,
  focusedWorkDocument,
  repositoryDocumentId,
  workDocumentTabs,
} from "./work-documents";

/** Per-window visit history, independent of repository/file navigation. */
export interface WorkspaceTabHistory {
  entries: readonly string[];
  index: number;
}

export const EMPTY_WORKSPACE_TAB_HISTORY: WorkspaceTabHistory = {
  entries: [],
  index: -1,
};
const CAP = 50;

export function currentWorkspaceTab(state: UiState): string | null {
  if (state.view === "explore") return null;
  const source = focusedRepositorySource(state);
  if (source) return repositoryDocumentId(source);
  if (
    state.view === "settings" ||
    state.view === "help" ||
    state.view === "all-worktrees"
  )
    return state.view;
  if (state.view === "mywork") return "home";
  if (state.view === "welcome") return "repositories";
  return focusedWorkDocument(state) ?? focusedRepositoryDocument(state);
}

export function workspaceTabIds(state: UiState): string[] {
  return [
    "home",
    "repositories",
    ...workDocumentTabs(state.workDocuments).map((tab) => tab.id),
    ...(state.settingsTabOpen ? ["settings"] : []),
    ...(state.helpTabOpen ? ["help"] : []),
    ...(state.allWorktreesTabOpen ? ["all-worktrees"] : []),
  ];
}

/** Closed tabs disappear from both directions; adjacent duplicates collapse. */
function prune(
  history: WorkspaceTabHistory,
  state: UiState,
): WorkspaceTabHistory {
  const open = new Set(workspaceTabIds(state));
  const entries: string[] = [];
  let index = -1;
  for (const [i, id] of history.entries.entries()) {
    if (!open.has(id)) continue;
    if (entries.at(-1) !== id) entries.push(id);
    if (i <= history.index) index = entries.length - 1;
  }
  return entries.length === history.entries.length && index === history.index
    ? history
    : { entries, index };
}

export interface WorkspaceTabReplay {
  history: WorkspaceTabHistory;
  index: number;
  id: string;
}

/** Observe actual selected tabs, never a keyboard request or inner file change. */
export function recordWorkspaceTab(
  state: UiState,
  replay?: WorkspaceTabReplay,
  prev?: UiState,
): WorkspaceTabHistory {
  const history = state.workspaceTabHistory;
  const active = currentWorkspaceTab(state);
  const next = prune(history, state);
  if (!active || !workspaceTabIds(state).includes(active)) return next;
  if (replay?.history === history && replay.id === active) {
    return prune({ ...history, index: replay.index }, state);
  }
  // Source snapshots overlay an existing MR/Repo. Request-time epoch bumps
  // retire their focus BEFORE the real new location lands. Do not invent a visit
  // to the underlying MR while a guarded/async navigation is still settling.
  const source = state.repositorySourceFocus;
  if (
    prev &&
    source &&
    source.id === next.entries[next.index] &&
    source.epoch !== state.interactionEpoch &&
    source === prev.repositorySourceFocus &&
    state.view === prev.view &&
    state.repoPath === prev.repoPath &&
    state.repoTab === prev.repoTab &&
    state.selectedPr === prev.selectedPr &&
    state.workDocuments.activeId === prev.workDocuments.activeId
  )
    return next;
  if (next.entries[next.index] === active) return next;
  const entries = [...next.entries.slice(0, next.index + 1), active].slice(
    -CAP,
  );
  return { entries, index: entries.length - 1 };
}

export function workspaceHistoryTarget(
  state: UiState,
  direction: -1 | 1,
): WorkspaceTabReplay | null {
  const history = state.workspaceTabHistory;
  if (currentWorkspaceTab(state) !== history.entries[history.index])
    return null;
  const open = new Set(workspaceTabIds(state));
  for (
    let index = history.index + direction;
    index >= 0 && index < history.entries.length;
    index += direction
  ) {
    const id = history.entries[index];
    if (id !== history.entries[history.index] && open.has(id))
      return { history, index, id };
  }
  return null;
}
