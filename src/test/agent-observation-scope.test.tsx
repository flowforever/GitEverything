// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { AgentActivityStrip } from "@/features/agent-progress/ActivityIndicators";
import {
  type AgentFileEvent,
  useWorktreeActivity,
} from "@/features/agent-progress/activity";
import { useFollowLatest } from "@/features/agent-progress/use-follow-latest";
import { AgentIntegrationsSection } from "@/features/settings/AgentIntegrationsSection";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/lib/tauri/invoke", async (original) => ({
  ...(await original<typeof import("@/lib/tauri/invoke")>()),
  invoke,
}));
vi.mock("@/lib/settings/queries", () => ({
  useSettings: () => ({
    data: {
      recentRepos: [{ path: "/fixture/project", name: "Fixture project" }],
    },
  }),
  useAiEnabled: () => true,
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
const root = "/fixture/project";
const checkout = "/fixture/project-linked";
const changed = new Set<string>();
function fixtureEvent(toolUseId: string, path: string): AgentFileEvent {
  return {
    provider: "codex",
    sessionId: "session",
    toolUseId,
    worktreePath: checkout,
    paths: [path],
    status: "pending",
    timestamp: Date.now(),
  };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
it("keeps Follow pause distinct from exact observation scope withdrawal, rejects late pending read and resumes with only fresh linked-checkout activity", async () => {
  const old = fixtureEvent("old", "src/old.ts");
  const fresh = fixtureEvent("fresh", "src/fresh.ts");
  const held = deferred<{ scopeEnabled: boolean; events: AgentFileEvent[] }>();
  let scope = true,
    resumed = false,
    holdNext = false,
    readHeld = false;
  const scopeWrites: { repoPath: string; enabled: boolean }[] = [];
  invoke.mockImplementation(async (command, args) => {
    if (command === "agent_progress_settings")
      return {
        scopeRoots: scope ? [root] : [],
        autoTrackRegistered: false,
        providers: [],
      };
    if (command === "agent_progress_set_scope") {
      expect(args.repoPath).toBe(root);
      expect(typeof args.enabled).toBe("boolean");
      scope = args.enabled;
      if (scope) resumed = true;
      scopeWrites.push({ repoPath: args.repoPath, enabled: args.enabled });
      return undefined;
    }
    if (command === "agent_progress_read") {
      expect(args.repoPath).toBe(checkout);
      if (holdNext && scope) {
        holdNext = false;
        readHeld = true;
        return held.promise;
      }
      return {
        scopeEnabled: scope,
        events: scope ? [resumed ? fresh : old] : [],
      };
    }
    if (command === "record_diagnostic_event") return undefined;
    throw Error("Unexpected synthetic command " + command);
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
  const openDiff = vi.fn(() => true);
  function Root() {
    const events = useWorktreeActivity(checkout, true);
    const follow = useFollowLatest({
      repoPath: checkout,
      active: true,
      events,
      changed,
      confirmedAt: 0,
      blocked: false,
      openDiff,
    });
    return (
      <>
        <AgentActivityStrip
          events={events}
          changed={changed}
          following={follow.following}
          onFollowChange={follow.setFollowing}
        />
        <AgentIntegrationsSection />
      </>
    );
  }
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <Root />
    </QueryClientProvider>,
  );
  expect(await screen.findByText(/Editing in this worktree/)).toBeVisible();
  await user.click(screen.getByText("Codex"));
  const follow = await screen.findByRole("switch", { name: "Follow latest" });
  expect(follow).toHaveAttribute("aria-checked", "true");
  await user.click(follow);
  expect(follow).toHaveAttribute("aria-checked", "false");
  expect(screen.getByText(/Editing in this worktree/)).toBeVisible();
  expect(scopeWrites).toEqual([]);
  holdNext = true;
  void client.refetchQueries({
    queryKey: ["agent-progress", "events", checkout],
  });
  await waitFor(() => expect(readHeld).toBe(true));
  await user.click(
    screen.getByRole("button", { name: "Stop tracking: Fixture project" }),
  );
  await waitFor(() =>
    expect(
      screen.queryByText(/Editing in this worktree/),
    ).not.toBeInTheDocument(),
  );
  expect(scopeWrites).toEqual([{ repoPath: root, enabled: false }]);
  await act(async () => held.resolve({ scopeEnabled: true, events: [old] }));
  expect(
    screen.queryByText(/Editing in this worktree/),
  ).not.toBeInTheDocument();
  await user.click(
    await screen.findByRole("button", {
      name: "Track repository: Fixture project",
    }),
  );
  expect(await screen.findByText(/Editing in this worktree/)).toBeVisible();
  await user.click(screen.getByText("Codex"));
  expect(
    await screen.findByRole("switch", { name: "Follow latest" }),
  ).toHaveAttribute("aria-checked", "false");
  expect(await screen.findByText(/fresh\.ts/)).toBeVisible();
  expect(screen.queryByText(/old\.ts/)).not.toBeInTheDocument();
  expect(scopeWrites).toEqual([
    { repoPath: root, enabled: false },
    { repoPath: root, enabled: true },
  ]);
  expect(openDiff).not.toHaveBeenCalled();
});
