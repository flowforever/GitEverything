// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import {
  type AgentFileEvent,
  useActiveAgentEdits,
} from "@/features/agent-progress/activity";
import { queryClient } from "@/lib/query-client";
import { DEFAULT_SETTINGS } from "@/lib/settings/api";

const native = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/lib/tauri/invoke", async (original) => ({
  ...(await original<typeof import("@/lib/tauri/invoke")>()),
  invoke: native.invoke,
}));
vi.mock("@/lib/settings/api", async (original) => ({
  ...(await original<typeof import("@/lib/settings/api")>()),
  loadSettings: vi.fn(async () => ({ ...DEFAULT_SETTINGS, hideAi: false })),
}));

it("GE-CONTRACT-AG005 two shared activity consumers coalesce reads, clear uncertain activity and retire an old observer", async () => {
  queryClient.clear();
  native.invoke.mockReset();
  const activeKey = ["agent-progress", "active"];
  const event: AgentFileEvent = {
    provider: "codex",
    sessionId: "synthetic-session",
    toolUseId: "synthetic-call",
    worktreePath: "/fixture/checkout-a",
    paths: ["src/a.ts"],
    status: "pending",
    timestamp: 100,
  };
  const successor: AgentFileEvent = {
    ...event,
    provider: "claude",
    sessionId: "synthetic-successor",
    worktreePath: "/fixture/checkout-b",
    timestamp: 200,
  };
  let releaseFirst!: (events: AgentFileEvent[]) => void;
  let phase: "first" | "disconnected" | "successor" = "first";
  native.invoke.mockImplementation(async (command: string) => {
    if (command === "agent_progress_settings")
      return { scopeRoots: [], autoTrackRegistered: true, providers: [] };
    if (command === "agent_progress_active") {
      if (phase === "disconnected")
        throw Error("synthetic bridge disconnected");
      if (phase === "successor") return [successor];
      return new Promise((resolve) => {
        releaseFirst = resolve;
      });
    }
    throw Error("unexpected fixture command");
  });
  const first = renderHook(({ visible }) => useActiveAgentEdits(visible), {
    initialProps: { visible: true },
  });
  const second = renderHook(({ visible }) => useActiveAgentEdits(visible), {
    initialProps: { visible: true },
  });
  const reads = () =>
    native.invoke.mock.calls.filter(
      ([command]) => command === "agent_progress_active",
    ).length;
  try {
    await waitFor(() => expect(releaseFirst).toBeTypeOf("function"));
    expect(reads()).toBe(1);
    await act(async () => releaseFirst([event]));
    await waitFor(() => {
      expect(first.result.current).toEqual([event]);
      expect(second.result.current).toEqual([event]);
    });
    phase = "disconnected";
    await act(async () =>
      queryClient.invalidateQueries({ queryKey: activeKey, exact: true }),
    );
    await waitFor(() => {
      expect(first.result.current).toEqual([]);
      expect(second.result.current).toEqual([]);
    });
    expect(reads()).toBe(2);
    first.rerender({ visible: false });
    phase = "successor";
    await act(async () =>
      queryClient.invalidateQueries({ queryKey: activeKey, exact: true }),
    );
    await waitFor(() => expect(second.result.current).toEqual([successor]));
    expect(first.result.current).toEqual([]);
    expect(reads()).toBe(3);
  } finally {
    first.unmount();
    second.unmount();
    queryClient.clear();
  }
});
