import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { isTauri } from "@tauri-apps/api/core";
import { useBuiltinEnabled } from "@/features/extensions/builtins";
import { repoIdentityQueryOptions } from "@/lib/git/repo-identity-query";
import {
  scriptsKeys,
  useScripts,
  useTaskRepoKeys,
} from "@/lib/scripts/queries";
import { taskInScope } from "@/lib/scripts/scope";
import type { ScriptsConfig, TaskDef } from "@/lib/scripts/types";
import { useTaskRunStore } from "@/lib/stores/taskRun";
import { useUiStore } from "@/lib/stores/ui";
import { currentBuiltinEnabled } from "./builtin-runtime";

/** Fixed internal host contribution. No manifest or third-party callback can
 * register a task, change its command, or invoke this surface. */
export const REPO_TASKS_ID = "ge.repo-tasks" as const;
export const REPO_TASKS_CONTRIBUTION = Object.freeze({
  id: REPO_TASKS_ID,
  contributes: Object.freeze([
    "repo.tools.tasks",
    "app.palette.runTask",
  ] as const),
  authority: "host-personal-registered-task-confirmation" as const,
});

type Scope = {
  repoPath: string | null;
  keys: readonly string[];
  settled: boolean;
};
type TaskSnapshot = Scope & { config: ScriptsConfig | undefined };

function catalog(snapshot: TaskSnapshot) {
  const { config, keys, settled, repoPath } = snapshot;
  const tasks =
    repoPath && settled && config?.enabled === true ? config.tasks : [];
  return {
    inScope: tasks.filter((task) => taskInScope(task, keys)),
    elsewhere: tasks.filter((task) => !taskInScope(task, keys)),
  };
}

function search(snapshot: TaskSnapshot, query: string) {
  const q = query.trim().toLowerCase();
  return catalog(snapshot).inScope.filter(
    (task) =>
      !q ||
      task.name.toLowerCase().includes(q) ||
      task.description.toLowerCase().includes(q),
  );
}

/** Only the exact current task ID from the host's personal catalog can reach
 * the existing Core confirmation/run state machine. No caller task body,
 * interpreter, arguments, cwd or PTY command is accepted. A palette callback
 * delayed until its dialog closes must not run against a replacement repo or
 * changed catalog. */
async function request(
  client: QueryClient,
  snapshot: TaskSnapshot,
  taskId: string,
  actionEpoch: number,
): Promise<boolean> {
  if (isTauri() && !(await currentBuiltinEnabled(REPO_TASKS_ID))) return false;
  if (
    !snapshot.repoPath ||
    !snapshot.settled ||
    snapshot.config?.enabled !== true ||
    useUiStore.getState().repoPath !== snapshot.repoPath ||
    useUiStore.getState().interactionEpoch !== actionEpoch
  )
    return false;
  const currentConfig = client.getQueryState<ScriptsConfig>(scriptsKeys.config);
  if (
    currentConfig?.status !== "success" ||
    currentConfig.fetchStatus !== "idle" ||
    currentConfig.isInvalidated ||
    currentConfig.data !== snapshot.config
  )
    return false;
  // Scope was resolved with the shared repository identity query. A known
  // previous raw-path fallback is valid but a changed/revalidating identity
  // cannot authorize a captured row.
  const identity = client.getQueryState<string>(
    repoIdentityQueryOptions(snapshot.repoPath).queryKey,
  );
  if (!identity || identity.fetchStatus !== "idle") return false;
  const currentKeys =
    identity.data && identity.data !== snapshot.repoPath
      ? [snapshot.repoPath, identity.data]
      : [snapshot.repoPath];
  if (
    currentKeys.length !== snapshot.keys.length ||
    currentKeys.some((key, index) => key !== snapshot.keys[index])
  )
    return false;
  const matches = currentConfig.data.tasks.filter((task) => task.id === taskId);
  const task: TaskDef | undefined =
    matches.length === 1 ? matches[0] : undefined;
  if (!task || !taskInScope(task, currentKeys)) return false;
  await useTaskRunStore.getState().request(task);
  return true;
}

const tasks = Object.freeze({ catalog, search, request });
export const hostRepoTasks = Object.freeze({
  resolve(id: string) {
    if (id !== REPO_TASKS_ID)
      throw new Error("Unsupported host task contribution");
    return tasks;
  },
});

/** One host catalog for both existing UI entry points. Merely mounting this
 * hook reads the same config and repo identity as before; only a user-triggered
 * request reaches Core. The management editor still uses existing queries. */
export function useRepoTaskContribution() {
  const repoPath = useUiStore((state) => state.repoPath);
  const scripts = useScripts();
  const { keys, settled } = useTaskRepoKeys(repoPath);
  const client = useQueryClient();
  const enabled = useBuiltinEnabled(REPO_TASKS_ID);
  const snapshot = {
    repoPath,
    keys,
    settled: settled && enabled,
    config: scripts.data,
  };
  const adapter = hostRepoTasks.resolve(REPO_TASKS_ID);
  const prepareRequest = (taskId: string) => {
    const epoch = useUiStore.getState().interactionEpoch;
    return () => adapter.request(client, snapshot, taskId, epoch);
  };
  return {
    scripts,
    repoPath,
    keys,
    settled,
    ...adapter.catalog(snapshot),
    search: (query: string) => adapter.search(snapshot, query),
    prepareRequest,
    request: (taskId: string) => prepareRequest(taskId)(),
  };
}
