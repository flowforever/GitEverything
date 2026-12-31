import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  TrayPopoverWindow,
  type TraySnapshot,
} from "@/features/agent-progress/TrayPopover";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/core")>()),
  invoke,
}));
afterEach(() => {
  vi.clearAllMocks();
  localStorage.removeItem("giteverything.tray-worktree-range");
});
function deferred<T>() {
  let resolve!: (x: T) => void;
  let reject!: (x: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
const snap = (generation: number, editing: boolean): TraySnapshot => ({
  generation,
  days: 3,
  historyHours: 72,
  mine: [],
  team: [],
  worktrees: [
    {
      project: "Same",
      worktree: "older",
      fileCount: 2,
      editing: false,
      timestamp: Date.now() - 2 * 3600_000,
    },
    {
      project: "Same",
      worktree: "active",
      fileCount: 1,
      editing,
      timestamp: Date.now() - 500,
    },
    {
      project: "Same",
      worktree: "history",
      fileCount: 4,
      editing: false,
      timestamp: Date.now() - 48 * 3600_000,
    },
  ],
});
const active = () => screen.getByRole("region", { name: "Active Worktrees" });
const recent = () => screen.getByRole("region", { name: "Recent Worktrees" });
describe("actual tray window's activity generation", () => {
  it("keeps the exact new generation, ends an edit, remembers the range, and routes the original index", async () => {
    const queue = [
      deferred<TraySnapshot>(),
      deferred<TraySnapshot>(),
      deferred<TraySnapshot>(),
      deferred<TraySnapshot>(),
    ];
    let i = 0;
    invoke.mockImplementation(async (command: string, args?: unknown) => {
      if (command === "tray_popover_snapshot") {
        const slot = queue[i++];
        if (!slot) throw new Error("Unexpected poll");
        return slot.promise;
      }
      if (command === "tray_popover_action") {
        expect(args).toMatchObject({ generation: 3 });
        return;
      }
      throw new Error("unexpected command " + command);
    });
    const user = userEvent.setup();
    render(<TrayPopoverWindow />);
    await waitFor(() => expect(i).toBe(1));
    await act(async () => queue[0].resolve(snap(1, true)));
    expect(within(active()).getByText("Editing now")).toBeVisible();
    expect(within(active()).getByText("active · 1 editing file")).toBeVisible();
    await user.click(within(recent()).getByRole("button", { name: "1h" }));
    expect(within(recent()).queryByText(/older ·/)).toBeNull();
    expect(localStorage.getItem("giteverything.tray-worktree-range")).toBe(
      "1h",
    );
    // Two actual window focus refreshes; later response wins, old pending does not restore pulse.
    act(() => window.dispatchEvent(new Event("focus")));
    act(() => window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(i).toBe(3));
    await act(async () => queue[2].resolve(snap(3, false)));
    expect(within(active()).getByText("No active edits")).toBeVisible();
    expect(screen.queryByText("Editing now")).toBeNull();
    await act(async () => queue[1].resolve(snap(2, true)));
    expect(screen.queryByText("Editing now")).toBeNull();
    expect(within(recent()).getByText("active · 1 changed file")).toBeVisible();
    await user.click(within(recent()).getByRole("button", { name: "3 days" }));
    expect(
      within(recent()).getByText("history · 4 changed files"),
    ).toBeVisible();
    await user.click(
      within(recent()).getByRole("button", { name: /active · 1 changed file/ }),
    );
    expect(invoke).toHaveBeenCalledWith("tray_popover_action", {
      action: "worktree",
      index: 1,
      days: undefined,
      generation: 3,
    });
    await waitFor(() => expect(i).toBe(4));
    await act(async () => queue[3].resolve(snap(4, false)));
    expect(screen.queryByText("Editing now")).toBeNull();
  });
  it("does not invent an active edit when the first refresh fails, then reconnects to an ended snapshot", async () => {
    let count = 0;
    invoke.mockImplementation(async (command: string) => {
      if (command !== "tray_popover_snapshot")
        throw new Error("unexpected command " + command);
      if (count++ === 0) throw new Error("fixture disconnected");
      return snap(2, false);
    });
    render(<TrayPopoverWindow />);
    expect(await screen.findByText("Activity unavailable")).toBeVisible();
    expect(screen.queryByText("Editing now")).toBeNull();
    act(() => window.dispatchEvent(new Event("focus")));
    expect(await screen.findByText("No active edits")).toBeVisible();
    expect(screen.queryByText("Editing now")).toBeNull();
  });
  it("clears an unverified editing pulse during disconnection, not merely after a later snapshot", async () => {
    let count = 0;
    invoke.mockImplementation(async (command: string) => {
      if (command !== "tray_popover_snapshot")
        throw new Error("unexpected command " + command);
      if (count++ === 0) return snap(1, true);
      throw new Error("fixture disconnected");
    });
    render(<TrayPopoverWindow />);
    expect(await screen.findByText("Editing now")).toBeVisible();
    expect(within(recent()).getByText("older · 2 changed files")).toBeVisible();
    act(() => window.dispatchEvent(new Event("focus")));
    expect(await screen.findByText("Activity unavailable")).toBeVisible();
    expect(screen.queryByText("Editing now")).toBeNull();
    expect(
      within(active()).getByText("Active edits unavailable"),
    ).toBeVisible();
    expect(within(recent()).getByText("older · 2 changed files")).toBeVisible();
    expect(within(recent()).queryByText("active · 1 changed file")).toBeNull();
  });
  it("hides uncertain active rows without renumbering last-known destinations, and recovers only a newer verified snapshot", async () => {
    const next = [
      deferred<TraySnapshot>(),
      deferred<TraySnapshot>(),
      deferred<TraySnapshot>(),
      deferred<TraySnapshot>(),
      deferred<TraySnapshot>(),
      deferred<TraySnapshot>(),
    ];
    let i = 0;
    invoke.mockImplementation(async (command: string, args?: unknown) => {
      if (command === "tray_popover_snapshot") {
        const result = next[i++];
        if (!result) throw new Error("unexpected poll");
        return result.promise;
      }
      if (command === "tray_popover_action") {
        expect(args).toEqual({
          action: "worktree",
          index: 2,
          days: undefined,
          generation: 3,
        });
        return;
      }
      throw new Error("unexpected command " + command);
    });
    const user = userEvent.setup();
    render(<TrayPopoverWindow />);
    await waitFor(() => expect(i).toBe(1));
    await act(async () => next[0].resolve(snap(3, true)));
    const refresh = () => act(() => window.dispatchEvent(new Event("focus")));
    refresh();
    await waitFor(() => expect(i).toBe(2));
    await act(async () => next[1].reject(new Error("fixture disconnected")));
    expect(await screen.findByText("Activity unavailable")).toBeVisible();
    expect(
      within(active()).getByText("Active edits unavailable"),
    ).toBeVisible();
    expect(screen.queryByText("Editing now")).toBeNull();
    expect(screen.queryByText("active · 1 changed file")).toBeNull();
    await user.click(within(recent()).getByRole("button", { name: "3 days" }));
    await user.click(
      within(recent()).getByRole("button", {
        name: /history · 4 changed files/,
      }),
    );
    expect(invoke).toHaveBeenCalledWith("tray_popover_action", {
      action: "worktree",
      index: 2,
      days: undefined,
      generation: 3,
    });
    await waitFor(() => expect(i).toBe(3));
    await act(async () => next[2].resolve(snap(2, true)));
    expect(screen.queryByText("Editing now")).toBeNull();
    expect(
      within(active()).getByText("Active edits unavailable"),
    ).toBeVisible();
    refresh();
    refresh();
    await waitFor(() => expect(i).toBe(5));
    await act(async () => next[4].resolve(snap(4, true)));
    expect(within(active()).getByText("Editing now")).toBeVisible();
    expect(screen.queryByText("Activity unavailable")).toBeNull();
    await act(async () => next[3].reject(new Error("obsolete failure")));
    expect(within(active()).getByText("Editing now")).toBeVisible();
    expect(screen.queryByText("Activity unavailable")).toBeNull();
    refresh();
    await waitFor(() => expect(i).toBe(6));
    await act(async () => next[5].resolve(snap(5, false)));
    expect(within(active()).getByText("No active edits")).toBeVisible();
    expect(screen.queryByText("Editing now")).toBeNull();
  });
});
