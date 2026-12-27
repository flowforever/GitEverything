// @vitest-environment jsdom
// Real ChangesPanel + DiffViewer and real agent/Git query/transport adapters.
// The synthetic backend releases agent observations and Git snapshots
// independently: never set the selected file or query cache to produce proof.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AgentFileEvent } from "@/features/agent-progress/activity";
import { DiffViewer } from "@/features/diff/DiffViewer";
import { ChangesPanel } from "@/features/repository/ChangesPanel";
import { repoKeys } from "@/lib/git/queries/core";
import type { RepoStatus } from "@/lib/git/types";
import { loadSettings } from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { useUiStore } from "@/lib/stores/ui";
import {
  getTransport,
  installTransport,
  type Transport,
} from "@/lib/transport";
import { stubCanvas } from "./canvas-stub";

vi.mock("@/lib/settings/api", async (original) => ({
  ...(await original<typeof import("@/lib/settings/api")>()),
  loadSettings: vi.fn(),
}));

const REPO = "/fixture/same-name-worktree";
const FOREIGN = "/fixture/other/same-name-worktree";
const HEAD = "a".repeat(40);
const MANUAL = "manual.txt",
  FIRST = "a.txt",
  SECOND = "b.txt",
  OTHER = "foreign.txt";
const readKey = ["agent-progress", "events", REPO];
const originalTransport = getTransport();
let client: QueryClient;
let events: AgentFileEvent[], changed: string[];
let gate:
  | { promise: Promise<RepoStatus>; resolve: (state: RepoStatus) => void }
  | undefined;
let calls: Array<{ command: string; args?: Record<string, unknown> }>;
let unexpected: string[];
let failStatus = false;
let scopeEnabled = true;
function status(paths: readonly string[] = changed): RepoStatus {
  return {
    branch: {
      name: "main",
      oid: HEAD,
      detached: false,
      upstream: null,
      ahead: 0,
      behind: 0,
      upstreamGone: false,
      upstreamRemote: null,
      upstreamBranch: null,
      pushNameMismatch: false,
      upstreamIsRemoteDefault: false,
      pushRemote: null,
      pushBranch: null,
    },
    entries: paths.map((path) => ({
      path,
      staged: null,
      unstaged: "modified",
    })),
  };
}
function report(
  paths: string[],
  state: AgentFileEvent["status"] = "reported",
  toolUseId = "batch",
  worktreePath = REPO,
  timestamp = Date.now(),
): AgentFileEvent {
  return {
    provider: "codex",
    sessionId: "fixture-session",
    toolUseId,
    worktreePath,
    paths,
    status: state,
    timestamp,
  };
}
function diff(path: string) {
  return {
    filePath: path,
    text: `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-old\n+changed-${path}\n`,
    isBinary: false,
    isTruncated: false,
  };
}
function exactRepo(args?: Record<string, unknown>) {
  expect(args?.repoPath).toBe(REPO);
}
function readDiffPaths() {
  return calls
    .filter((c) => c.command === "git_diff_file")
    .map((c) => c.args?.filePath);
}
function holdGit() {
  let resolve!: (state: RepoStatus) => void;
  const promise = new Promise<RepoStatus>((r) => {
    resolve = r;
  });
  gate = { promise, resolve };
  return (paths: string[]) => {
    changed = paths;
    const pending = gate;
    gate = undefined;
    pending?.resolve(status(paths));
  };
}
async function tick(ms = 30) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}
async function publish(next: AgentFileEvent[]) {
  events = next;
  await act(async () => {
    await client.invalidateQueries({ queryKey: readKey, exact: true });
  });
}
async function publishGit(next: string[]) {
  changed = next;
  await act(async () => {
    await client.invalidateQueries({
      queryKey: repoKeys.status(REPO),
      exact: true,
    });
  });
}
const row = (path: string) =>
  document.querySelector(`[data-row="unstaged:${path}"]`);
const selected = () => useUiStore.getState().selectedFile?.path;
function renderPanel() {
  const view = render(
    <QueryClientProvider client={client}>
      <input aria-label="Keep user typing focus" />
      <ChangesPanel repoPath={REPO} active />
      <DiffViewer repoPath={REPO} />
    </QueryClientProvider>,
  );
  return view;
}
async function selectedDiff(path: string) {
  await waitFor(() => expect(selected()).toBe(path), { timeout: 4500 });
  await waitFor(() => expect(readDiffPaths()).toContain(path), {
    timeout: 4500,
  });
  await waitFor(
    () => {
      const panes = [
        ...document.querySelectorAll(`[data-diff-file-path="${path}"]`),
      ];
      expect(
        panes.some((p) => p.textContent?.includes(`changed-${path}`)),
      ).toBe(true);
    },
    { timeout: 4000 },
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  events = [report([FIRST], "pending", "before", REPO, Date.now() - 1000)];
  changed = [MANUAL];
  failStatus = false;
  scopeEnabled = true;
  gate = undefined;
  calls = [];
  unexpected = [];
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  vi.mocked(loadSettings).mockResolvedValue({
    ...DEFAULT_SETTINGS,
    hideAi: false,
    diffViewMode: "unified",
    changesViewMode: "list",
  });
  useUiStore.setState(
    {
      ...useUiStore.getInitialState(),
      view: "repo",
      repoPath: REPO,
      repoName: "fixture",
      repoTab: "changes",
      selectedFile: null,
    },
    true,
  );
  stubCanvas();
  Element.prototype.scrollIntoView ??= () => undefined;
  Range.prototype.getBoundingClientRect ??= () => new DOMRect();
  for (const [key, value] of Object.entries({
    clientWidth: 800,
    clientHeight: 600,
  }))
    Object.defineProperty(HTMLElement.prototype, key, {
      configurable: true,
      get: () => value,
    });
  const transport: Transport = {
    async invoke<T>(command: string, args?: Record<string, unknown>) {
      calls.push({ command, args });
      switch (command) {
        case "git_status":
          exactRepo(args);
          if (failStatus) throw Error("Synthetic failed Git status read");
          return (gate ? await gate.promise : status()) as T;
        case "git_working_line_stats":
          exactRepo(args);
          return {
            staged: [],
            unstaged: changed.map((path) => ({
              path,
              added: 1,
              deleted: 1,
              isBinary: false,
            })),
          } as T;
        case "forge_status":
          exactRepo(args);
          return {
            installed: false,
            authenticated: false,
            provider: "github",
          } as T;
        case "git_default_branch":
          exactRepo(args);
          return "main" as T;
        case "read_repo_syntax":
          exactRepo(args);
          return null as T;
        case "git_repo_identity":
          exactRepo(args);
          return "/fixture/common/.git" as T;
        case "git_stash_count":
          exactRepo(args);
          return 0 as T;
        case "git_op_state":
          exactRepo(args);
          return {
            merging: false,
            rebasing: false,
            cherryPicking: false,
            reverting: false,
            editPaused: false,
            rebaseStop: null,
          } as T;
        case "agent_progress_settings":
          return {
            scopeRoots: [REPO],
            autoTrackRegistered: false,
            providers: [
              {
                provider: "codex",
                configPath: "/fixture/hooks.json",
                installed: true,
                lastEventAt: Date.now(),
              },
            ],
          } as T;
        case "agent_progress_read":
          exactRepo(args);
          return { scopeEnabled, events: structuredClone(events) } as T;
        case "git_diff_file": {
          exactRepo(args);
          const path = String(args?.filePath);
          expect(changed).toContain(path);
          expect(args?.staged).toBe(false);
          expect(args?.untracked).toBe(false);
          return diff(path) as T;
        }
        case "git_file_base64": {
          exactRepo(args);
          const p = String(args?.filePath ?? args?.path);
          const bytes =
            args?.rev === "HEAD" || args?.rev === ":0"
              ? "old\n"
              : `changed-${p}\n`;
          return {
            base64: btoa(bytes),
            mime: null,
            size: bytes.length,
            tooLarge: false,
          } as T;
        }
        case "secret_get":
        case "get_secret":
          return null as T;
        case "record_diagnostic_event":
        case "record_diagnostic":
          return undefined as T;
        default:
          unexpected.push(command);
          throw Error("Unexpected fixture command " + command);
      }
    },
  };
  installTransport(transport);
});
afterEach(() => {
  gate?.resolve(status());
  gate = undefined;
  cleanup();
  client.clear();
  useUiStore.setState(useUiStore.getInitialState(), true);
  installTransport(originalTransport);
  for (const key of ["clientWidth", "clientHeight"])
    Reflect.deleteProperty(HTMLElement.prototype, key);
});

it("actual Changes follows each independently Git-confirmed file in order without moving user focus or following a foreign checkout", async () => {
  const user = userEvent.setup();
  renderPanel();
  await waitFor(() => expect(row(MANUAL)).not.toBeNull());
  expect(await screen.findByText(/Editing in this worktree/)).toBeVisible();
  expect(row(FIRST)).toBeNull();
  await user.click(row(MANUAL) as Element);
  await selectedDiff(MANUAL);
  const focus = screen.getByRole("textbox", { name: "Keep user typing focus" });
  await user.click(focus);
  await tick();
  const readsBeforeReport = calls.filter(
    (c) => c.command === "git_status",
  ).length;
  const agentReadsBefore = calls.filter(
    (c) => c.command === "agent_progress_read",
  ).length;
  const release = holdGit();
  await publish([
    report([SECOND, FIRST]),
    report([OTHER], "reported", "foreign", FOREIGN),
  ]);
  // Agent report has reached the real reader, but Git has not returned a
  // new snapshot. No invented file row, selection or diff can appear.
  await waitFor(() =>
    expect(
      calls.filter((c) => c.command === "git_status").length,
    ).toBeGreaterThan(readsBeforeReport),
  );
  expect(
    calls.filter((c) => c.command === "agent_progress_read").length,
  ).toBeGreaterThan(agentReadsBefore);
  expect(selected()).toBe(MANUAL);
  expect(row(FIRST)).toBeNull();
  expect(readDiffPaths()).not.toContain(FIRST);
  expect(readDiffPaths()).not.toContain(SECOND);
  expect(focus).toHaveFocus();
  await tick();
  await act(async () => release([MANUAL, FIRST, SECOND, OTHER]));
  await selectedDiff(FIRST);
  expect(row(FIRST)).toHaveAttribute("data-agent-followed", "true");
  expect(readDiffPaths()).not.toContain(SECOND);
  expect(focus).toHaveFocus();
  await selectedDiff(SECOND);
  expect(row(SECOND)).toHaveAttribute("data-agent-followed", "true");
  expect(row(FIRST)).not.toHaveAttribute("data-agent-followed");
  expect(row(OTHER)).toBeInTheDocument();
  expect(row(OTHER)).not.toHaveAttribute("data-agent-followed");
  expect(focus).toHaveFocus();
  expect(readDiffPaths()).not.toContain(OTHER);
  expect(readDiffPaths().indexOf(FIRST)).toBeLessThan(
    readDiffPaths().indexOf(SECOND),
  );
  expect(unexpected, JSON.stringify(unexpected)).toEqual([]);
}, 15000);

it("actual Follow latest switch retains manual selection while off, does not replay old reports after re-enable and follows only a new Git-confirmed report", async () => {
  const user = userEvent.setup();
  renderPanel();
  await waitFor(() => expect(row(MANUAL)).not.toBeNull());
  await user.click(row(MANUAL) as Element);
  await selectedDiff(MANUAL);
  await user.click(await screen.findByText("Codex"));
  const follow = screen.getByRole("switch", { name: "Follow latest" });
  expect(follow).toHaveAttribute("aria-checked", "true");
  await user.click(follow);
  expect(follow).toHaveAttribute("aria-checked", "false");
  await tick();
  const disabledReport = report([FIRST], "reported", "while-disabled");
  await publish([disabledReport]);
  await publishGit([MANUAL, FIRST]);
  await waitFor(() => expect(row(FIRST)).not.toBeNull());
  expect(selected()).toBe(MANUAL);
  expect(readDiffPaths()).not.toContain(FIRST);
  await user.click(follow);
  expect(follow).toHaveAttribute("aria-checked", "true");
  await publishGit([MANUAL, FIRST]);
  await tick();
  expect(selected()).toBe(MANUAL);
  expect(readDiffPaths()).not.toContain(FIRST);
  await publish([disabledReport, report([SECOND], "reported", "fresh")]);
  await publishGit([MANUAL, FIRST, SECOND]);
  await selectedDiff(SECOND);
  expect(readDiffPaths()).not.toContain(FIRST);
  expect(follow).toHaveFocus();
  expect(unexpected, JSON.stringify(unexpected)).toEqual([]);
}, 15000);

it("actual Changes keeps selection on a stale failed Git read and follows the exact reported path only after a successful new Git status", async () => {
  const user = userEvent.setup();
  changed = [MANUAL, FIRST];
  renderPanel();
  await waitFor(() => expect(row(FIRST)).not.toBeNull());
  await user.click(row(MANUAL) as Element);
  await selectedDiff(MANUAL);
  const focus = screen.getByRole("textbox", { name: "Keep user typing focus" });
  await user.click(focus);
  await tick();
  failStatus = true;
  await publish([report([FIRST], "reported", "failed-git")]);
  await waitFor(() =>
    expect(client.getQueryState(repoKeys.status(REPO))?.status).toBe("error"),
  );
  // Retained older Git row isn't new evidence for this later tool report.
  expect(row(FIRST)).toBeInTheDocument();
  expect(selected()).toBe(MANUAL);
  expect(readDiffPaths()).not.toContain(FIRST);
  expect(focus).toHaveFocus();
  failStatus = false;
  await publishGit([MANUAL, FIRST]);
  await selectedDiff(FIRST);
  expect(focus).toHaveFocus();
  expect(unexpected, JSON.stringify(unexpected)).toEqual([]);
}, 15000);

it("actual Changes stops activity and automatic file selection when the checkout observation scope is disabled despite later confirmed Git changes", async () => {
  const user = userEvent.setup();
  renderPanel();
  await waitFor(() => expect(row(MANUAL)).not.toBeNull());
  expect(await screen.findByText(/Editing in this worktree/)).toBeVisible();
  await user.click(row(MANUAL) as Element);
  await selectedDiff(MANUAL);
  const focus = screen.getByRole("textbox", { name: "Keep user typing focus" });
  await user.click(focus);
  await tick();
  scopeEnabled = false;
  await publish([report([FIRST], "reported", "outside-scope")]);
  await waitFor(() =>
    expect(screen.queryByText(/Editing in this worktree/)).toBeNull(),
  );
  expect(screen.queryByText(/Recent agent activity/)).toBeNull();
  await publishGit([MANUAL, FIRST]);
  await waitFor(() => expect(row(FIRST)).not.toBeNull());
  expect(selected()).toBe(MANUAL);
  expect(readDiffPaths()).not.toContain(FIRST);
  expect(row(FIRST)).not.toHaveAttribute("data-agent-followed");
  expect(focus).toHaveFocus();
  expect(unexpected, JSON.stringify(unexpected)).toEqual([]);
}, 15000);
