import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { WorkCategory, WorkQueueId } from "@/lib/git/types/gitlab-work";
import { useT } from "@/lib/i18n/runtime";
import { useUiStore } from "@/lib/stores/ui";
import { type ExtensionState, extensionKey, listExtensions } from "./api";
import {
  contributionKey,
  deriveContributions,
  type RegisteredDashboard,
} from "./registry";
import { StructuredViewContent } from "./StructuredViewContent";
import {
  repoRoute,
  type ViewButton,
  validStructuredView,
  workRoute,
} from "./structured-view";

type RepoTarget = "changes" | "history" | "worktrees";
export type StructuredHostContext =
  | { kind: "repo"; repoPath: string; navigate: (tab: RepoTarget) => void }
  | {
      kind: "myWork";
      queue: WorkQueueId;
      navigate: (queue: WorkCategory) => void;
    };

function matchesContext(
  context: StructuredHostContext,
  ui = useUiStore.getState(),
) {
  return context.kind === "repo"
    ? ui.view === "repo" &&
        ui.repoPath === context.repoPath &&
        ui.repoTab === "extensions"
    : ui.view === "mywork" && ui.workCategory === context.queue;
}
function sameContext(
  a: StructuredHostContext,
  b: StructuredHostContext | undefined,
) {
  return a.kind === "repo"
    ? b?.kind === "repo" && a.repoPath === b.repoPath
    : b?.kind === "myWork" && a.queue === b.queue;
}
function matchingButton(
  state: ExtensionState | undefined,
  entry: RegisteredDashboard,
  node: ViewButton,
) {
  const derived = deriveContributions(state);
  const entries =
    entry.view.location === "repo.tab"
      ? derived.dashboards
      : derived.workDashboards;
  const matching = entries.find(
    (item) =>
      contributionKey(item.identity) === contributionKey(entry.identity),
  );
  return (
    matching?.view.kind === "structured" &&
    matching.view.nodes.some(
      (candidate) =>
        candidate.type === "button" &&
        candidate.id === node.id &&
        candidate.label === node.label &&
        candidate.commandId === node.commandId &&
        candidate.enabled === true,
    )
  );
}
/** User clicks trigger only exact pre-defined host navigation. A fresh native
 * list is required before dispatch; no plugin executable, host/account data,
 * callback or permission-grant crosses this boundary. */
export function StructuredViewHost({
  entry,
  context,
}: {
  entry: RegisteredDashboard;
  context?: StructuredHostContext;
}) {
  const client = useQueryClient();
  const t = useT();
  // A mounted local checklist must not stay interactive when Core changes
  // the active scope before a parent supplies a new context prop.
  const contextActive = useUiStore((ui) =>
    Boolean(context && matchesContext(context, ui)),
  );
  const [scopeGeneration, setScopeGeneration] = useState(0);
  useEffect(() => {
    if (!context) return;
    let active = matchesContext(context);
    return useUiStore.subscribe((ui) => {
      const next = matchesContext(context, ui);
      // Even when React batches A→B→A, the intermediate lost context
      // retires the local input state. Unrelated store changes do not.
      if (active && !next) setScopeGeneration((old) => old + 1);
      active = next;
    });
  }, [context]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const pending = useRef<{ token: symbol; stop: () => void } | null>(null);
  const latest = useRef({ entry, context });
  latest.current = { entry, context };
  useEffect(
    () => () => {
      pending.current?.stop();
      pending.current = null;
    },
    [],
  );
  function cacheAllows(entry: RegisteredDashboard, node: ViewButton) {
    const state = client.getQueryState<ExtensionState>(extensionKey);
    return (
      state?.status === "success" &&
      state.fetchStatus === "idle" &&
      !state.isInvalidated &&
      matchingButton(state.data, entry, node)
    );
  }
  async function run(node: ViewButton) {
    if (
      !context ||
      pending.current ||
      !node.enabled ||
      !matchesContext(context)
    )
      return;
    const correctSlot =
      context.kind === "repo"
        ? entry.view.location === "repo.tab" && repoRoute(node.commandId)
        : entry.view.location === "myWork.queue" && workRoute(node.commandId);
    if (!correctSlot || !cacheAllows(entry, node)) {
      setError(true);
      return;
    }
    const token = Symbol();
    // Scope lifetime, not just equality at arrival: A→B→A while the
    // native read is pending invalidates the old explicit click.
    let contextLost = false;
    const stop = useUiStore.subscribe(() => {
      if (!matchesContext(context)) contextLost = true;
    });
    pending.current = { token, stop };
    setBusy(true);
    setError(false);
    try {
      const fresh = await listExtensions();
      if (pending.current?.token !== token) return;
      const now = latest.current;
      if (
        contextLost ||
        !sameContext(context, now.context) ||
        !matchesContext(context) ||
        contributionKey(now.entry.identity) !==
          contributionKey(entry.identity) ||
        !cacheAllows(entry, node) ||
        !matchingButton(fresh, entry, node)
      ) {
        setError(true);
        return;
      }
      if (now.context?.kind === "repo" && repoRoute(node.commandId)) {
        switch (node.commandId) {
          case "repo.changes":
            now.context.navigate("changes");
            break;
          case "repo.history":
            now.context.navigate("history");
            break;
          case "repo.worktrees":
            now.context.navigate("worktrees");
            break;
        }
      } else if (now.context?.kind === "myWork" && workRoute(node.commandId)) {
        switch (node.commandId) {
          case "myWork.mine":
            now.context.navigate("mine");
            break;
          case "myWork.mentioned":
            now.context.navigate("mentioned");
            break;
          case "myWork.watched":
            now.context.navigate("watched");
            break;
          case "myWork.issues":
            now.context.navigate("issues");
            break;
          case "myWork.todos":
            now.context.navigate("todos");
            break;
        }
      }
    } catch {
      if (pending.current?.token === token) setError(true);
    } finally {
      stop();
      if (pending.current?.token === token) {
        pending.current = null;
        setBusy(false);
      }
    }
  }

  if (!validStructuredView(entry.view))
    return <p role="status">{t("Unsupported extension view.")}</p>;
  const available =
    context &&
    contextActive &&
    ((context.kind === "repo" && entry.view.location === "repo.tab") ||
      (context.kind === "myWork" && entry.view.location === "myWork.queue"));
  return (
    <>
      <StructuredViewContent
        key={JSON.stringify([
          contributionKey(entry.identity),
          context?.kind,
          context?.kind === "repo" ? context.repoPath : context?.queue,
          Boolean(available),
          scopeGeneration,
        ])}
        view={entry.view}
        localInteractions={Boolean(available)}
        busy={busy}
        onAction={available ? (node) => void run(node) : undefined}
      />
      {error && (
        <p role="status" className="text-xs text-muted-foreground">
          {t("Extension action is no longer available. Refresh and try again.")}
        </p>
      )}
    </>
  );
}
