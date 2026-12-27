import { QueryClientProvider } from "@tanstack/react-query";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import "@/App.css";
import "@git-diff-view/react/styles/diff-view.css";
import { ConfirmDialogHost } from "@/components/confirm-dialog-host";
import { PanelPortalBoundary } from "@/components/panel-portal";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { BlameLine, ForgeStatus, TodoScanItem } from "@/lib/git/types";
import type { RunDetail, RunJob, WorkflowRun } from "@/lib/github/actions";
import type {
  GlFindingsOut,
  GlSecureFindingOut,
} from "@/lib/gitlab/security-findings";
import { queryClient } from "@/lib/query-client";
import { settingsKeys } from "@/lib/settings/queries";
import { commitTheme } from "@/lib/theme";
import { getTransport, installTransport } from "@/lib/transport";

async function mount() {
  const { repo, settings: baseSettings } = await import("./fixture-data");
  const baseTransport = getTransport();
  const root = document.documentElement;
  const query = new URLSearchParams(location.search);
  const settings = {
    ...baseSettings,
    theme:
      query.get("theme") === "dark" ? ("dark" as const) : ("light" as const),
    terminal: "",
    terminalPath: "",
    terminalCommand: "",
  };
  const trace: Record<string, unknown>[] = [];
  function entry(command: string, args?: Record<string, unknown>) {
    trace.push({ command, ...args });
    root.dataset.fixtureTrace = JSON.stringify(trace);
  }
  function reject(message: string): never {
    root.dataset.fixtureViolation = [root.dataset.fixtureViolation, message]
      .filter(Boolean)
      .join("; ");
    throw Error(message);
  }
  function expect(condition: unknown, message: string): asserts condition {
    if (!condition) reject(message);
  }
  const project = "https://git.example.test/team/orbit-ui";
  const sha = "c".repeat(40);
  const artifactUrl = project + "/-/pipelines/101";
  const scannerFile = "src/fixture scanner.ts";
  const scannerBlob =
    project + "/-/blob/" + sha + "/src/fixture%20scanner.ts#L7";
  const stores = new Map<
    number,
    { name: string; data: Record<string, unknown> }
  >();
  mockWindows("main");
  mockIPC(
    (command, raw) => {
      const args = (raw ?? {}) as Record<string, unknown>;
      if (command === "plugin:opener|open_url") {
        entry(command, args);
        expect(
          [
            artifactUrl,
            scannerBlob,
            project + "/-/jobs/9007199254740993",
            project + "/-/jobs/9007199254740995",
          ].includes(String(args.url)),
          "Unexpected external link",
        );
        return;
      }
      if (command === "plugin:store|load") {
        const name = String(args.path);
        expect(/^[a-z0-9-]+\.json$/.test(name), "Unexpected fixture store");
        const rid = stores.size + 1;
        stores.set(rid, {
          name,
          data: name === "settings.json" ? { settings } : {},
        });
        return rid;
      }
      if (command.startsWith("plugin:store|")) {
        const s = stores.get(Number(args.rid));
        if (!s) return reject("Unknown store");
        const key = String(args.key);
        switch (command) {
          case "plugin:store|get":
            return [s.data[key] ?? null, Object.hasOwn(s.data, key)];
          case "plugin:store|has":
            return Object.hasOwn(s.data, key);
          case "plugin:store|entries":
            return Object.entries(s.data);
          case "plugin:store|set":
            s.data[key] = structuredClone(args.value);
            return;
          case "plugin:store|delete":
            return delete s.data[key];
          case "plugin:store|reload":
          case "plugin:store|save":
            return;
        }
      }
      throw Error("Unsupported synthetic plugin command: " + command);
    },
    { shouldMockEvents: true },
  );
  const date = new Date(Date.now() - 300_000).toISOString();
  const f1: GlSecureFindingOut = {
    id: "fixture-critical",
    name: "Fixture critical SAST",
    severity: "Critical",
    description: "Synthetic analyzer result from exact pipeline revision",
    file: scannerFile,
    startLine: 7,
    endLine: 7,
    scannerName: "Fixture SAST scanner",
    identifiers: [],
  };
  const filler = Array.from(
    { length: 99 },
    (_, i): GlSecureFindingOut => ({
      ...f1,
      id: "fixture-filler-" + i,
      name: "Fixture secondary rule",
      severity: "Low",
      file: "src/filler-" + i + ".ts",
      startLine: i + 1,
    }),
  );
  const f2: GlSecureFindingOut = {
    ...f1,
    id: "fixture-later",
    name: "Fixture paged finding",
    severity: "Medium",
    file: "src/later.ts",
    startLine: 9,
  };
  let findingsFail = false,
    todoFail = false,
    logsFail = true,
    dispatchDone = false;
  let narrowedTodoGate: Promise<void> | undefined;
  let releaseNarrowedTodo: (() => void) | undefined;
  const runsFail = ({
    id,
    title,
    status,
    conclusion,
    ref,
  }: {
    id: number;
    title: string;
    status: string;
    conclusion: string;
    ref: string;
  }): WorkflowRun => ({
    id,
    number: id,
    displayTitle: title,
    status,
    conclusion,
    workflowName: "GitLab pipeline",
    headBranch: ref,
    event: "push",
    createdAt: date,
    startedAt: date,
    updatedAt: date,
    url: project + "/-/pipelines/" + id,
    headSha: sha,
    workflowDatabaseId: 0,
    actor: null,
  });
  const failed = runsFail({
    id: 101,
    title: "Fixture failed pipeline",
    status: "completed",
    conclusion: "failure",
    ref: "master",
  });
  const running = runsFail({
    id: 102,
    title: "Fixture running pipeline",
    status: "in_progress",
    conclusion: "",
    ref: "feat/nav",
  });
  const passed = runsFail({
    id: 103,
    title: "Fixture successful pipeline",
    status: "completed",
    conclusion: "success",
    ref: "master",
  });
  const created = runsFail({
    id: 104,
    title: "Fixture dispatched pipeline",
    status: "queued",
    conclusion: "",
    ref: "fixture-branch",
  });
  const failedJob: RunJob = {
    id: "9007199254740993",
    name: "Fixture failed lint job",
    status: "completed",
    conclusion: "failure",
    startedAt: date,
    completedAt: date,
    url: project + "/-/jobs/9007199254740993",
    steps: [],
  };
  const runningJob: RunJob = {
    id: "9007199254740995",
    name: "Fixture running job",
    status: "in_progress",
    conclusion: "",
    startedAt: date,
    completedAt: "",
    url: project + "/-/jobs/9007199254740995",
    steps: [],
  };
  const todos: TodoScanItem[] = [
    {
      path: "src/fixture.ts",
      line: 2,
      marker: "TODO",
      text: "Fixture inspect state",
    },
    {
      path: "src/fixture.ts",
      line: 3,
      marker: "FIXME",
      text: "Fixture preserve exact source",
    },
    {
      path: "src/other.ts",
      line: 1,
      marker: "BUG",
      text: "Fixture another source",
    },
  ];
  const fileLines = [
    "const first = true;",
    "// TODO: Fixture inspect state",
    "// FIXME: Fixture preserve exact source",
    "const last = true;",
  ];
  window.addEventListener("fixture-tools-control", (event) => {
    switch ((event as CustomEvent<string>).detail) {
      case "findings-fail":
        findingsFail = true;
        break;
      case "findings-ok":
        findingsFail = false;
        break;
      case "todo-narrow-hold":
        expect(!narrowedTodoGate, "Duplicate narrowed TODO scan gate");
        narrowedTodoGate = new Promise<void>((resolve) => {
          releaseNarrowedTodo = resolve;
        });
        break;
      case "todo-narrow-release":
        expect(
          releaseNarrowedTodo &&
            root.dataset.fixtureNarrowedTodoPending === "true",
          "Release before narrowed TODO scan reached fixture boundary",
        );
        releaseNarrowedTodo();
        releaseNarrowedTodo = undefined;
        break;
      case "todo-fail":
        todoFail = true;
        break;
      case "todo-ok":
        todoFail = false;
        break;
      case "logs-ok":
        logsFail = false;
        break;
      default:
        reject("Unknown fixture control");
    }
  });
  installTransport({
    async invoke<T>(
      command: string,
      args?: Record<string, unknown>,
    ): Promise<T> {
      if (command.includes("diagnostic")) return undefined as T;
      switch (command) {
        case "forge_status": {
          const value = await baseTransport.invoke<ForgeStatus>(command, args);
          return {
            ...value,
            implemented: {
              ...value.implemented,
              ci: true,
              ciDispatch: true,
              securityFindings: true,
            },
          } as T;
        }
        case "forge_repo_write_access":
          return {
            canPush: true,
            canTriage: true,
            role: "Developer",
            repo: "team/orbit-ui",
            unknownReason: null,
          } as T;
        case "forge_repo_admin":
          return { admin: false, owner: false } as T;
        case "forge_gl_pipeline_findings": {
          entry(command, args);
          expect(
            args?.repoPath === repo && [100, 200].includes(Number(args.limit)),
            "Wrong findings repo or limit",
          );
          if (findingsFail) throw Error("Synthetic findings fetch unavailable");
          const more = Number(args.limit) === 200;
          const result: GlFindingsOut = {
            pipelineState: "found",
            pipeline: {
              id: 101,
              iid: 12,
              status: "failed",
              sha,
              ref: "master",
              webUrl: artifactUrl,
              createdAt: date,
              finishedAt: date,
            },
            requestedRef: "feat/nav",
            usedFallback: true,
            fallbackRef: "master",
            defaultRef: "master",
            projectWebUrl: project,
            sast: {
              availability: "available",
              detail: "Fixture partial: one report could not be parsed.",
              findings: [f1, ...filler, ...(more ? [f2] : [])],
              truncated: !more,
            },
            secretDetection: {
              availability: "forbidden",
              detail: "Fixture artifact authorization denied",
              findings: [],
              truncated: false,
            },
            codeQuality: {
              availability: "expired",
              detail: "Fixture reports expired",
              findings: [],
              truncated: false,
            },
          };
          return result as T;
        }
        case "forge_ci_run_page": {
          entry(command, args);
          expect(
            args?.repoPath === repo && [1, 2].includes(Number(args.page)),
            "Unexpected CI page scope",
          );
          return {
            runs:
              Number(args.page) === 1
                ? [...(dispatchDone ? [created] : []), failed, running]
                : [
                    {
                      ...failed,
                      displayTitle: "Fixture stale duplicate should not render",
                    },
                    passed,
                  ],
            totalCount: dispatchDone ? 4 : 3,
            hasMore: Number(args.page) === 1,
          } as T;
        }
        case "forge_ci_run_list":
          return [failed] as T;
        case "forge_ci_run_view": {
          entry(command, args);
          expect(
            args?.repoPath === repo &&
              ["101", "102", "103", "104"].includes(String(args.runId)),
            "Wrong pipeline target",
          );
          const r = [failed, running, passed, created].find(
            (x) => String(x.id) === args?.runId,
          )!;
          const detail: RunDetail = {
            ...r,
            jobs: r.id === 101 ? [failedJob] : r.id === 102 ? [runningJob] : [],
          };
          return detail as T;
        }
        case "forge_ci_job_logs": {
          entry(command, args);
          expect(
            args?.repoPath === repo && args.jobId === failedJob.id,
            "Unexpected CI log request (running job or rounded id)",
          );
          if (logsFail) throw Error("Synthetic job logs expired");
          return "Fixture exact archived lint log\nline two: synthetic detail" as T;
        }
        case "forge_ci_dispatch": {
          entry(command, args);
          expect(
            !dispatchDone &&
              args?.repoPath === repo &&
              args.workflow === "" &&
              args.gitRef === "fixture-branch" &&
              JSON.stringify(args.inputs) ===
                JSON.stringify({ FIXTURE_FLAG: "read-demo" }),
            "Unexpected pipeline execution identity or duplicate",
          );
          dispatchDone = true;
          return undefined as T;
        }
        case "git_todo_scan": {
          entry(command, args);
          expect(
            args?.repoPath === repo &&
              args.maxHits === 2000 &&
              Array.isArray(args.markers) &&
              args.markers.length > 0,
            "Wrong TODO scan scope",
          );
          if (todoFail) throw Error("Synthetic TODO scan unavailable");
          // The query key changes on a chip toggle. Hold its actual async
          // response on purpose so a negative-only DOM check can hit loading,
          // reproducing the hosted false-negative before rows have painted.
          if (
            narrowedTodoGate &&
            !(args.markers as string[]).includes("FIXME")
          ) {
            const gate = narrowedTodoGate;
            root.dataset.fixtureNarrowedTodoPending = "true";
            await gate;
            narrowedTodoGate = undefined;
            root.dataset.fixtureNarrowedTodoPending = "false";
          }
          return {
            items: todos.filter((t) =>
              (args.markers as string[]).includes(t.marker),
            ),
            truncated: false,
          } as T;
        }
        case "git_blame": {
          entry(command, args);
          expect(
            args?.repoPath === repo &&
              args.path === "src/fixture.ts" &&
              args.rev === null,
            "Wrong TODO excerpt target",
          );
          return fileLines.map(
            (content, i): BlameLine => ({
              lineNo: i + 1,
              hash: "d".repeat(40),
              author: "Fixture author",
              time: 1700000000,
              summary: "Fixture history",
              content,
            }),
          ) as T;
        }
        case "open_in_terminal": {
          entry(command, {
            path: args?.path,
            terminal: args?.terminal,
            program: args?.program,
            shellCommand: args?.command,
          });
          expect(
            args?.path === repo &&
              args.terminal === null &&
              args.program === null &&
              args.command === null,
            "Wrong terminal scope or unexpected shell command",
          );
          return undefined as T;
        }
        case "app_store_lock_acquire":
          return null as T;
        default:
          if (
            /^(forge_ci_(dispatch|run_cancel|run_rerun|job_rerun|job_play)|git_(commit|push|stage|reset|checkout|merge|rebase)|agent_session|agent_review|transcript_create|open_in_terminal|run_script)/.test(
              command,
            )
          )
            return reject("Unexpected fixture action: " + command);
          return baseTransport.invoke<T>(command, args);
      }
    },
  });
  queryClient.setDefaultOptions({ queries: { retry: false } });
  queryClient.setQueryData(settingsKeys.settings, settings);
  commitTheme(settings);
  root.dataset.appBrand = "giteverything";
  const { RepositoryView } = await import(
    "@/features/repository/RepositoryView"
  );
  const { useUiStore } = await import("@/lib/stores/ui");
  await new Promise<void>((onApplied) =>
    useUiStore
      .getState()
      .openRepo(
        { root: repo, name: "orbit-ui" },
        { tab: "changes", onApplied },
      ),
  );
  createRoot(document.getElementById("root")!).render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <PanelPortalBoundary>
          <main className="gd-desktop-shell fixed inset-0 flex min-w-0 flex-col overflow-clip">
            <RepositoryView />
            <ConfirmDialogHost />
            <Toaster position="bottom-right" theme="light" />
          </main>
        </PanelPortalBoundary>
      </TooltipProvider>
    </QueryClientProvider>,
  );
  root.dataset.fixtureReady = "true";
}
void mount();
