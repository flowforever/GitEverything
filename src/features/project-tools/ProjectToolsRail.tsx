import { CaretDownIcon, CaretRightIcon, PlayIcon } from "@phosphor-icons/react";
import { isTauri } from "@tauri-apps/api/core";
import {
  createContext,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import { useBuiltinStatus } from "@/features/extensions/builtins";
import { useT } from "@/lib/i18n/runtime";
import {
  activateProject,
  beginProjectSelection,
  cancelProjectSelection,
  retireProject,
  scanProject,
  selectProject,
} from "./native-project-api";
import type { ProjectActivation } from "./native-project-contract";
import {
  projectRunCapability,
  projectRunStatus,
  runProjectTask,
  stopProjectTask,
  trustNodeToolchain,
} from "./native-project-run-api";
import type { ProjectRunStatus } from "./native-project-run-contract";
import { nodeProjectProvider } from "./node-project-provider";
import {
  type ProjectCatalog,
  type ProjectTaskDescriptor,
  type ProjectTaskRailProject,
  projectTaskRailGroups,
} from "./project-model";
import { type RunCapability, taskRunSource } from "./project-run-selection";

// This is session-only selection/disclosure memory, not a permission grant.
// Native select/scan re-proves identity each time. Never persist manifests.
const registrations = new Map<string, string>();
const disclosure = new Map<string, boolean>();
const LIMIT = 4096;
function remember<K, V>(map: Map<K, V>, key: K, value: V) {
  map.delete(key);
  map.set(key, value);
  if (map.size > LIMIT) map.delete(map.keys().next().value as K);
}

type Run = {
  task: ProjectTaskDescriptor;
  id?: string;
  status: ProjectRunStatus;
  stopping: boolean;
};
const emptyCapability: RunCapability = {
  platformAvailable: false,
  available: false,
  toolchainLabel: null,
  manager: null,
};
const pendingStatus: ProjectRunStatus = {
  phase: "preparing",
  output: "",
  truncated: false,
  exitCode: null,
};
const activeRun = (run?: Run) =>
  run?.status.phase === "preparing" || run?.status.phase === "running";
type Scope = {
  disposed: boolean;
  busy: boolean;
  requestId?: string;
  activation?: ProjectActivation;
  catalog?: ProjectCatalog;
  capability: RunCapability;
  controlBusy?: boolean;
  run?: Run;
  timer?: ReturnType<typeof setTimeout>;
};
type Result =
  | { status: "idle" | "loading" | "unavailable" }
  | { status: "ready"; catalog: ProjectCatalog };

function cancel(requestId: string) {
  void cancelProjectSelection(requestId).catch(() => undefined);
}
function retire(leaseId: string) {
  void retireProject(leaseId).catch(() => undefined);
}
function release(scope: Scope) {
  if (scope.timer) clearTimeout(scope.timer);
  if (scope.activation && scope.run?.id && activeRun(scope.run))
    void stopProjectTask(scope.activation.leaseId, scope.run.id).catch(
      () => undefined,
    );
  if (scope.requestId) cancel(scope.requestId);
  if (scope.activation) retire(scope.activation.leaseId);
  scope.requestId = undefined;
  scope.activation = undefined;
  scope.catalog = undefined;
  scope.capability = emptyCapability;
  scope.run = undefined;
}

type ProjectToolsView = Readonly<{
  repoPath: string;
  artifactScope: () => {
    activation: ProjectActivation;
    revision: string;
  } | null;
  result: Result;
  activate: () => void;
  refresh: () => void;
  capability: RunCapability;
  controlBusy: boolean;
  run?: Run;
  trust: () => void;
  canRun: (task: ProjectTaskDescriptor) => boolean;
  requestRun: (task: ProjectTaskDescriptor) => void;
  stop: () => void;
  clearRun: () => void;
}>;
const ProjectToolsContext = createContext<ProjectToolsView | null>(null);
export function useProjectTools() {
  return useContext(ProjectToolsContext);
}

/** Single native activation and snapshot owner for both sidebar and source.
 * This provider always retains its child tree; route/enable changes retire
 * exact native handles without remounting the repository workspace. */
export function ProjectToolsProvider({
  repoPath,
  active,
  children,
  onRunStarted,
}: {
  repoPath: string;
  active: boolean;
  children: ReactNode;
  onRunStarted?: () => void;
}) {
  const builtin = useBuiltinStatus("ge.project.node");
  const enabled = active && isTauri() && builtin === "enabled" && !!repoPath;
  const owner = useRef<Scope | null>(null);
  const [state, setState] = useState<{ repoPath: string; result: Result }>({
    repoPath,
    result: { status: "idle" },
  });
  const result: Result =
    state.repoPath === repoPath ? state.result : { status: "idle" };
  const setResult = (next: Result) => setState({ repoPath, result: next });
  // All run state is owned by the exact selection scope, never by a file row.
  const [, renderRun] = useState(0);
  const publish = (scope: Scope) => {
    if (!scope.disposed && owner.current === scope) renderRun((n) => n + 1);
  };
  const live = (scope: Scope, lease: string) =>
    !scope.disposed &&
    owner.current === scope &&
    scope.activation?.leaseId === lease;
  async function readCapability(scope: Scope, lease: string) {
    const value = await projectRunCapability(lease).catch(
      () => emptyCapability,
    );
    if (live(scope, lease)) {
      scope.capability = value;
      publish(scope);
    }
  }
  async function trust(scope: Scope) {
    const lease = scope.activation?.leaseId;
    if (
      !lease ||
      !live(scope, lease) ||
      !scope.capability.platformAvailable ||
      scope.busy ||
      scope.controlBusy ||
      activeRun(scope.run)
    )
      return;
    scope.controlBusy = true;
    publish(scope);
    try {
      await trustNodeToolchain(lease);
    } catch {
      /* User cancelled or native proof failed: do not grant. */
    } finally {
      if (live(scope, lease)) {
        await readCapability(scope, lease);
        scope.controlBusy = false;
        publish(scope);
      }
    }
  }
  async function poll(scope: Scope, lease: string, id: string) {
    if (!live(scope, lease) || scope.run?.id !== id) return;
    try {
      const status = await projectRunStatus(lease, id);
      if (!live(scope, lease) || scope.run?.id !== id) return;
      scope.run = {
        ...scope.run,
        status,
        stopping: activeRun({ ...scope.run, status }) && scope.run.stopping,
      };
      publish(scope);
      if (activeRun(scope.run))
        scope.timer = setTimeout(() => void poll(scope, lease, id), 500);
    } catch {
      if (!live(scope, lease) || scope.run?.id !== id) return;
      // If ownership/status proof disappears, request stop on exact receipt only.
      void stopProjectTask(lease, id).catch(() => undefined);
      scope.run = {
        ...scope.run,
        status: { ...scope.run.status, phase: "unavailable" },
        stopping: false,
      };
      scope.capability = emptyCapability;
      publish(scope);
    }
  }
  async function requestRun(scope: Scope, task: ProjectTaskDescriptor) {
    const lease = scope.activation?.leaseId;
    const catalog = scope.catalog;
    if (
      !lease ||
      !live(scope, lease) ||
      !catalog ||
      scope.busy ||
      scope.controlBusy ||
      activeRun(scope.run) ||
      !taskRunSource(catalog, task, scope.capability)
    )
      return;
    scope.controlBusy = true;
    scope.run = { task, status: pendingStatus, stopping: false };
    publish(scope);
    try {
      await readCapability(scope, lease);
      if (!live(scope, lease) || scope.catalog !== catalog) return;
      const source = taskRunSource(catalog, task, scope.capability);
      if (!source) throw new Error("Run unavailable");
      const id = await runProjectTask(lease, source);
      if (!live(scope, lease)) {
        void stopProjectTask(lease, id).catch(() => undefined);
        return;
      }
      scope.run = { task, id, status: pendingStatus, stopping: false };
      publish(scope);
      onRunStarted?.();
      void poll(scope, lease, id);
    } catch {
      if (live(scope, lease)) {
        scope.run = {
          task,
          status: { ...pendingStatus, phase: "unavailable" },
          stopping: false,
        };
        publish(scope);
      }
    } finally {
      if (live(scope, lease)) {
        scope.controlBusy = false;
        publish(scope);
      }
    }
  }
  async function stop(scope: Scope) {
    const lease = scope.activation?.leaseId;
    const id = scope.run?.id;
    if (
      !lease ||
      !live(scope, lease) ||
      !id ||
      !scope.run ||
      !activeRun(scope.run) ||
      scope.run.stopping
    )
      return;
    scope.run = { ...scope.run, stopping: true };
    publish(scope);
    try {
      await stopProjectTask(lease, id);
    } catch {
      if (live(scope, lease) && scope.run?.id === id) {
        scope.run = { ...scope.run, stopping: false };
        publish(scope);
      }
    }
  }

  async function load(scope: Scope, registration?: string) {
    if (scope.disposed || scope.busy || owner.current !== scope) return;
    scope.busy = true;
    setResult({ status: "loading" });
    try {
      const { requestId } = await beginProjectSelection(repoPath);
      if (scope.disposed) {
        cancel(requestId);
        return;
      }
      scope.requestId = requestId;
      const activation = registration
        ? await selectProject(requestId, registration, repoPath)
        : await activateProject(requestId, repoPath);
      if (scope.disposed) {
        // A native picker may resolve after a route switch or disable.
        retire(activation.leaseId);
        cancel(requestId);
        return;
      }
      scope.activation = activation;
      if (activation.repoPath !== repoPath) throw new Error("Wrong checkout");
      remember(registrations, repoPath, activation.registrationId);
      const snapshot = await scanProject(activation);
      if (scope.disposed) return;
      scope.catalog = nodeProjectProvider.discover(snapshot);
      setResult({ status: "ready", catalog: scope.catalog });
      await readCapability(scope, activation.leaseId);
    } catch {
      if (!scope.disposed) {
        const failed = scope.activation?.registrationId ?? registration;
        if (failed && registrations.get(repoPath) === failed)
          registrations.delete(repoPath);
        release(scope);
        setResult({ status: "unavailable" });
      }
    } finally {
      scope.busy = false;
      publish(scope);
    }
  }

  // Activity boundaries disconnect effects even when React retains the
  // subtree. Reconnect only a previously selected exact registration;
  // never reopen a native picker without a click.
  // biome-ignore lint/correctness/useExhaustiveDependencies: load is scoped to this exact effect lifetime and keyed repo.
  useLayoutEffect(() => {
    setResult({ status: "idle" });
    if (!enabled) return;
    const scope: Scope = {
      disposed: false,
      busy: false,
      capability: emptyCapability,
    };
    owner.current = scope;
    const registration = registrations.get(repoPath);
    if (registration) void load(scope, registration);
    return () => {
      scope.disposed = true;
      release(scope);
      if (owner.current === scope) owner.current = null;
    };
  }, [repoPath, enabled]);

  async function refresh() {
    const scope = owner.current;
    if (
      !scope ||
      scope.disposed ||
      scope.busy ||
      !scope.activation ||
      scope.controlBusy ||
      activeRun(scope.run)
    )
      return;
    scope.busy = true;
    setResult({ status: "loading" });
    try {
      const snapshot = await scanProject(scope.activation);
      if (!scope.disposed) {
        scope.catalog = nodeProjectProvider.discover(snapshot);
        setResult({ status: "ready", catalog: scope.catalog });
        await readCapability(scope, scope.activation.leaseId);
      }
    } catch {
      if (!scope.disposed) {
        if (registrations.get(repoPath) === scope.activation?.registrationId)
          registrations.delete(repoPath);
        release(scope);
        setResult({ status: "unavailable" });
      }
    } finally {
      scope.busy = false;
      publish(scope);
    }
  }

  const scope = state.repoPath === repoPath ? owner.current : null;
  const view: ProjectToolsView | null = enabled
    ? {
        repoPath,
        artifactScope: () => {
          const current = owner.current;
          if (
            !current ||
            current.disposed ||
            current.busy ||
            !current.activation ||
            !current.catalog?.complete ||
            current.activation.repoPath !== repoPath
          )
            return null;
          return {
            activation: current.activation,
            revision: current.catalog.identity.revision,
          };
        },
        result,
        activate: () => {
          if (owner.current) void load(owner.current);
        },
        refresh: () => void refresh(),
        capability: scope?.capability ?? emptyCapability,
        controlBusy:
          !!scope?.controlBusy || !!scope?.busy || activeRun(scope?.run),
        run: scope?.run,
        trust: () => {
          if (scope) void trust(scope);
        },
        canRun: (task) =>
          !!scope?.catalog &&
          !scope.busy &&
          !scope.controlBusy &&
          !activeRun(scope.run) &&
          !!taskRunSource(scope.catalog, task, scope.capability),
        requestRun: (task) => {
          if (scope) void requestRun(scope, task);
        },
        stop: () => {
          if (scope) void stop(scope);
        },
        clearRun: () => {
          if (scope && !activeRun(scope.run)) {
            scope.run = undefined;
            publish(scope);
          }
        },
      }
    : null;
  return (
    <ProjectToolsContext.Provider value={view}>
      {children}
    </ProjectToolsContext.Provider>
  );
}

export function ProjectToolsRail({
  repoPath,
  active,
}: {
  repoPath: string;
  active: boolean;
}) {
  const t = useT();
  const view = useProjectTools();
  if (!active || !view || view.repoPath !== repoPath) return null;
  const { result } = view;
  if (result.status === "ready") {
    const groups = projectTaskRailGroups(result.catalog, true);
    // A complete empty inventory is not an invented NPM Scripts section.
    if (
      groups.length === 0 &&
      result.catalog.complete &&
      !result.catalog.problems.length
    )
      return null;
    return (
      <div
        className="max-h-[min(35%,220px)] min-h-0 shrink overflow-auto border-t"
        data-project-tools-rail=""
      >
        <div className="flex items-center justify-between gap-1 px-2 py-1">
          <span className="text-xs font-medium">{t("Project Tools")}</span>
          <Button
            variant="ghost"
            size="xs"
            disabled={view.controlBusy}
            onClick={view.refresh}
          >
            {t("Refresh")}
          </Button>
        </div>
        {view.capability.platformAvailable ? (
          <div className="flex items-center gap-1 px-2 text-xs">
            <span className="min-w-0 flex-1 truncate text-muted-foreground">
              {view.capability.toolchainLabel ??
                t("No trusted project toolchain")}
            </span>
            <Button
              variant="ghost"
              size="xs"
              disabled={view.controlBusy}
              onClick={view.trust}
            >
              {t("Trust installed toolchain")}
            </Button>
          </div>
        ) : (
          <p className="px-2 text-xs text-muted-foreground">
            {t("Project task execution is unavailable")}
          </p>
        )}
        {view.run?.status.phase === "unavailable" && (
          <p role="status" className="px-2 pb-1 text-xs text-muted-foreground">
            {view.run.task.title} · {t("Project task execution is unavailable")}
          </p>
        )}
        {!result.catalog.complete || result.catalog.problems.length > 0 ? (
          <p role="status" className="px-2 pb-1 text-xs text-muted-foreground">
            {t(
              "Project discovery is incomplete. Some tasks may be unavailable.",
            )}
          </p>
        ) : null}
        {groups.map((group) => (
          <Disclosure key={group.id} id={group.id} label={t(group.title)}>
            {group.projects.map((entry) => (
              <Project key={entry.id} entry={entry} />
            ))}
          </Disclosure>
        ))}
      </div>
    );
  }
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-t px-2 py-1 text-xs">
      {result.status === "loading" ? (
        <span role="status">{t("Discovering projects…")}</span>
      ) : (
        <>
          {result.status === "unavailable" && (
            <span role="status">
              {t("Project tools unavailable. Select this checkout again.")}
            </span>
          )}
          <Button variant="ghost" size="xs" onClick={view.activate}>
            {t("Activate Project Tools")}
          </Button>
        </>
      )}
    </div>
  );
}

function Disclosure({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(() => disclosure.get(id) ?? false);
  const Icon = expanded ? CaretDownIcon : CaretRightIcon;
  return (
    <div className="min-w-0">
      <button
        type="button"
        aria-expanded={expanded}
        className="flex w-full items-center gap-1 px-2 py-1 text-left text-xs font-medium hover:bg-muted/60 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
        onClick={() => {
          remember(disclosure, id, !expanded);
          setExpanded(!expanded);
        }}
      >
        <Icon size={12} aria-hidden />
        <span className="truncate">{label}</span>
      </button>
      {expanded && children}
    </div>
  );
}

function Project({ entry }: { entry: ProjectTaskRailProject }) {
  const t = useT();
  const { project } = entry;
  const view = useProjectTools();
  return (
    <div className="ml-2 min-w-0 border-l border-border/60">
      <Disclosure
        id={entry.id}
        label={project.name + (project.root ? " · " + project.root : "")}
      >
        {project.manager.status === "detected" ||
        project.manager.status === "declared" ? (
          <p className="truncate px-3 text-[11px] text-muted-foreground">
            {project.manager.manager}
            {project.manager.status === "declared"
              ? " " + project.manager.version
              : ""}
          </p>
        ) : (
          <p className="px-3 text-[11px] text-muted-foreground">
            {t("Package manager unavailable or ambiguous")}
          </p>
        )}
        {project.tasks.map((task) => (
          <div
            className="flex min-w-0 items-center gap-1 py-0.5 pr-2 pl-3 text-xs"
            key={task.id}
            data-project-task-id={task.id}
          >
            <span className="min-w-0 flex-1 truncate" title={task.title}>
              {task.title}
            </span>
            {view?.canRun(task) ? (
              <Button
                size="xs"
                variant="ghost"
                aria-label={`${t("Run")} ${task.title}`}
                onClick={() => view.requestRun(task)}
              >
                <PlayIcon size={12} aria-hidden />
                {t("Run")}
              </Button>
            ) : (
              <span
                className="shrink-0 text-muted-foreground"
                title={t("Project task execution is unavailable")}
              >
                <PlayIcon aria-hidden size={12} className="inline-block" />{" "}
                {t("Run unavailable")}
              </span>
            )}
          </div>
        ))}
        {entry.children.map((child) => (
          <Project key={child.id} entry={child} />
        ))}
      </Disclosure>
    </div>
  );
}
