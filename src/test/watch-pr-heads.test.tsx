import {
  focusManager,
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useWatchPrHeads } from "@/features/pulls/useWatchPrHeads";
import { maybeFireSync } from "@/lib/automations/sync";
import { gitBranchTips } from "@/lib/git/api";
import type { LocalPr } from "@/lib/pulls/local";

const REPO = "/r";
const SHA = "a".repeat(40);

const pr = (id: string, head: string): LocalPr =>
  ({
    id,
    head,
    base: "main",
    title: `PR ${id}`,
    body: "",
    status: "open",
  }) as LocalPr;

// One stable array per case: the hook's effect keys on the memoized open list.
const h = vi.hoisted(() => ({ prs: [] as LocalPr[] }));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("@/lib/pulls/queries", () => ({
  useLocalPrs: () => ({ data: h.prs }),
}));
vi.mock("@/lib/settings/queries", () => ({ useAiEnabled: () => true }));
vi.mock("@/lib/automations/sync", () => ({ maybeFireSync: vi.fn() }));
vi.mock("@/lib/git/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/git/api")>()),
  gitBranchTips: vi.fn(),
}));

function mount(
  client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  }),
) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  renderHook(() => useWatchPrHeads(REPO), { wrapper });
  return client;
}

const tipsState = (client: QueryClient) =>
  client.getQueryCache().find({ queryKey: ["branch-tips", REPO], exact: false })
    ?.state;

describe("useWatchPrHeads", () => {
  beforeEach(() => {
    vi.mocked(maybeFireSync).mockReset();
    vi.mocked(gitBranchTips).mockReset();
    vi.mocked(toast.error).mockClear();
    vi.mocked(toast.info).mockClear();
  });

  it("never reads an inherited member as the tip of a head named like an Object.prototype key", async () => {
    h.prs = [pr("1", "constructor"), pr("2", "feat/a")];
    vi.mocked(gitBranchTips).mockResolvedValue({ "feat/a": SHA });
    mount();
    await waitFor(() => expect(maybeFireSync).toHaveBeenCalled());
    expect(maybeFireSync).toHaveBeenCalledTimes(1);
    expect(vi.mocked(maybeFireSync).mock.calls[0][0]).toMatchObject({
      ref: "2",
      head: "feat/a",
      currentHeadSha: SHA,
    });
  });

  it("pins, with no fix to revert: a tips read that rejects after a success fires nothing more", async () => {
    h.prs = [pr("2", "feat/a")];
    vi.mocked(gitBranchTips).mockResolvedValueOnce({ "feat/a": SHA });
    const client = mount();
    await waitFor(() => expect(maybeFireSync).toHaveBeenCalledTimes(1));
    vi.mocked(gitBranchTips).mockRejectedValueOnce({
      kind: "git",
      message: "fatal: not a git repository",
    });
    await act(() => client.refetchQueries({ queryKey: ["branch-tips", REPO] }));
    expect(tipsState(client)?.status).toBe("error");
    expect(tipsState(client)?.data).toEqual({ "feat/a": SHA });
    expect(maybeFireSync).toHaveBeenCalledTimes(1);
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.info).not.toHaveBeenCalled();
  });

  it("pauses hidden-window polling and coalesces simultaneous wake and reconnect into one exact local tip read", async () => {
    vi.useFakeTimers();
    const previousFocus = focusManager.isFocused();
    const previousOnline = onlineManager.isOnline();
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const next = "b".repeat(40);
    let resolveWake!: (tips: Record<string, string>) => void;
    h.prs = [pr("2", "feat/a"), pr("3", "feat/b")];
    vi.mocked(gitBranchTips)
      .mockResolvedValueOnce({ "feat/a": SHA, "feat/b": SHA })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveWake = resolve;
          }),
      )
      .mockResolvedValue({ "feat/a": next, "feat/b": SHA });
    try {
      focusManager.setFocused(true);
      onlineManager.setOnline(true);
      mount(client);
      await act(async () => vi.advanceTimersByTimeAsync(0));
      expect(gitBranchTips).toHaveBeenCalledTimes(1);
      expect(gitBranchTips).toHaveBeenLastCalledWith(REPO, [
        "feat/a",
        "feat/b",
      ]);
      expect(maybeFireSync).toHaveBeenCalledTimes(2);
      await act(async () => vi.advanceTimersByTimeAsync(9999));
      expect(gitBranchTips).toHaveBeenCalledTimes(1);
      await act(async () => {
        focusManager.setFocused(false);
        onlineManager.setOnline(false);
        await vi.advanceTimersByTimeAsync(30000);
      });
      expect(gitBranchTips).toHaveBeenCalledTimes(1);
      // The local Git read does not require a network connection. One wake
      // recheck is already pending when the connection resumes.
      await act(async () => {
        focusManager.setFocused(true);
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(gitBranchTips).toHaveBeenCalledTimes(2);
      await act(async () => {
        onlineManager.setOnline(true);
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(gitBranchTips).toHaveBeenCalledTimes(2);
      expect(maybeFireSync).toHaveBeenCalledTimes(2);
      await act(async () => {
        resolveWake({ "feat/a": next, "feat/b": SHA });
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(tipsState(client)?.data).toEqual({
        "feat/a": next,
        "feat/b": SHA,
      });
      expect(
        vi
          .mocked(maybeFireSync)
          .mock.calls.filter(
            ([call]) => call.ref === "2" && call.currentHeadSha === next,
          ),
      ).toHaveLength(1);
      await act(async () => vi.advanceTimersByTimeAsync(9999));
      expect(gitBranchTips).toHaveBeenCalledTimes(2);
      await act(async () => vi.advanceTimersByTimeAsync(1));
      expect(gitBranchTips).toHaveBeenCalledTimes(3);
      expect(gitBranchTips).toHaveBeenLastCalledWith(REPO, [
        "feat/a",
        "feat/b",
      ]);
    } finally {
      client.clear();
      focusManager.setFocused(previousFocus);
      onlineManager.setOnline(previousOnline);
      vi.useRealTimers();
    }
  });

  it("a first tips read that rejects fires nothing and reads once per poll", async () => {
    h.prs = [pr("2", "feat/a")];
    vi.mocked(gitBranchTips).mockRejectedValue({
      kind: "git",
      message: "fatal: not a git repository",
    });
    // react-query's own retry default, so only the query's option can stop it.
    const client = mount(new QueryClient());
    await waitFor(() => expect(tipsState(client)?.status).toBe("error"));
    expect(gitBranchTips).toHaveBeenCalledTimes(1);
    await act(() => client.refetchQueries({ queryKey: ["branch-tips", REPO] }));
    expect(tipsState(client)?.status).toBe("error");
    expect(gitBranchTips).toHaveBeenCalledTimes(2);
    expect(maybeFireSync).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.info).not.toHaveBeenCalled();
  });
});
