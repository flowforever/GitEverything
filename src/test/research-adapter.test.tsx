import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  ResearchComposer,
  ResearchView,
} from "@/features/research/ResearchView";
import {
  assembleSessionReport,
  useResearchStore,
} from "@/features/research/store";
import type { AgentKind, ReviewEvent } from "@/lib/ai/agent";
import {
  hostResearch,
  RESEARCH_CONTRIBUTION,
  RESEARCH_ID,
} from "@/lib/extensions/research-adapter";
import type { AppSettings } from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { installTransport } from "@/lib/transport";

const stored = vi.hoisted(() => ({ settings: null as unknown }));
vi.mock("@/lib/plugin-store", async (original) => ({
  ...(await original<typeof import("@/lib/plugin-store")>()),
  memoizedStoreLoader: () => async () => ({
    get: async (key: string) =>
      key === "settings" ? stored.settings : undefined,
    set: async () => undefined,
    save: async () => undefined,
  }),
}));
vi.mock("@/features/research/persistence", () => ({
  loadPersistedResearch: async () => [],
  savePersistedResearch: async () => undefined,
}));
vi.mock("@/features/plan/persistence", () => ({
  loadPersistedPlans: async () => [],
  savePersistedPlans: async () => undefined,
}));
vi.mock("@/features/sessions/persistence", async (original) => ({
  ...(await original<typeof import("@/features/sessions/persistence")>()),
  loadPersistedSessions: async () => [],
}));
vi.mock("@/lib/notifications/emit", () => ({ emitNotification: vi.fn() }));
vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/core")>()),
  Channel: class {},
}));

const REPO = "/fixture/ResearchCheckout";
const settings: AppSettings = {
  ...DEFAULT_SETTINGS,
  defaultAgent: "claude",
  agentDefaults: {
    ...DEFAULT_SETTINGS.agentDefaults,
    claude: { model: "fixture-model", effort: "medium" },
  },
  globalInstructions: "Synthetic global read guidance",
};
const calls: Array<[string, Record<string, unknown> | undefined]> = [];
type Pending = {
  args: Record<string, unknown>;
  emit: (ev: ReviewEvent) => void;
  settle: (ev: ReviewEvent | null) => void;
};
let pending: Pending[] = [];
let readFailure = false;
const done = (text: string, cost = 0.01): ReviewEvent => ({
  kind: "done",
  text,
  isError: false,
  costUsd: cost,
});
function active() {
  return useResearchStore
    .getState()
    .runs.find((r) => r.id === useResearchStore.getState().activeResearchId);
}
function renderResearch() {
  const q = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  q.setQueryData(settingsKeys.settings, settings);
  for (const agent of [
    "claude",
    "codex",
    "copilot",
    "opencode",
  ] satisfies AgentKind[])
    q.setQueryData(["agent-models", agent], { models: [], live: false });
  function Surface() {
    const id = useResearchStore((s) => s.activeResearchId);
    return id ? (
      <ResearchView />
    ) : (
      <ResearchComposer repoPath={REPO} seed={null} />
    );
  }
  return render(
    <QueryClientProvider client={q}>
      <TooltipProvider>
        <Surface />
      </TooltipProvider>
    </QueryClientProvider>,
  );
}
async function start() {
  fireEvent.change(
    screen.getByRole("textbox", { name: "Describe a topic to research" }),
    { target: { value: "Inspect exact synthetic research" } },
  );
  fireEvent.click(screen.getByRole("button", { name: "Research" }));
  await waitFor(() => expect(pending).toHaveLength(1));
}
function safePayload(
  args: Record<string, unknown>,
  extra: Record<string, unknown>,
) {
  expect(args).toMatchObject({
    agent: "claude",
    binPath: null,
    model: "fixture-model",
    effort: "medium",
    worktreePath: REPO,
    readOnly: true,
    web: true,
    isolation: "worktree",
    mcpSelf: false,
    ...extra,
  });
  for (const key of [
    "mcpServers",
    "mcpSelfRemote",
    "permissionMode",
    "inputImages",
    "liveSteering",
    "codexApproval",
    "harnessObservation",
  ])
    expect(args[key]).toBeUndefined();
}
beforeEach(() => {
  stored.settings = settings;
  calls.length = 0;
  pending = [];
  readFailure = false;
  useResearchStore.setState({
    runs: [],
    activeResearchId: null,
    pendingResearchSeed: null,
    hydrated: true,
  });
  installTransport({
    invoke: async <T,>(command: string, args?: Record<string, unknown>) => {
      calls.push([command, args]);
      if (command === "read_repo_instructions") {
        expect(args).toEqual({ repoPath: REPO });
        if (readFailure) throw new Error("Synthetic instructions unavailable");
        return "Synthetic checkout instructions" as T;
      }
      if (command === "agent_session") {
        if (!args) throw new Error("Missing host session payload");
        const channel = args.onEvent as {
          onmessage: (ev: ReviewEvent) => void;
        };
        return new Promise<ReviewEvent | null>((settle) =>
          pending.push({ args, emit: (ev) => channel.onmessage(ev), settle }),
        ) as Promise<T>;
      }
      if (command === "agent_review_cancel") return undefined as T;
      if (command === "research_save_report") {
        expect(args?.repoPath).toBe(REPO);
        expect(args?.dir).toBe(".gitdesktop/research");
        return ".gitdesktop/research/fixture-report.md" as T;
      }
      throw new Error("Unexpected synthetic native command " + command);
    },
  });
});
describe("host Research contribution", () => {
  it("has immutable fixed provider identity, preserves fallback instructions, and denies arbitrary execution options", async () => {
    expect(hostResearch.resolve(RESEARCH_ID)).toBe(RESEARCH_CONTRIBUTION);
    expect(Object.isFrozen(RESEARCH_CONTRIBUTION.contributes)).toBe(true);
    expect(() => hostResearch.resolve("external.research")).toThrow();
    expect(calls).toEqual([]);
    readFailure = true;
    stored.settings = null;
    const prompt = await hostResearch.initialPrompt({
      repoPath: REPO,
      topic: "Fallback fixture",
      depth: "deep",
    });
    expect(prompt.prompt).toContain("Fallback fixture");
    expect(prompt.system).not.toContain("Synthetic checkout instructions");
    expect(calls).toEqual([["read_repo_instructions", { repoPath: REPO }]]);
    const supplied = {
      repoPath: REPO,
      agent: "claude" as const,
      model: "fixture-model",
      effort: "medium",
      sessionId: "fixture-session",
      nativeSessionId: null,
      binPath: "/untrusted/binary",
      readOnly: false,
      web: false,
      isolation: "container",
      mcpSelf: true,
      liveSteering: true,
    };
    const p = hostResearch.runTurn(
      supplied,
      "system",
      "topic",
      false,
      () => undefined,
    );
    await waitFor(() => expect(pending).toHaveLength(1));
    safePayload(pending[0].args, {
      sessionId: "fixture-session",
      resume: false,
      fork: false,
    });
    const complete = done("# Fixture");
    pending[0].emit(complete);
    pending[0].settle(complete);
    await expect(p).resolves.toEqual(complete);
    await expect(
      hostResearch.distillPlanBrief(
        { ...supplied, agent: "codex" },
        () => undefined,
      ),
    ).resolves.toBeNull();
    expect(pending).toHaveLength(1);
  });
  it("actual composer launches read-only streaming, retains exact session follow-up, and saves only on explicit action", async () => {
    renderResearch();
    await start();
    const first = pending[0];
    const sessionId = active()?.sessionId;
    expect(sessionId).toBeTruthy();
    safePayload(first.args, {
      sessionId,
      resume: false,
      fork: false,
      nativeSessionId: null,
    });
    expect(first.args.systemPrompt).toContain(
      "Synthetic checkout instructions",
    );
    expect(first.args.systemPrompt).toContain("Synthetic global read guidance");
    expect(first.args.userPrompt).toContain("Inspect exact synthetic research");
    expect(calls.map(([cmd]) => cmd)).toEqual([
      "read_repo_instructions",
      "agent_session",
    ]);
    const report1 = "# Initial Synthetic Report\n\nFirst finding.";
    await act(async () => {
      first.emit({ kind: "nativeSession", id: "fixture-native" });
      first.emit({
        kind: "tool",
        tool: "web-search",
        target: "fixture search",
      });
      first.emit({ kind: "delta", text: report1 });
      first.emit(done(report1));
      first.settle(done(report1));
    });
    expect(
      await screen.findByRole("button", { name: "Save report" }),
    ).toBeVisible();
    expect(active()?.report?.report).toBe(report1);
    expect(calls.filter(([cmd]) => cmd === "research_save_report")).toEqual([]);
    fireEvent.change(
      screen.getByRole("textbox", { name: "Continue the research" }),
      { target: { value: "More precise fixture follow-up" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(pending).toHaveLength(2));
    const follow = pending[1];
    safePayload(follow.args, {
      sessionId,
      nativeSessionId: "fixture-native",
      resume: true,
      fork: false,
      systemPrompt: "",
    });
    expect(follow.args.userPrompt).toContain("More precise fixture follow-up");
    const report2 = "# Updated Synthetic Report\n\nSecond finding.";
    await act(async () => {
      follow.emit(done(report2));
      follow.settle(done(report2));
    });
    await waitFor(() => expect(active()?.report?.report).toBe(report2));
    expect(active()?.history?.[0]?.report?.report).toBe(report1);
    fireEvent.click(screen.getByRole("button", { name: "Save report" }));
    expect(await screen.findByText("Saved to")).toBeVisible();
    expect(calls.at(-1)).toEqual([
      "research_save_report",
      {
        repoPath: REPO,
        dir: ".gitdesktop/research",
        slug: "updated-synthetic-report",
        content: assembleSessionReport(active()!),
      },
    ]);
    expect(assembleSessionReport(active()!)).toContain(report1);
    expect(assembleSessionReport(active()!)).toContain(report2);
  });
  it("actual Stop uses the exact session cancel key; Restart uses a fresh identity and error does not offer Save", async () => {
    renderResearch();
    await start();
    const old = pending[0];
    const oldSession = active()?.sessionId;
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(
      await screen.findByRole("button", { name: "Restart" }),
    ).toBeVisible();
    expect(calls.at(-1)).toEqual([
      "agent_review_cancel",
      { reviewId: oldSession },
    ]);
    await act(async () => {
      old.settle(null);
    });
    fireEvent.click(screen.getByRole("button", { name: "Restart" }));
    await waitFor(() => expect(pending).toHaveLength(2));
    expect(active()?.sessionId).not.toBe(oldSession);
    const next = pending[1];
    safePayload(next.args, {
      sessionId: active()?.sessionId,
      resume: false,
      nativeSessionId: null,
    });
    const err: ReviewEvent = {
      kind: "error",
      message: "Synthetic research failure",
      partialText: "# Incomplete",
      timedOut: false,
    };
    await act(async () => {
      next.emit(err);
      next.settle(err);
    });
    expect(await screen.findByText("Synthetic research failure")).toBeVisible();
    expect(active()?.report).toBeNull();
    expect(screen.queryByRole("button", { name: "Save report" })).toBeNull();
    expect(calls.filter(([cmd]) => cmd === "research_save_report")).toEqual([]);
  });
  it("Claude-only plan distill forks the selected conversation without changing transcript or report", async () => {
    renderResearch();
    await start();
    const first = pending[0];
    const report = "# Stable Research Report\n\nExact evidence.";
    await act(async () => {
      first.emit({ kind: "nativeSession", id: "fixture-native" });
      first.emit(done(report));
      first.settle(done(report));
    });
    await waitFor(() => expect(active()?.report?.report).toBe(report));
    const before = active()!;
    let brief: Promise<string | null> | undefined;
    act(() => {
      brief = useResearchStore.getState().distillPlanBrief(before.id);
    });
    await waitFor(() => expect(pending).toHaveLength(2));
    const fork = pending[1];
    safePayload(fork.args, {
      sessionId: before.sessionId,
      nativeSessionId: "fixture-native",
      resume: true,
      fork: true,
      systemPrompt: "",
    });
    expect(fork.args.userPrompt).toContain("plan-ready brief");
    const synthesized = "## Goal\n\nExact distilled evidence.";
    await act(async () => {
      fork.emit(done(synthesized, 0.02));
      fork.settle(done(synthesized, 0.02));
      await brief;
    });
    await expect(brief).resolves.toBe(synthesized);
    expect(active()?.text).toBe(before.text);
    expect(active()?.segments).toEqual(before.segments);
    expect(active()?.report).toEqual(before.report);
    expect(active()?.history).toEqual(before.history);
    expect(active()?.distilling).toBe(false);
  });
});
