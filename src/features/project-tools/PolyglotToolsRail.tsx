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
import { useExtensionRegistry } from "@/features/extensions/registry";
import { builtinEntries } from "@/lib/extensions/builtin-contract";
import { useT } from "@/lib/i18n/runtime";
import {
  activatePolyglot,
  beginPolyglot,
  cancelPolyglot,
  type PolyglotActivation,
  type ProviderScope,
  retirePolyglot,
  scanPolyglot,
} from "./native-polyglot-api";
import {
  type LanguageRunCapability,
  languageRunSource,
  languageRunStatus,
  noLanguageRun,
  readLanguageCapability,
  runLanguageTask,
  stopLanguageTask,
  trustLanguageTool,
} from "./native-polyglot-run-api";
import type { ProjectRunStatus } from "./native-project-run-contract";
import {
  type PolyglotCatalog,
  type PolyglotProvider,
  type PolyglotTaskDescriptor,
  projectProviderIds,
} from "./polyglot-project-model";
import { discoverPolyglotProject } from "./polyglot-project-provider";

const labels: Record<PolyglotProvider, string> = {
  "ge.project.maven": "Maven",
  "ge.project.gradle": "Gradle",
  "ge.project.cargo": "Rust / Cargo",
  "ge.project.python": "Python",
  "ge.project.go": "Go",
  "ge.project.dotnet": ".NET",
  "ge.project.swift": "Swift",
  "ge.project.composer": "PHP / Composer",
  "ge.project.ruby": "Ruby",
  "ge.project.cmake": "CMake",
  "ge.project.make": "Make",
};
const registrations = new Map<string, string>();
const disclosures = new Map<string, boolean>();
function remember<K, V>(m: Map<K, V>, key: K, value: V) {
  m.delete(key);
  m.set(key, value);
  if (m.size > 256) m.delete(m.keys().next().value as K);
}
type Result = {
  status: "idle" | "loading" | "ready" | "unavailable";
  catalogs: readonly PolyglotCatalog[];
  failed: readonly PolyglotProvider[];
};
const idle: Result = { status: "idle", catalogs: [], failed: [] };
type LanguageRun = {
  task: PolyglotTaskDescriptor;
  id?: string;
  status: ProjectRunStatus;
  stopping: boolean;
};
const pending: ProjectRunStatus = {
  phase: "preparing",
  output: "",
  truncated: false,
  exitCode: null,
};
const running = (run?: LanguageRun) =>
  run?.status.phase === "preparing" || run?.status.phase === "running";
type Owner = {
  disposed: boolean;
  busy: boolean;
  requestId?: string;
  activation?: PolyglotActivation;
  catalogs: PolyglotCatalog[];
  capabilities: Map<PolyglotProvider, LanguageRunCapability>;
  controlBusy?: boolean;
  run?: LanguageRun;
  timer?: ReturnType<typeof setTimeout>;
};
type View = {
  repoPath: string;
  result: Result;
  navigationActivation?: PolyglotActivation;
  activate: () => void;
  refresh: () => void;
  run?: LanguageRun;
  busy: boolean;
  capability: (id: PolyglotProvider) => LanguageRunCapability;
  trust: (id: PolyglotProvider) => void;
  canRun: (task: PolyglotTaskDescriptor) => boolean;
  requestRun: (task: PolyglotTaskDescriptor) => void;
  stop: () => void;
  clearRun: () => void;
};
const Context = createContext<View | null>(null);
export const usePolyglotTools = () => useContext(Context);
function release(owner: Owner) {
  if (owner.timer) clearTimeout(owner.timer);
  const provider = owner.activation?.scopes.find(
    (s) => s.providerId === owner.run?.task.providerId,
  );
  if (owner.activation && provider && owner.run?.id && running(owner.run))
    void stopLanguageTask(owner.activation, provider, owner.run.id).catch(
      () => undefined,
    );
  owner.capabilities.clear();
  owner.catalogs = [];
  owner.run = undefined;
  if (owner.requestId)
    void cancelPolyglot(owner.requestId).catch(() => undefined);
  if (owner.activation)
    void retirePolyglot(owner.activation.leaseId).catch(() => undefined);
  owner.requestId = undefined;
  owner.activation = undefined;
}
/** Explicit one-time native chooser for the currently enabled provider set.
 * Current Node ProjectToolsProvider has an independent lease and Run state. */
export function PolyglotToolsProvider({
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
  const native = isTauri();
  const query = useExtensionRegistry(native && active);
  const rows = query.isSuccess ? builtinEntries(query.data?.builtIns) : null;
  const enabled = projectProviderIds.filter((id) =>
    rows?.some((row) => row.id === id && row.enabled),
  );
  const epoch = rows?.[0]?.epoch;
  const key = JSON.stringify([repoPath, epoch, enabled]);
  const allowed =
    active && native && !!repoPath && enabled.length > 0 && epoch !== undefined;
  const owner = useRef<Owner | null>(null);
  const [state, setState] = useState<{ key: string; result: Result }>({
    key,
    result: idle,
  });
  const result = state.key === key ? state.result : idle;
  const [, updateRun] = useState(0);
  const live = (o: Owner, a: PolyglotActivation) =>
    !o.disposed && owner.current === o && o.activation === a;
  const repaint = (o: Owner) => {
    if (!o.disposed && owner.current === o) updateRun((n) => n + 1);
  };
  const providerScope = (o: Owner, id: PolyglotProvider) =>
    o.activation?.scopes.find((s) => s.providerId === id);
  async function capability(o: Owner, a: PolyglotActivation, p: ProviderScope) {
    const cap = await readLanguageCapability(a, p).catch(() => noLanguageRun);
    if (live(o, a)) {
      o.capabilities.set(p.providerId, cap);
      repaint(o);
    }
  }
  function canRun(o: Owner, task: PolyglotTaskDescriptor) {
    const catalog = o.catalogs.find((c) => c.providerId === task.providerId);
    return (
      !!catalog &&
      !o.disposed &&
      !o.busy &&
      !o.controlBusy &&
      !running(o.run) &&
      !!languageRunSource(
        catalog,
        task,
        o.capabilities.get(task.providerId) ?? noLanguageRun,
      )
    );
  }
  async function trust(o: Owner, id: PolyglotProvider) {
    const a = o.activation,
      p = providerScope(o, id);
    if (
      !a ||
      !p ||
      !live(o, a) ||
      o.busy ||
      o.controlBusy ||
      running(o.run) ||
      !o.capabilities.get(id)?.profileSupported
    )
      return;
    o.controlBusy = true;
    repaint(o);
    try {
      await trustLanguageTool(a, p);
    } catch {
      /* Native denied/cancelled; exact readback decides. */
    } finally {
      if (live(o, a)) {
        await capability(o, a, p);
        o.controlBusy = false;
        repaint(o);
      }
    }
  }
  async function poll(
    o: Owner,
    a: PolyglotActivation,
    p: ProviderScope,
    id: string,
  ) {
    if (!live(o, a) || o.run?.id !== id) return;
    try {
      const status = await languageRunStatus(a, p, id);
      if (!live(o, a) || o.run?.id !== id) return;
      o.run = {
        ...o.run,
        status,
        stopping: running({ ...o.run, status }) && o.run.stopping,
      };
      repaint(o);
      if (
        status.phase === "succeeded" &&
        status.discoveredTasks !== undefined &&
        o.run.task.selector.kind === "gradle-discovery"
      ) {
        const seed = o.run.task;
        const names = status.discoveredTasks;
        o.catalogs = o.catalogs.map((c) =>
          c.providerId !== seed.providerId
            ? c
            : {
                ...c,
                projects: c.projects.map((project) =>
                  project.manifestPath !== seed.manifestPath ||
                  project.manifestDigest !== seed.manifestDigest
                    ? project
                    : {
                        ...project,
                        tasks: [
                          ...project.tasks.filter(
                            (t) => t.source !== "native-discovered",
                          ),
                          ...names.map((name) => ({
                            ...seed,
                            id: JSON.stringify([seed.id, "gradle-task", name]),
                            selector: { kind: "gradle-task" as const, name },
                            title: name,
                            source: "native-discovered" as const,
                          })),
                        ],
                      },
                ),
              },
        );
        setState((previous) =>
          previous.key === key
            ? {
                ...previous,
                result: { ...previous.result, catalogs: [...o.catalogs] },
              }
            : previous,
        );
      }
      if (running(o.run))
        o.timer = setTimeout(() => void poll(o, a, p, id), 500);
    } catch {
      if (live(o, a) && o.run?.id === id) {
        void stopLanguageTask(a, p, id).catch(() => undefined);
        o.run = {
          ...o.run,
          status: { ...o.run.status, phase: "unavailable" },
          stopping: false,
        };
        o.capabilities.set(p.providerId, noLanguageRun);
        repaint(o);
      }
    }
  }
  async function requestRun(o: Owner, task: PolyglotTaskDescriptor) {
    const a = o.activation,
      p = providerScope(o, task.providerId),
      catalog = o.catalogs.find((c) => c.providerId === task.providerId);
    if (!a || !p || !catalog || !live(o, a) || !canRun(o, task)) return;
    if (task.selector.kind === "gradle-discovery") {
      o.catalogs = o.catalogs.map((c) =>
        c.providerId !== task.providerId
          ? c
          : {
              ...c,
              projects: c.projects.map((project) =>
                project.manifestPath !== task.manifestPath
                  ? project
                  : {
                      ...project,
                      tasks: project.tasks.filter(
                        (t) => t.source !== "native-discovered",
                      ),
                    },
              ),
            },
      );
      setState((previous) =>
        previous.key === key
          ? {
              ...previous,
              result: { ...previous.result, catalogs: [...o.catalogs] },
            }
          : previous,
      );
    }
    o.controlBusy = true;
    o.run = { task, status: pending, stopping: false };
    repaint(o);
    try {
      await capability(o, a, p);
      if (!live(o, a)) return;
      const source = languageRunSource(
        catalog,
        task,
        o.capabilities.get(p.providerId) ?? noLanguageRun,
      );
      if (!source) throw Error("Runner unavailable");
      const id = await runLanguageTask(a, p, source);
      if (!live(o, a)) {
        void stopLanguageTask(a, p, id).catch(() => undefined);
        return;
      }
      o.run = { task, id, status: pending, stopping: false };
      repaint(o);
      onRunStarted?.();
      void poll(o, a, p, id);
    } catch {
      if (live(o, a)) {
        o.run = {
          task,
          status: { ...pending, phase: "unavailable" },
          stopping: false,
        };
        repaint(o);
      }
    } finally {
      if (live(o, a)) {
        o.controlBusy = false;
        repaint(o);
      }
    }
  }
  async function stop(o: Owner) {
    const a = o.activation,
      p = o.run && providerScope(o, o.run.task.providerId),
      id = o.run?.id;
    if (
      !a ||
      !p ||
      !id ||
      !o.run ||
      !live(o, a) ||
      !running(o.run) ||
      o.run.stopping
    )
      return;
    o.run = { ...o.run, stopping: true };
    repaint(o);
    try {
      await stopLanguageTask(a, p, id);
    } catch {
      if (live(o, a) && o.run?.id === id) {
        o.run = { ...o.run, stopping: false };
        repaint(o);
      }
    }
  }
  const publish = (scope: Owner, value: Result) => {
    if (!scope.disposed && owner.current === scope)
      setState({ key, result: value });
  };
  async function load(scope: Owner, registration?: string) {
    if (
      scope.disposed ||
      scope.busy ||
      scope.controlBusy ||
      running(scope.run) ||
      owner.current !== scope
    )
      return;
    scope.busy = true;
    release(scope);
    publish(scope, { ...idle, status: "loading" });
    try {
      const req = await beginPolyglot(repoPath);
      if (scope.disposed) {
        void cancelPolyglot(req).catch(() => undefined);
        return;
      }
      scope.requestId = req;
      const activation = await activatePolyglot(
        req,
        repoPath,
        enabled,
        registration,
      );
      if (scope.disposed) {
        void retirePolyglot(activation.leaseId).catch(() => undefined);
        return;
      }
      scope.activation = activation;
      remember(registrations, key, activation.registrationId);
      const catalogs: PolyglotCatalog[] = [];
      const failed: PolyglotProvider[] = [];
      // Native bounded collector slot is sequential; no competing requests or
      // repeated picker. Publish each completed scope while others prepare.
      for (const provider of activation.scopes) {
        if (scope.disposed) return;
        try {
          const snapshot = await scanPolyglot(activation, provider);
          if (scope.disposed) return;
          catalogs.push(discoverPolyglotProject(snapshot));
          scope.catalogs = [...catalogs];
          await capability(scope, activation, provider);
        } catch {
          failed.push(provider.providerId);
        }
        publish(scope, {
          status: "loading",
          catalogs: [...catalogs],
          failed: [...failed],
        });
      }
      publish(scope, {
        status: catalogs.length ? "ready" : "unavailable",
        catalogs,
        failed,
      });
    } catch {
      if (!scope.disposed) {
        registrations.delete(key);
        release(scope);
        publish(scope, { ...idle, status: "unavailable" });
      }
    } finally {
      scope.busy = false;
      repaint(scope);
    }
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: key contains exact repo/epoch/enabled provider set; load belongs to this owner lifetime.
  useLayoutEffect(() => {
    setState({ key, result: idle });
    if (!allowed) return;
    const scope: Owner = {
      disposed: false,
      busy: false,
      catalogs: [],
      capabilities: new Map(),
    };
    owner.current = scope;
    const registration = registrations.get(key);
    if (registration) void load(scope, registration);
    return () => {
      scope.disposed = true;
      release(scope);
      if (owner.current === scope) owner.current = null;
    };
  }, [key, allowed]);
  const scoped = state.key === key ? owner.current : null;
  return (
    <Context.Provider
      value={
        allowed
          ? {
              repoPath,
              result,
              // Native production activation deliberately omits Go LSP proof.
              // A qualification-only scope also cannot compete with active Run.
              navigationActivation:
                result.status === "ready" &&
                scoped?.activation?.goNavigation &&
                !scoped.busy &&
                !scoped.controlBusy &&
                !running(scoped.run) &&
                result.catalogs.some(
                  (c) =>
                    c.providerId === "ge.project.go" &&
                    c.complete &&
                    c.projects.some(
                      (p) =>
                        p.manifestPath === "go.mod" &&
                        p.recognition === "parsed",
                    ),
                )
                  ? scoped.activation
                  : undefined,
              run: scoped?.run,
              busy:
                !!scoped?.busy || !!scoped?.controlBusy || running(scoped?.run),
              capability: (id) => scoped?.capabilities.get(id) ?? noLanguageRun,
              trust: (id) => {
                if (scoped) void trust(scoped, id);
              },
              canRun: (task) => !!scoped && canRun(scoped, task),
              requestRun: (task) => {
                if (scoped) void requestRun(scoped, task);
              },
              stop: () => {
                if (scoped) void stop(scoped);
              },
              clearRun: () => {
                if (scoped && !running(scoped.run)) {
                  scoped.run = undefined;
                  repaint(scoped);
                }
              },
              activate: () => {
                if (owner.current) void load(owner.current);
              },
              refresh: () => {
                if (owner.current)
                  void load(owner.current, registrations.get(key));
              },
            }
          : null
      }
    >
      {children}
    </Context.Provider>
  );
}
function Group({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(() => disclosures.get(id) ?? false);
  return (
    <div className="min-w-0">
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full items-center gap-1 px-2 py-1 text-left text-xs font-medium hover:bg-muted/60 focus-visible:ring-1 focus-visible:ring-ring"
        onClick={() => {
          remember(disclosures, id, !open);
          setOpen(!open);
        }}
      >
        <span aria-hidden>{open ? "▾" : "▸"}</span>
        <span className="truncate">{title}</span>
      </button>
      {open && children}
    </div>
  );
}
export function PolyglotToolsRail({
  repoPath,
  active,
}: {
  repoPath: string;
  active: boolean;
}) {
  const t = useT();
  const view = usePolyglotTools();
  if (!active || !view || view.repoPath !== repoPath) return null;
  const { result } = view;
  const groups = result.catalogs.filter(
    (c) => c.projects.length || !c.complete,
  );
  if (result.status === "ready" && !groups.length && !result.failed.length)
    return null;
  return (
    <div
      data-polyglot-tools-rail=""
      className="max-h-[min(35%,220px)] min-h-0 shrink overflow-auto border-t text-xs"
    >
      <div className="flex items-center justify-between gap-1 px-2 py-1">
        <span className="font-medium">{t("Language Project Tools")}</span>
        {result.status === "idle" || result.status === "unavailable" ? (
          <Button size="xs" variant="ghost" onClick={view.activate}>
            {t("Activate")}
          </Button>
        ) : (
          <Button
            size="xs"
            variant="ghost"
            disabled={view.busy || result.status === "loading"}
            onClick={view.refresh}
          >
            {t("Refresh")}
          </Button>
        )}
      </div>
      {result.status === "loading" && (
        <p role="status" className="px-2 text-muted-foreground">
          {t("Discovering projects…")}
        </p>
      )}
      {result.status === "unavailable" && (
        <p role="status" className="px-2 text-muted-foreground">
          {t("Project tools unavailable. Select this checkout again.")}
        </p>
      )}
      {result.failed.map((id) => (
        <p key={id} role="status" className="px-2 text-muted-foreground">
          {labels[id]} · {t("Project discovery unavailable")}
        </p>
      ))}
      {groups.map((c) => (
        <Group
          key={c.providerId}
          id={JSON.stringify([
            c.identity.checkoutId,
            c.identity.worktreeId,
            c.providerId,
          ])}
          title={labels[c.providerId]}
        >
          {view.capability(c.providerId).profileSupported && (
            <div className="flex items-center gap-2 px-3">
              <span className="min-w-0 flex-1 truncate text-muted-foreground">
                {view.capability(c.providerId).toolchainLabel ??
                  t("No trusted project toolchain")}
              </span>
              <Button
                size="xs"
                variant="ghost"
                disabled={view.busy}
                onClick={() => view.trust(c.providerId)}
              >
                {t("Trust installed toolchain")}
              </Button>
            </div>
          )}
          {view.run?.task.providerId === c.providerId &&
            view.run.status.phase === "unavailable" && (
              <p role="status" className="px-3 text-muted-foreground">
                {t("Project task execution is unavailable")}
              </p>
            )}
          {!c.complete && (
            <p className="px-3 text-muted-foreground">
              {t(
                "Project discovery is incomplete. Some tasks may be unavailable.",
              )}
            </p>
          )}
          {c.projects.map((project) => (
            <Group
              key={project.manifestPath}
              id={JSON.stringify([
                c.identity.checkoutId,
                c.identity.worktreeId,
                c.providerId,
                project.manifestPath,
              ])}
              title={project.name + (project.root ? ` · ${project.root}` : "")}
            >
              <p
                className="truncate px-3 text-muted-foreground"
                title={project.manifestPath}
              >
                {project.manifestPath}
              </p>
              {project.taskDiscovery === "interactive-required" &&
                !project.tasks.some(
                  (task) => task.source === "native-discovered",
                ) && (
                  <p className="px-3 text-muted-foreground">
                    {t(
                      c.providerId === "ge.project.gradle" &&
                        view.capability(c.providerId).profileSupported
                        ? "Discover tasks to load the Gradle task list"
                        : "Interactive task discovery not available",
                    )}
                  </p>
                )}
              {project.tasks.map((task) => (
                <div
                  key={task.id}
                  data-project-task-id={task.id}
                  className="flex items-center gap-1 px-3 py-0.5"
                >
                  <span className="min-w-0 flex-1 truncate" title={task.title}>
                    {task.title}
                  </span>
                  {view.canRun(task) ? (
                    <Button
                      size="xs"
                      variant="ghost"
                      aria-label={
                        task.selector.kind === "gradle-discovery"
                          ? t("Discover Gradle tasks")
                          : `${t("Run")} ${task.title}`
                      }
                      onClick={() => view.requestRun(task)}
                    >
                      {t(
                        task.selector.kind === "gradle-discovery"
                          ? "Discover tasks"
                          : "Run",
                      )}
                    </Button>
                  ) : (
                    <span className="shrink-0 text-muted-foreground">
                      {t("Run unavailable")}
                    </span>
                  )}
                </div>
              ))}
            </Group>
          ))}
        </Group>
      ))}
    </div>
  );
}
