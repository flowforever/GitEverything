import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RunTaskPicker } from "@/features/scripts/RunTaskPicker";
import { TaskRunConfirm } from "@/features/scripts/TaskRunConfirm";
import { TasksPanel } from "@/features/scripts/TasksPanel";
import {
  hostRepoTasks,
  REPO_TASKS_CONTRIBUTION,
  REPO_TASKS_ID,
} from "@/lib/extensions/repo-task-adapter";
import { repoIdentityQueryOptions } from "@/lib/git/repo-identity-query";
import { scriptsKeys } from "@/lib/scripts/queries";
import { taskInScope, taskScopedElsewhere } from "@/lib/scripts/scope";
import type { ScriptsConfig, TaskDef } from "@/lib/scripts/types";
import { useTaskRunStore } from "@/lib/stores/taskRun";
import { useUiStore } from "@/lib/stores/ui";
import { installTransport } from "@/lib/transport";

// The unrelated editor is mounted by the panel even when closed. Keep its
// existing AI availability probe synthetic and disabled; the task action
// tests never consult credentials or invoke an AI provider.
vi.mock("@/lib/settings/queries", async (original) => ({
  ...(await original<typeof import("@/lib/settings/queries")>()),
  useAiEnabled: () => false,
  useAiConfigured: () => false,
}));

const REPO = "/fixture/repo";
const IDENTITY = "/fixture/repo/.git";
const OTHER = "/fixture/other";
const native = vi.fn();
const task = (
  id: string,
  scope: string,
  extra?: Partial<TaskDef>,
): TaskDef => ({
  id,
  name: `Task ${id}`,
  description: `Check ${id}`,
  interpreter: "bash",
  source: { kind: "inline", body: "printf fixture" },
  args: '--value "hello world"',
  argDocs: [{ arg: "--value", description: "Fixture argument" }],
  confirmBeforeRun: true,
  scope,
  runConfirmedIn: [],
  ...extra,
});
const scoped = task("scoped", IDENTITY);
const global = task("global", "global");
const foreign = task("foreign", OTHER);
const tasks = [scoped, global, foreign];
function makeClient(enabled = true) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const config: ScriptsConfig = { schemaVersion: 1, enabled, tasks };
  client.setQueryData(scriptsKeys.config, config);
  client.setQueryData(
    ["detected-interpreters"],
    new Map([["bash", { id: "bash", path: "/fixture/bin/bash" }]]),
  );
  client.setQueryData(repoIdentityQueryOptions(REPO).queryKey, IDENTITY);
  client.setQueryData(repoIdentityQueryOptions(OTHER).queryKey, OTHER);
  return client;
}
function snapshot(client: QueryClient) {
  return {
    config: client.getQueryData<ScriptsConfig>(scriptsKeys.config),
    repoPath: REPO,
    keys: [REPO, IDENTITY],
    settled: true,
  };
}
function mount(client: QueryClient, ui: React.ReactNode) {
  return render(
    <QueryClientProvider client={client}>
      <TooltipProvider>{ui}</TooltipProvider>
    </QueryClientProvider>,
  );
}
function Picker({ onClose }: { onClose?: () => void }) {
  const [open, setOpen] = useState(true);
  return (
    <RunTaskPicker
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        if (!value) onClose?.();
      }}
    />
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollIntoView ??= () => undefined;
  useUiStore.setState(useUiStore.getInitialState(), true);
  useUiStore.setState({ repoPath: REPO });
  useTaskRunStore.setState({ activeRun: null, pending: null });
  installTransport({
    invoke: async (command) => {
      native(command);
      throw new Error("Unexpected native action");
    },
  });
});

describe("host repo task contribution", () => {
  it("keeps catalog partition and search parity with original scope policy and has no discovery side effects", () => {
    const client = makeClient();
    const context = snapshot(client);
    expect(REPO_TASKS_CONTRIBUTION.contributes).toEqual([
      "repo.tools.tasks",
      "app.palette.runTask",
    ]);
    expect(Object.isFrozen(REPO_TASKS_CONTRIBUTION.contributes)).toBe(true);
    expect(() => hostRepoTasks.resolve("third-party.tasks")).toThrow();
    const adapter = hostRepoTasks.resolve(REPO_TASKS_ID);
    expect(adapter.catalog(context)).toEqual({
      inScope: tasks.filter((t) => taskInScope(t, context.keys)),
      elsewhere: tasks.filter((t) => taskScopedElsewhere(t, context.keys)),
    });
    expect(adapter.search(context, " CHECK GLOBAL ")).toEqual([global]);
    expect(adapter.search(context, "foreign")).toEqual([]);
    expect(adapter.catalog({ ...context, settled: false }).inScope).toEqual([]);
    expect(
      adapter.catalog({
        ...context,
        config: { ...context.config!, enabled: false },
      }).inScope,
    ).toEqual([]);
    expect(useTaskRunStore.getState().pending).toBeNull();
    expect(useTaskRunStore.getState().activeRun).toBeNull();
    expect(native).not.toHaveBeenCalled();
  });

  it("denies disabled, unknown, foreign, stale catalog, identity or epoch before Core", async () => {
    const adapter = hostRepoTasks.resolve(REPO_TASKS_ID);
    const client = makeClient();
    const context = snapshot(client);
    const epoch = useUiStore.getState().interactionEpoch;
    expect(await adapter.request(client, context, foreign.id, epoch)).toBe(
      false,
    );
    expect(await adapter.request(client, context, "missing", epoch)).toBe(
      false,
    );
    expect(await adapter.request(client, context, scoped.id, epoch + 1)).toBe(
      false,
    );
    client.setQueryData(repoIdentityQueryOptions(REPO).queryKey, OTHER);
    expect(await adapter.request(client, context, scoped.id, epoch)).toBe(
      false,
    );
    client.setQueryData(repoIdentityQueryOptions(REPO).queryKey, IDENTITY);
    client.setQueryData(scriptsKeys.config, {
      ...context.config!,
      tasks: [task("scoped", IDENTITY, { args: "different" }), global, foreign],
    });
    expect(await adapter.request(client, context, scoped.id, epoch)).toBe(
      false,
    );
    const invalidated = makeClient();
    const invalidatedSnapshot = snapshot(invalidated);
    await invalidated.invalidateQueries({ queryKey: scriptsKeys.config });
    expect(
      await adapter.request(invalidated, invalidatedSnapshot, scoped.id, epoch),
    ).toBe(false);
    const disabled = makeClient(false);
    expect(
      await adapter.request(disabled, snapshot(disabled), scoped.id, epoch),
    ).toBe(false);
    expect(useTaskRunStore.getState().pending).toBeNull();
    expect(useTaskRunStore.getState().activeRun).toBeNull();
    expect(native).not.toHaveBeenCalled();
  });

  it("delegates the existing file first-run and running-task replacement gates unchanged", async () => {
    const file = task("file", IDENTITY, {
      source: { kind: "file", path: "fixture.sh" },
      confirmBeforeRun: false,
    });
    const client = makeClient();
    client.setQueryData(scriptsKeys.config, {
      schemaVersion: 1,
      enabled: true,
      tasks: [file, scoped],
    } satisfies ScriptsConfig);
    installTransport({
      invoke: async <T,>(command: string, args?: Record<string, unknown>) => {
        native(command, args);
        if (command === "git_repo_identity" && args?.repoPath === REPO)
          return IDENTITY as T;
        throw new Error("Unexpected native action");
      },
    });
    const core = useTaskRunStore.getState();
    await core.request(file);
    const original = useTaskRunStore.getState().pending;
    expect(original).toEqual({ task: file, reason: "confirm", firstRun: true });
    core.cancelPending();
    const adapter = hostRepoTasks.resolve(REPO_TASKS_ID);
    const epoch = useUiStore.getState().interactionEpoch;
    expect(
      await adapter.request(client, snapshot(client), file.id, epoch),
    ).toBe(true);
    expect(useTaskRunStore.getState().pending).toEqual(original);
    core.cancelPending();
    useTaskRunStore.setState({
      activeRun: {
        task: file,
        args: file.args,
        token: 1,
        status: "running",
        code: null,
      },
    });
    expect(
      await adapter.request(client, snapshot(client), scoped.id, epoch),
    ).toBe(true);
    expect(useTaskRunStore.getState().pending).toEqual({
      task: scoped,
      reason: "replace",
      firstRun: false,
    });
    expect(useTaskRunStore.getState().activeRun?.task).toEqual(file);
    expect(native.mock.calls).toEqual([
      ["git_repo_identity", { repoPath: REPO }],
    ]);
  });

  it("panel explicit row click reaches the real Core confirmation and preserves per-run args", async () => {
    const client = makeClient();
    mount(
      client,
      <>
        <TasksPanel />
        <TaskRunConfirm />
      </>,
    );
    const row = await screen.findByRole("button", { name: /^Task scoped/ });
    expect(useTaskRunStore.getState().pending).toBeNull();
    fireEvent.click(row);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Run “Task scoped”/)).toBeVisible();
    expect(useTaskRunStore.getState().activeRun).toBeNull();
    fireEvent.change(
      within(dialog).getByRole("textbox", { name: "Arguments" }),
      {
        target: { value: '--safe "exact argument"' },
      },
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Run" }));
    expect(useTaskRunStore.getState().activeRun).toMatchObject({
      task: scoped,
      args: '--safe "exact argument"',
      status: "running",
    });
    expect(
      client.getQueryData<ScriptsConfig>(scriptsKeys.config)?.tasks[0]?.args,
    ).toBe(scoped.args);
    // No PTY view is mounted, so no actual process or native command can run.
    expect(native).not.toHaveBeenCalled();
  });

  it("existing Tasks row menu Run reaches the same confirmation, without starting a process", async () => {
    const client = makeClient();
    mount(
      client,
      <>
        <TasksPanel />
        <TaskRunConfirm />
      </>,
    );
    fireEvent.click(
      await screen.findByRole("button", {
        name: "More actions for Task global",
      }),
    );
    fireEvent.click(await screen.findByRole("menuitem", { name: "Run" }));
    expect(useTaskRunStore.getState().pending).toEqual({
      task: global,
      reason: "confirm",
      firstRun: false,
    });
    expect(useTaskRunStore.getState().activeRun).toBeNull();
    expect(native).not.toHaveBeenCalled();
  });

  it("palette search and Enter reaches the same real Core confirmation; Cancel starts nothing", async () => {
    const client = makeClient();
    mount(
      client,
      <>
        <Picker />
        <TaskRunConfirm />
      </>,
    );
    const input = await screen.findByRole("textbox", { name: "Search tasks" });
    fireEvent.change(input, { target: { value: "global" } });
    expect(screen.queryByRole("button", { name: /^Task scoped/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Task foreign/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Task global/ })).toBeVisible();
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() =>
      expect(useTaskRunStore.getState().pending?.task.id).toBe(global.id),
    );
    const cancel = await screen.findByRole("button", {
      name: "Cancel",
    });
    fireEvent.click(cancel);
    expect(useTaskRunStore.getState().pending).toBeNull();
    expect(useTaskRunStore.getState().activeRun).toBeNull();
    expect(native).not.toHaveBeenCalled();
  });

  it("disabled picker offers no task and deferred palette action is cancelled on repo switch", async () => {
    const disabled = mount(makeClient(false), <Picker />);
    expect(await screen.findByText("No matching tasks.")).toBeVisible();
    expect(screen.queryByRole("button", { name: /Task global/ })).toBeNull();
    disabled.unmount();
    const client = makeClient();
    mount(
      client,
      <Picker onClose={() => useUiStore.setState({ repoPath: OTHER })} />,
    );
    fireEvent.click(
      await screen.findByRole("button", { name: /^Task scoped/ }),
    );
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(useUiStore.getState().repoPath).toBe(OTHER);
    expect(useTaskRunStore.getState().pending).toBeNull();
    expect(useTaskRunStore.getState().activeRun).toBeNull();
    expect(native).not.toHaveBeenCalled();
  });
});
