import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useEffectEvent, useLayoutEffect, useSyncExternalStore } from "react";
import { type RepoTab, useUiStore } from "@/lib/stores/ui";
import { type ExtensionState, extensionKey, listExtensions } from "./api";
import {
  contributionKey,
  deriveContributions,
  type RegisteredDashboard,
} from "./registry";
import {
  type RepoViewRoute,
  repoRoute,
  validStructuredView,
} from "./structured-view";

// This projects existing manifest-declared, top-level enabled Repo buttons.
// It is not a new command registry, executable callback, or keyboard binding.
const destinations = {
  "repo.changes": { tab: "changes", title: "Repository Changes" },
  "repo.history": { tab: "history", title: "Repository History" },
  "repo.worktrees": { tab: "worktrees", title: "Repository Worktrees" },
} as const;
type Target = (typeof destinations)[RepoViewRoute]["tab"];
type Scope = {
  repo: string;
  tab: RepoTab;
  documentId: string | null;
  sourceFocus: { id: string; epoch: number } | null;
  hidden: readonly RepoTab[];
};
export interface RepositoryRouteEntry {
  readonly key: string;
  readonly contribution: string;
  readonly nodeId: string;
  readonly title: string;
  readonly owner: string;
  readonly pluginId: string;
  readonly route: RepoViewRoute;
  readonly destination: string;
}
interface Owner {
  repo: string;
  dashboards: readonly RegisteredDashboard[];
  client: QueryClient;
  navigate: (tab: Target) => void;
}
interface Registration {
  owner: Owner;
  scope: Scope;
  entries: readonly RepositoryRouteEntry[];
  busy: boolean;
}
const owners = new Set<Owner>();
const listeners = new Set<() => void>();
const EMPTY: readonly RepositoryRouteEntry[] = [];
let current: Registration | null = null;
function scopeFor(repo: string): Scope | null {
  const ui = useUiStore.getState();
  return ui.view === "repo" && ui.repoPath === repo
    ? {
        repo,
        tab: ui.repoTab,
        documentId: ui.workDocuments.activeId,
        sourceFocus: ui.repositorySourceFocus
          ? { ...ui.repositorySourceFocus }
          : null,
        hidden: [...ui.navHiddenTabs].sort(),
      }
    : null;
}
function scopeKey(scope: Scope | null) {
  return JSON.stringify(scope);
}
function entriesFor(owner: Owner, scope: Scope) {
  const entries: RepositoryRouteEntry[] = [];
  for (const dashboard of owner.dashboards) {
    const view = dashboard.view;
    if (!validStructuredView(view) || view.location !== "repo.tab") continue;
    const contribution = contributionKey(dashboard.identity);
    for (const node of view.nodes) {
      if (
        node.type !== "button" ||
        node.enabled !== true ||
        !repoRoute(node.commandId)
      )
        continue;
      const destination = destinations[node.commandId];
      if (scope.hidden.includes(destination.tab)) continue;
      const entry: RepositoryRouteEntry = Object.freeze({
        key: JSON.stringify([contribution, node.id, node.commandId]),
        contribution,
        nodeId: node.id,
        title: node.label,
        owner: dashboard.owner.displayName,
        pluginId: dashboard.identity.pluginId,
        route: node.commandId,
        destination: destination.title,
      });
      if (cached(owner, entry)) entries.push(entry);
    }
  }
  // An ambiguous duplicate cannot present or dispatch either owner.
  return new Set(entries.map((entry) => entry.key)).size === entries.length
    ? Object.freeze(entries)
    : EMPTY;
}
function refresh() {
  current = null;
  if (owners.size === 1) {
    const owner = [...owners][0]!;
    const scope = scopeFor(owner.repo);
    if (scope)
      current = {
        owner,
        scope,
        entries: entriesFor(owner, scope),
        busy: false,
      };
  }
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function snapshot() {
  return current?.entries ?? EMPTY;
}
export function useRepositoryRoutePaletteEntries() {
  return useSyncExternalStore(subscribe, snapshot);
}
function matching(
  state: ExtensionState | undefined,
  entry: RepositoryRouteEntry,
) {
  return deriveContributions(state).dashboards.some(
    (dashboard) =>
      contributionKey(dashboard.identity) === entry.contribution &&
      dashboard.identity.pluginId === entry.pluginId &&
      dashboard.owner.displayName === entry.owner &&
      dashboard.view.kind === "structured" &&
      dashboard.view.location === "repo.tab" &&
      dashboard.view.nodes.some(
        (node) =>
          node.type === "button" &&
          node.id === entry.nodeId &&
          node.label === entry.title &&
          node.commandId === entry.route &&
          node.enabled === true,
      ),
  );
}
function cached(owner: Owner, entry: RepositoryRouteEntry) {
  const state = owner.client.getQueryState<ExtensionState>(extensionKey);
  return (
    state?.status === "success" &&
    state.fetchStatus === "idle" &&
    !state.isInvalidated &&
    matching(state.data, entry)
  );
}
/** One explicit row activation, then a fresh native registry read. Any owner,
 * checkout, tab, document, registry, or row-lifetime change denies dispatch.
 * No replay and no executable or plugin data crosses the boundary. */
export async function dispatchRepositoryRouteEntry(
  entry: RepositoryRouteEntry,
) {
  const registration = current;
  if (
    !registration ||
    registration.busy ||
    !registration.entries.includes(entry) ||
    !repoRoute(entry.route) ||
    scopeKey(scopeFor(registration.owner.repo)) !==
      scopeKey(registration.scope) ||
    !cached(registration.owner, entry)
  )
    return false;
  registration.busy = true;
  try {
    const fresh = await listExtensions();
    if (
      current !== registration ||
      !registration.entries.includes(entry) ||
      scopeKey(scopeFor(registration.owner.repo)) !==
        scopeKey(registration.scope) ||
      !cached(registration.owner, entry) ||
      !matching(fresh, entry)
    )
      return false;
    registration.owner.navigate(destinations[entry.route].tab);
    return true;
  } catch {
    return false;
  } finally {
    registration.busy = false;
    // Consume the exact selected row even if its destination was already open.
    if (current === registration) refresh();
  }
}
/** Only the mounted owning Repo surface can register. Native Activity removes
 * layout effects while hidden. Even A→B→A transitions synchronously retire
 * prior row objects, including the deferred palette-close invocation. */
export function useRepositoryRoutePalette({
  repo,
  enabled,
  dashboards,
  navigate,
}: {
  repo: string | null;
  enabled: boolean;
  dashboards: readonly RegisteredDashboard[];
  navigate: (tab: Target) => void;
}) {
  const client = useQueryClient();
  const navigateCurrent = useEffectEvent(navigate);
  useLayoutEffect(() => {
    if (!enabled || !repo) return;
    const owner: Owner = {
      repo,
      dashboards,
      client,
      navigate: navigateCurrent,
    };
    owners.add(owner);
    refresh();
    let previous = scopeKey(scopeFor(repo));
    const stop = useUiStore.subscribe(() => {
      const next = scopeKey(scopeFor(repo));
      if (next !== previous) {
        previous = next;
        refresh();
      }
    });
    const stopCache = client.getQueryCache().subscribe((event) => {
      if (
        (event.type === "updated" ||
          event.type === "added" ||
          event.type === "removed") &&
        event.query.queryKey.length === extensionKey.length &&
        extensionKey.every(
          (part, index) => event.query.queryKey[index] === part,
        )
      )
        refresh();
    });
    return () => {
      stopCache();
      stop();
      owners.delete(owner);
      refresh();
    };
  }, [enabled, repo, dashboards, client]);
}
