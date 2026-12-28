import {
  act,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  TrayPopoverWindow,
  type TraySnapshot,
} from "@/features/agent-progress/TrayPopover";
import { useTrayWorktreeNavigation } from "@/features/agent-progress/use-tray-worktree-navigation";
import { DEFAULT_SETTINGS } from "@/lib/settings/api";

const native = vi.hoisted(() => ({
  invoke: vi.fn(),
  listen: vi.fn(),
  push: vi.fn(),
  notify: vi.fn(async () => undefined),
  open: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/core")>()),
  invoke: native.invoke,
  isTauri: () => true,
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: native.listen }));
vi.mock("@/features/repository/useOpenRepoByPath", () => ({
  useOpenWorktree: () => native.open,
}));
vi.mock("@/lib/settings/api", async (original) => ({
  ...(await original<typeof import("@/lib/settings/api")>()),
  loadSettings: vi.fn(async () => ({ ...DEFAULT_SETTINGS, hideAi: false })),
}));
vi.mock("@/lib/git/api", async (original) => ({
  ...(await original<typeof import("@/lib/git/api")>()),
  pathIsDir: vi.fn(async () => false),
}));
vi.mock("@/lib/git/repo-identity", async (original) => ({
  ...(await original<typeof import("@/lib/git/repo-identity")>()),
  peekRepoIdentity: vi.fn(() => undefined),
}));
vi.mock("@/lib/notifications/overrides", async (original) => ({
  ...(await original<typeof import("@/lib/notifications/overrides")>()),
  overrideForRepo: vi.fn(async () => undefined),
}));
vi.mock("@/lib/stores/notifications", async (original) => ({
  ...(await original<typeof import("@/lib/stores/notifications")>()),
  pushNotification: native.push,
}));
vi.mock("@/lib/notify", () => ({
  notify: native.notify,
  notifyIfUnfocused: native.notify,
}));
const now = 1_750_000_000_000;
const snapshot = (
  generation: number,
  worktrees: TraySnapshot["worktrees"],
): TraySnapshot => ({
  generation,
  days: 1,
  worktrees,
  mine: [],
  team: [],
  historyHours: 72,
});
const old = snapshot(1, [
  {
    project: "Old stale source",
    worktree: "old",
    fileCount: 1,
    editing: true,
    timestamp: now - 100,
  },
]);
const current = snapshot(2, [
  {
    project: "Same repo",
    worktree: "older checkout",
    fileCount: 2,
    editing: false,
    timestamp: now - 2 * 3_600_000,
  },
  {
    project: "Same repo",
    worktree: "active checkout",
    fileCount: 3,
    editing: true,
    timestamp: now - 100,
  },
  {
    project: "Other repo",
    worktree: "recent checkout",
    fileCount: 1,
    editing: false,
    timestamp: now - 30_000,
  },
]);
beforeEach(() => {
  localStorage.removeItem("giteverything.tray-worktree-range");
  vi.spyOn(Date, "now").mockReturnValue(now);
  native.invoke.mockReset();
  native.listen.mockReset().mockResolvedValue(vi.fn());
  native.push.mockClear();
  native.notify.mockClear();
  native.open.mockClear();
});
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.removeItem("giteverything.tray-worktree-range");
});
describe("GE-AG-005 existing tray UI and in-process notification gate", () => {
  it("keeps newest snapshot generation, filters real rows and targets the exact underlying row with its generation", async () => {
    let releaseOld!: (value: TraySnapshot) => void;
    let reads = 0;
    native.invoke.mockImplementation(
      async (command: string, _args?: unknown) => {
        if (command === "tray_popover_snapshot") {
          reads++;
          if (reads === 1)
            return new Promise((resolve) => {
              releaseOld = resolve;
            });
          return current;
        }
        if (command === "tray_popover_action") return undefined;
        throw Error(command);
      },
    );
    const view = render(<TrayPopoverWindow />);
    try {
      await waitFor(() => expect(releaseOld).toBeTypeOf("function"));
      act(() => window.dispatchEvent(new Event("focus")));
      expect(
        await screen.findByText(/active checkout · 3 editing files/),
      ).toBeVisible();
      await act(async () => releaseOld(old));
      expect(screen.queryByText("Old stale source")).not.toBeInTheDocument();
      const recent = screen.getByRole("region", { name: "Recent Worktrees" });
      const user = userEvent.setup();
      await user.click(within(recent).getByRole("button", { name: "1h" }));
      expect(screen.queryByText(/older checkout ·/)).not.toBeInTheDocument();
      expect(screen.getByText(/recent checkout ·/)).toBeVisible();
      expect(screen.getByText(/active checkout ·/)).toBeVisible();
      expect(localStorage.getItem("giteverything.tray-worktree-range")).toBe(
        "1h",
      );
      const target = within(
        screen.getByRole("region", { name: "Active Worktrees" }),
      ).getByRole("button");
      expect(target).toHaveAttribute("title", "Same repo · active checkout");
      await user.click(target);
      expect(native.invoke).toHaveBeenCalledWith("tray_popover_action", {
        action: "worktree",
        index: 1,
        days: undefined,
        generation: 2,
      });
    } finally {
      view.unmount();
    }
  });

  it("deduplicates the same edit wave through the actual producer while keeping same-named checkouts separate", async () => {
    const a = renderHook(() => useTrayWorktreeNavigation(true));
    const b = renderHook(() => useTrayWorktreeNavigation(true));
    try {
      const callbacks = native.listen.mock.calls
        .filter(([event]) => event === "tray-worktree-edit-started")
        .map(([, fn]) => fn);
      expect(callbacks).toHaveLength(2);
      const payload = {
        path: "/fixture/checkout-a",
        project: "same-repo",
        worktree: "same-branch",
        wave: now,
      };
      act(() => {
        callbacks[0]({ payload });
        callbacks[1]({ payload });
        callbacks[0]({ payload: { ...payload, path: "/fixture/checkout-b" } });
      });
      await waitFor(() => expect(native.push).toHaveBeenCalledTimes(2));
      expect(native.notify).toHaveBeenCalledTimes(2);
      expect(
        native.push.mock.calls.map(([row]) => [
          row.repoPath,
          row.dedupeKey,
          row.target,
        ]),
      ).toEqual([
        [
          "/fixture/checkout-a",
          "agents:/fixture/checkout-a:tray-edit:" + now,
          { type: "repo", tab: "changes" },
        ],
        [
          "/fixture/checkout-b",
          "agents:/fixture/checkout-b:tray-edit:" + now,
          { type: "repo", tab: "changes" },
        ],
      ]);
      a.unmount();
      act(() => callbacks[0]({ payload: { ...payload, wave: now + 1 } }));
      expect(native.push).toHaveBeenCalledTimes(2);
    } finally {
      b.unmount();
    }
  });
});
