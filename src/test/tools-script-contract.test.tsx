import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { TaskRunConfirm } from "@/features/scripts/TaskRunConfirm";
import { TaskRunView } from "@/features/scripts/TaskRunView";
import { TasksPanel } from "@/features/scripts/TasksPanel";
import { openInTerminal } from "@/lib/git/api";
import { loadScripts } from "@/lib/scripts/store";
import type { TaskDef } from "@/lib/scripts/types";
import { useTaskRunStore } from "@/lib/stores/taskRun";
import { useUiStore } from "@/lib/stores/ui";
import { installTransport } from "@/lib/transport";

const state = vi.hoisted(() => new Map<string, unknown>());
const terminal = vi.hoisted(() => vi.fn());
const wire = vi.hoisted(() => vi.fn());
vi.mock("@/lib/plugin-store", () => ({
  memoizedStoreLoader: () => async () => ({
    get: async (k: string) => structuredClone(state.get(k)),
    set: async (k: string, v: unknown) => {
      state.set(k, structuredClone(v));
    },
    save: async () => undefined,
  }),
  reloadToleratingEmptyStore: async () => undefined,
}));
vi.mock("@/lib/app-store-lock", () => ({
  withAppStoreLock: (_file: string, fn: () => Promise<unknown>) => fn(),
}));
vi.mock("@/lib/plugin-store-rollback", () => ({
  writeWithRollback: (_store: unknown, fn: () => Promise<unknown>) => fn(),
}));
vi.mock("@/lib/git/repo-identity", async (original) => ({
  ...(await original<typeof import("@/lib/git/repo-identity")>()),
  repoIdentity: async (path: string) => path,
  repoIdentityStrict: async (path: string) => path,
}));
vi.mock("@/features/terminal/Terminal", () => ({
  Terminal: (props: unknown) => {
    terminal(props);
    return <div>Fixture PTY boundary</div>;
  },
}));
const repo = "/fixture/alpha";
const task: TaskDef = {
  id: "fixture-task",
  name: "Fixture task",
  description: "Run fixture inspection",
  interpreter: "bash",
  source: { kind: "file", path: "scripts/inspect.sh" },
  args: "--preview",
  argDocs: [{ arg: "--preview", description: "Preview only" }],
  confirmBeforeRun: false,
  scope: repo,
  runConfirmedIn: [],
};
const foreign: TaskDef = {
  ...task,
  id: "foreign",
  name: "Foreign task",
  scope: "/fixture/beta",
};
function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <TasksPanel />
        <TaskRunConfirm />
        <TaskRunView />
      </TooltipProvider>
    </QueryClientProvider>,
  );
}
const active = () => useTaskRunStore.getState().activeRun;
beforeEach(() => {
  terminal.mockClear();
  wire.mockClear();
  state.clear();
  state.set("config", { enabled: true, tasks: [task, foreign] });
  useUiStore.setState(useUiStore.getInitialState(), true);
  useUiStore.getState().openRepo({ root: repo, name: "alpha" });
  useTaskRunStore.setState({ activeRun: null, pending: null });
  installTransport({
    invoke: async <T,>(command: string, args?: Record<string, unknown>) => {
      wire(command, args);
      if (command === "resolve_task_script")
        return { path: repo + "/scripts/inspect.sh", exists: true } as T;
      if (command === "pty_close" || command === "open_in_terminal")
        return undefined as T;
      throw Error("Unexpected fixture wire operation " + command);
    },
  });
});
it("scopes task registration, confirms first file run, retains defaults, and sends exact argv only to synthetic PTY", async () => {
  mount();
  const row = await screen.findByRole("button", { name: /^Fixture task/ });
  expect(screen.queryByRole("button", { name: /Foreign task/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Other repositories/ }));
  const foreignRow = screen.getByRole("button", { name: /^Foreign task/ });
  expect(foreignRow).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(foreignRow);
  expect(active()).toBeNull();
  expect(terminal).not.toHaveBeenCalled();
  expect(active()).toBeNull();
  expect(terminal).not.toHaveBeenCalled();
  fireEvent.click(row);
  expect(
    await screen.findByRole("heading", { name: "Run “Fixture task”?" }),
  ).toBeVisible();
  await waitFor(() =>
    expect(screen.getByRole("dialog").textContent).toContain(
      repo + "/scripts/inspect.sh",
    ),
  );
  expect(wire).toHaveBeenCalledWith("resolve_task_script", {
    cwd: repo,
    path: "scripts/inspect.sh",
  });
  expect(terminal).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(active()).toBeNull();
  expect(terminal).not.toHaveBeenCalled();
  expect((await loadScripts()).tasks[0].runConfirmedIn).toEqual([]);
  fireEvent.click(row);
  await screen.findByRole("heading", { name: "Run “Fixture task”?" });
  fireEvent.change(screen.getByLabelText("Arguments"), {
    target: { value: '--label "hello world" | $FIXTURE' },
  });
  fireEvent.click(screen.getByRole("button", { name: "Run" }));
  await screen.findByText("Fixture PTY boundary");
  expect(terminal).toHaveBeenLastCalledWith(
    expect.objectContaining({
      cwd: repo,
      kind: "task",
      interpreter: "bash",
      path: "scripts/inspect.sh",
      body: undefined,
      args: ["--label", "hello world", "|", "$FIXTURE"],
    }),
  );
  expect(await screen.findByText("Running")).toBeVisible();
  await waitFor(async () =>
    expect((await loadScripts()).tasks[0]).toMatchObject({
      args: "--preview",
      runConfirmedIn: [repo],
    }),
  );
  const run = active()!;
  fireEvent.click(screen.getByRole("button", { name: "Stop" }));
  expect(wire).toHaveBeenCalledWith("pty_close", {
    id: "task:fixture-task:" + run.token,
  });
  // The simulated PTY return drives real UI status; no executed process is claimed.
  await act(async () => terminal.mock.lastCall![0].onExit(7));
  expect(await screen.findByText("Exited · 7")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Rerun" }));
  await waitFor(() => expect(active()?.token).not.toBe(run.token));
  act(() => useTaskRunStore.getState().markExited(run.token, 0));
  expect(active()?.status).toBe("running");
  act(() =>
    useUiStore.getState().openRepo({ root: "/fixture/beta", name: "beta" }),
  );
  expect(active()).toBeNull();
  expect(terminal.mock.calls.every(([p]) => p.cwd === repo)).toBe(true);
});
it("opens terminal only on explicit exact checkout call without interpolating a command", async () => {
  expect(wire).not.toHaveBeenCalled();
  await openInTerminal(repo);
  expect(wire).toHaveBeenCalledExactlyOnceWith("open_in_terminal", {
    path: repo,
    terminal: null,
    program: null,
    command: null,
  });
});
