import { QueryClientProvider } from "@tanstack/react-query";
import type { Channel } from "@tauri-apps/api/core";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import "@/App.css";
import "@git-diff-view/react/styles/diff-view.css";
import { ConfirmDialogHost } from "@/components/confirm-dialog-host";
import { PanelPortalBoundary } from "@/components/panel-portal";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AutomationHistoryDialogHost } from "@/features/automations/AutomationHistoryDialog";
import {
  CommandPalette,
  useCommandPalette,
} from "@/features/shortcuts/CommandPalette";
import type { ReviewEvent } from "@/lib/ai/agent";
import type { BlameLine, ForgeStatus, TodoScanItem } from "@/lib/git/types";
import type { RunDetail, RunJob, WorkflowRun } from "@/lib/github/actions";
import type {
  GlFindingsOut,
  GlSecureFindingOut,
} from "@/lib/gitlab/security-findings";
import { useHotkeyAction, useHotkeysListener } from "@/lib/hotkeys/hotkeys";
import type { PtyEvent } from "@/lib/pty";
import type { LocalPr } from "@/lib/pulls/local";
import { queryClient } from "@/lib/query-client";
import type { TaskDef } from "@/lib/scripts/types";
import { settingsKeys } from "@/lib/settings/queries";
import { commitTheme } from "@/lib/theme";
import { getTransport, installTransport } from "@/lib/transport";

async function mount() {
  const { repo, settings: baseSettings } = await import(
    "./tools-integrations-journey-fixture-data"
  );
  const baseTransport = getTransport();
  const root = document.documentElement;
  const query = new URLSearchParams(location.search);
  const paletteFocusDemo = query.has("palette-focus-demo");
  const settings = {
    ...baseSettings,
    theme:
      query.get("theme") === "dark" ? ("dark" as const) : ("light" as const),
    defaultAgent: "codex" as const,
    agentDefaults: { codex: { model: "fixture-model", effort: "" as const } },
    reviewAi: {
      ...baseSettings.reviewAi,
      provider: "codex-cli" as const,
      model: "fixture-model",
      cliRepoAware: false,
    },
    autoFetch: false,
    terminal: "",
    terminalPath: "",
    terminalCommand: "",
  };
  const task: TaskDef = {
    id: "fixture-task",
    name: "Fixture task",
    description: "Run fixture inspection",
    interpreter: "bash",
    source: { kind: "file", path: "scripts/inspect.sh" },
    args: "--preview",
    argDocs: [],
    confirmBeforeRun: false,
    scope: repo,
    runConfirmedIn: [],
  };
  const scripts = {
    enabled: true,
    tasks: [
      task,
      { ...task, id: "foreign", name: "Foreign task", scope: "/fixture/beta" },
    ],
  };
  const ptyIds = new Set<string>();
  const mainRepo = "/synthetic/orbit-ui";
  const localPr: LocalPr = {
    id: "fixture-local-pr",
    title: "Fixture local PR",
    body: "synthetic",
    base: "master",
    head: "feat/nav",
    status: "open",
    approved: false,
    labels: [],
    comments: [],
    createdAt: "2026-12-26T10:00:00Z",
  };
  const otherPr: LocalPr = {
    ...localPr,
    id: "fixture-other-pr",
    title: "Fixture unrelated PR",
    head: "feat/other",
  };
  const automationConfig = {
    schemaVersion: 2,
    lifecycles: { "pr-sync": { actions: { general: { enabled: true } } } },
    repos: {},
  };
  let claimed = false;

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
          data:
            name === "settings.json"
              ? { settings }
              : name === "scripts.json"
                ? { config: structuredClone(scripts) }
                : name === "automations.json"
                  ? { config: structuredClone(automationConfig) }
                  : name === "local-prs.json"
                    ? { [mainRepo]: structuredClone([localPr, otherPr]) }
                    : {},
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
            if (
              paletteFocusDemo &&
              s.name === "settings.json" &&
              key === "settings"
            )
              entry("fixture_hotkey_settings_write", {
                value: structuredClone(args.value),
              });
            if (s.name === "local-prs.json")
              entry("fixture_local_pr_write", {
                key,
                value: structuredClone(args.value),
              });
            if (s.name === "automation-history.json")
              entry("fixture_automation_history_write", {
                key,
                value: structuredClone(args.value),
              });
            if (s.name === "scripts.json" && key === "config")
              entry("fixture_scripts_config_saved", {
                config: structuredClone(args.value),
              });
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
  const callbacks = (
    window as unknown as {
      __TAURI_INTERNALS__: { runCallback(id: number, data: unknown): void };
    }
  ).__TAURI_INTERNALS__;
  let research:
    | {
        id: string;
        channel: Channel<ReviewEvent>;
        index: number;
        resolve: (v: ReviewEvent | null) => void;
      }
    | undefined;
  const sendResearch = (
    r: NonNullable<typeof research>,
    message: ReviewEvent,
  ) => callbacks.runCallback(r.channel.id, { index: r.index++, message });
  const finishResearch = (terminal: ReviewEvent | null) => {
    const r = research;
    expect(r, "no active research");
    if (terminal) sendResearch(r, terminal);
    callbacks.runCallback(r.channel.id, { index: r.index, end: true });
    research = undefined;
    r.resolve(terminal);
  };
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
      case "research-done": {
        const r = research;
        expect(r, "no active research");
        const suffix =
          "\n\n# Fixture report\n\nRead-only result from https://example.test/fixture";
        sendResearch(r, { kind: "delta", text: suffix });
        finishResearch({
          kind: "done",
          text: "Fixture partial research" + suffix,
          isError: false,
          costUsd: 0.02,
        });
        break;
      }
      case "research-error":
        finishResearch({
          kind: "error",
          message: "Fixture research denied",
          partialText: null,
          timedOut: false,
        });
        break;
      case "research-late-done":
        finishResearch({
          kind: "done",
          text: "# Must not restore cancelled report",
          isError: false,
          costUsd: null,
        });
        break;
      case "automation-delete-target":
      case "automation-restore-target": {
        const storesForPr = [...stores.values()].filter(
          (s) => s.name === "local-prs.json",
        );
        expect(
          storesForPr.length === 1,
          "fixture local PR store not loaded once",
        );
        const d = storesForPr[0].data;
        const prs = d[mainRepo] as LocalPr[];
        expect(
          prs.some((x) => x.id === otherPr.id),
          "unrelated local PR lost",
        );
        d[mainRepo] =
          (event as CustomEvent<string>).detail === "automation-delete-target"
            ? prs.filter((x) => x.id !== localPr.id)
            : [
                structuredClone(localPr),
                ...prs.filter((x) => x.id !== localPr.id),
              ];
        break;
      }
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
        case "extension_list":
          expect(
            args === undefined ||
              (typeof args === "object" &&
                args !== null &&
                !Array.isArray(args) &&
                Object.keys(args).length === 0),
            "Unexpected extension registry read arguments",
          );
          entry("fixture_read_extension_registry");
          return { developerMode: false, plugins: [] } as T;
        case "git_commit_authors":
          if (paletteFocusDemo) {
            expect(
              args?.repoPath === repo,
              "Unexpected commit author checkout",
            );
            entry("fixture_read_commit_authors", args);
            return [] as T;
          }
          return reject("Unexpected fixture action: " + command);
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
        case "resolve_task_script":
          entry(command, args);
          expect(
            args?.cwd === repo && args.path === "scripts/inspect.sh",
            "wrong script scope",
          );
          return { path: repo + "/scripts/inspect.sh", exists: true } as T;
        case "pty_open": {
          const id = String(args?.id),
            o = args?.opts as Record<string, unknown>;
          entry(command, { id, opts: o });
          expect(
            !ptyIds.has(id) &&
              o.kind === "task" &&
              o.cwd === repo &&
              o.interpreter === "bash" &&
              o.path === "scripts/inspect.sh" &&
              o.body === undefined &&
              JSON.stringify(o.args) ===
                JSON.stringify(["--label", "hello world", "|", "$FIXTURE"]) &&
              JSON.stringify(o.ports) === "[]",
            "wrong task argv or checkout",
          );
          ptyIds.add(id);
          const c = args?.onEvent as Channel<PtyEvent>;
          queueMicrotask(() => {
            callbacks.runCallback(c.id, {
              index: 0,
              message: {
                type: "output",
                data: btoa("Fixture script output\r\n"),
              },
            });
            callbacks.runCallback(c.id, {
              index: 1,
              message: { type: "exit", code: 7 },
            });
            callbacks.runCallback(c.id, { index: 2, end: true });
          });
          return undefined as T;
        }
        case "pty_resize":
        case "pty_close":
          entry(command, args);
          expect(ptyIds.has(String(args?.id)), "unknown PTY");
          return undefined as T;
        case "pty_write":
          return reject("unexpected PTY input");
        case "read_repo_instructions":
          expect(args?.repoPath === repo, "wrong read repo");
          return null as T;
        case "agent_detect":
          return {
            found: true,
            authed: "authed",
            path: "/fixture/agent",
            version: "fixture",
          } as T;
        case "agent_models":
          return ["fixture-model"] as T;
        case "agent_session": {
          const { onEvent, ...safe } = args ?? {};
          entry(command, safe);
          expect(
            !research &&
              args?.worktreePath === repo &&
              args.readOnly === true &&
              args.web === true &&
              args.isolation === "worktree" &&
              args.resume === false &&
              /Fixture (investigation|failure|cancel)/.test(
                String(args.userPrompt),
              ),
            "wrong research entry",
          );
          return new Promise<ReviewEvent | null>((resolve) => {
            const r = {
              id: String(args.sessionId),
              channel: onEvent as Channel<ReviewEvent>,
              index: 0,
              resolve,
            };
            research = r;
            sendResearch(r, { kind: "nativeSession", id: "fixture-" + r.id });
            sendResearch(r, {
              kind: "tool",
              tool: "read",
              target: "src/fixture.ts",
            });
            sendResearch(r, {
              kind: "delta",
              text: "Fixture partial research",
            });
          }) as Promise<T>;
        }
        case "agent_review_cancel":
          entry(command, args);
          expect(
            research && args?.reviewId === research.id,
            "wrong cancellation target",
          );
          return undefined as T;
        case "research_save_report":
          entry(command, args);
          expect(
            args?.repoPath === repo &&
              args.dir === ".gitdesktop/research" &&
              String(args.content).includes("https://example.test/fixture"),
            "wrong report write",
          );
          return ".gitdesktop/research/fixture-report.md" as T;
        case "git_branch_tips": {
          entry(command, args);
          expect(
            args?.repoPath === repo &&
              Array.isArray(args.branches) &&
              args.branches.every((x) =>
                ["feat/nav", "master", "feat/other"].includes(String(x)),
              ),
            "wrong automation branch tip scope",
          );
          return Object.fromEntries(
            (args.branches as string[]).map((x) => [
              x,
              x === "feat/nav"
                ? "a".repeat(40)
                : x === "master"
                  ? "b".repeat(40)
                  : "c".repeat(40),
            ]),
          ) as T;
        }
        case "git_branch_diff":
          entry(command, args);
          expect(
            args?.repoPath === repo &&
              args.base === "master" &&
              args.compare === "feat/nav" &&
              typeof args.maxBytes === "number" &&
              args.maxBytes > 0,
            "wrong automation review diff scope",
          );
          return {
            text: "diff --git a/src/fixture.ts b/src/fixture.ts\n--- a/src/fixture.ts\n+++ b/src/fixture.ts\n@@ -1 +1 @@\n-const fixture = false;\n+const fixture = true;\n",
            truncated: false,
            files: [
              { path: "src/fixture.ts", added: 1, deleted: 1, isBinary: false },
            ],
            excludedFiles: 0,
            unreadableFiles: 0,
          } as T;
        case "claim_automation_run":
          entry(command, args);
          expect(
            !claimed &&
              args?.repoKey === mainRepo &&
              args.target === localPr.id &&
              args.headSha === "a".repeat(40) &&
              args.action === "general",
            "wrong exact automation claim or duplicate",
          );
          claimed = true;
          return true as T;
        case "release_automation_claim":
        case "touch_automation_claim":
          entry(command, args);
          expect(
            claimed &&
              args?.repoKey === mainRepo &&
              args.target === localPr.id &&
              args.headSha === "a".repeat(40) &&
              args.action === "general",
            "wrong automation claim maintenance",
          );
          return undefined as T;
        case "agent_review": {
          const { onEvent, ...safe } = args ?? {};
          entry(command, safe);
          expect(
            claimed &&
              args?.kind === "codex" &&
              args.repoPath === repo &&
              args.repoAware === false &&
              String(args.userPrompt).includes(localPr.title) &&
              String(args.userPrompt).includes("+const fixture = true;"),
            "wrong automation review provider or diff",
          );
          const channel = onEvent as Channel<ReviewEvent>;
          const terminal: ReviewEvent = {
            kind: "done",
            text: "## Findings\n\nFixture review did not identify a bug in the supplied change.",
            isError: false,
            costUsd: null,
          };
          callbacks.runCallback(channel.id, { index: 0, message: terminal });
          callbacks.runCallback(channel.id, { index: 1, end: true });
          return terminal as T;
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
  const SettingsScreen = paletteFocusDemo
    ? (await import("@/features/settings/SettingsScreen")).SettingsScreen
    : null;
  function FixtureWorkspace() {
    const view = useUiStore((s) => s.view);
    return paletteFocusDemo && view === "settings" && SettingsScreen ? (
      <SettingsScreen />
    ) : (
      <RepositoryView />
    );
  }
  function PaletteSettingsHotkey() {
    useHotkeyAction("open-settings", () =>
      useUiStore.getState().openSettings("keyboard"),
    );
    return null;
  }
  function FixturePalette() {
    const palette = useCommandPalette();
    useHotkeysListener();
    useHotkeyAction("command-palette", palette.show);
    return (
      <CommandPalette
        open={palette.open}
        onOpenChange={palette.onOpenChange}
        origin={palette.origin}
      />
    );
  }
  createRoot(document.getElementById("root")!).render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <PanelPortalBoundary>
          <main className="gd-desktop-shell fixed inset-0 flex min-w-0 flex-col overflow-clip">
            {paletteFocusDemo ? <FixtureWorkspace /> : <RepositoryView />}
            <ConfirmDialogHost />
            <FixturePalette />
            {paletteFocusDemo && <PaletteSettingsHotkey />}
            <AutomationHistoryDialogHost />
            <Toaster position="bottom-right" theme="light" />
          </main>
        </PanelPortalBoundary>
      </TooltipProvider>
    </QueryClientProvider>,
  );
  root.dataset.fixtureReady = "true";
}
void mount();
