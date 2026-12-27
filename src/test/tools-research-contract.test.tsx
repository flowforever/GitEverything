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
import { ResearchComposer } from "@/features/research/ResearchView";
import { useResearchStore } from "@/features/research/store";
import type { AgentSessionArgs } from "@/lib/ai/agent";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { installTransport } from "@/lib/transport";

const agent = vi.hoisted(() => ({
  run: vi.fn(),
  cancel: vi.fn(),
  save: vi.fn(),
  persist: vi.fn(),
}));
vi.mock("@/lib/ai/agent", async (original) => ({
  ...(await original<typeof import("@/lib/ai/agent")>()),
  runAgentSession: agent.run,
  cancelAgentSession: agent.cancel,
}));
vi.mock("@/features/research/persistence", () => ({
  loadPersistedResearch: async () => [],
  savePersistedResearch: agent.persist,
}));
vi.mock("@/lib/git/api", async (original) => ({
  ...(await original<typeof import("@/lib/git/api")>()),
  readRepoInstructions: async () => null,
}));
vi.mock("@/lib/settings/api", async (original) => ({
  ...(await original<typeof import("@/lib/settings/api")>()),
  loadSettings: async () => DEFAULT_SETTINGS,
}));
vi.mock("@/lib/notifications/emit", () => ({ emitNotification: vi.fn() }));
const repo = "/fixture/research-repo";
const run = () => useResearchStore.getState().runs[0];
beforeEach(() => {
  agent.run.mockReset();
  agent.cancel.mockReset().mockResolvedValue(undefined);
  agent.save
    .mockReset()
    .mockResolvedValue(".gitdesktop/research/fixture-report.md");
  agent.persist.mockReset().mockResolvedValue(undefined);
  useResearchStore.setState({
    runs: [],
    activeResearchId: null,
    hydrated: true,
    pendingResearchSeed: null,
  });
  installTransport({
    invoke: async <T,>(command: string, args?: Record<string, unknown>) => {
      if (command === "research_save_report")
        return (await agent.save(args)) as T;
      throw Error("Unexpected synthetic research command " + command);
    },
  });
});
function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(settingsKeys.settings, { ...DEFAULT_SETTINGS });
  render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <ResearchComposer repoPath={repo} seed={null} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
}
it("starts Research only on explicit submit in read-only repo scope and saves the cited report only on request", async () => {
  const report =
    "# Fixture report\n\nRead-only result from https://example.test/fixture";
  agent.run.mockImplementationOnce(async (args: AgentSessionArgs) => {
    args.onEvent({ kind: "nativeSession", id: "fixture-native" });
    args.onEvent({ kind: "tool", tool: "read", target: "src/fixture.ts" });
    args.onEvent({ kind: "delta", text: "# Fixture report\n" });
    args.onEvent({ kind: "done", text: report, isError: false, costUsd: 0.02 });
    return null;
  });
  mount();
  expect(screen.getByRole("button", { name: "Research" })).toBeDisabled();
  expect(agent.run).not.toHaveBeenCalled();
  expect(agent.save).not.toHaveBeenCalled();
  fireEvent.change(
    screen.getByRole("textbox", { name: "Describe a topic to research" }),
    { target: { value: "Fixture investigation" } },
  );
  expect(agent.run).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Research" }));
  await waitFor(() =>
    expect(run()?.report?.report).toContain("Read-only result"),
  );
  expect(agent.run).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      worktreePath: repo,
      readOnly: true,
      web: true,
      resume: false,
      userPrompt: expect.stringContaining("Fixture investigation"),
    }),
  );
  expect(run()).toMatchObject({
    repoPath: repo,
    nativeSessionId: "fixture-native",
    generating: false,
    costUsd: 0.02,
  });
  expect(agent.save).not.toHaveBeenCalled();
  await act(async () => {
    await useResearchStore.getState().saveReport(run().id);
  });
  expect(agent.save).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      repoPath: repo,
      dir: ".gitdesktop/research",
      content: expect.stringContaining("https://example.test/fixture"),
    }),
  );
  expect(run().reportPath).toBe(".gitdesktop/research/fixture-report.md");
});
it("preserves failed research partial without a report, and cancels only the exact active research session", async () => {
  agent.run.mockImplementationOnce(async (args: AgentSessionArgs) => {
    args.onEvent({ kind: "delta", text: "Unfinished fixture findings" });
    args.onEvent({
      kind: "error",
      message: "Fixture research denied",
      partialText: null,
      timedOut: false,
    });
    return null;
  });
  const args = {
    repoPath: repo,
    agent: "codex" as const,
    model: "fixture",
    effort: "",
    topic: "fixture",
    depth: "deep" as const,
  };
  const failed = useResearchStore.getState().start(args);
  await waitFor(() =>
    expect(run()).toMatchObject({
      report: null,
      generating: false,
      error: "Fixture research denied",
      text: "Unfinished fixture findings",
    }),
  );
  await expect(useResearchStore.getState().saveReport(failed)).rejects.toThrow(
    "No report",
  );
  expect(agent.save).not.toHaveBeenCalled();
  let release!: () => void;
  let second!: AgentSessionArgs;
  agent.run.mockImplementationOnce((a: AgentSessionArgs) => {
    second = a;
    a.onEvent({ kind: "delta", text: "Second in progress" });
    return new Promise<void>((resolve) => {
      release = resolve;
    });
  });
  const id = useResearchStore.getState().start(args);
  await waitFor(() => expect(second).toBeDefined());
  useResearchStore.getState().cancel(id);
  expect(agent.cancel).toHaveBeenCalledExactlyOnceWith(second.sessionId);
  second.onEvent({
    kind: "error",
    message: "late cancelled error",
    partialText: null,
    timedOut: false,
  });
  release();
  await waitFor(() =>
    expect(
      useResearchStore.getState().runs.find((r) => r.id === id),
    ).toMatchObject({
      stopped: true,
      generating: false,
      report: null,
      error: null,
    }),
  );
  expect(
    useResearchStore.getState().runs.find((r) => r.id === failed)?.error,
  ).toBe("Fixture research denied");
  expect(agent.save).not.toHaveBeenCalled();
});
