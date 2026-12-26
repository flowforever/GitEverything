import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  TrayPopover,
  type TraySnapshot,
  visibleWorktrees,
  worktreeCutoff,
} from "@/features/agent-progress/TrayPopover";

const now = Date.now();
const rows = [
  {
    project: "recent",
    worktree: "a",
    fileCount: 2,
    editing: false,
    timestamp: now - 90 * 60_000,
  },
  {
    project: "editing",
    worktree: "b",
    fileCount: 1,
    editing: true,
    timestamp: now - 5 * 3_600_000,
  },
  {
    project: "older",
    worktree: "c",
    fileCount: 3,
    editing: false,
    timestamp: now - 48 * 3_600_000,
  },
];
const snapshot: TraySnapshot = {
  generation: 3,
  days: 3,
  worktrees: rows,
  historyHours: 72,
  mine: [
    {
      number: 142,
      author: "reviewer",
      title: "Improve navigation",
      project: "demo/ui",
      createdAt: now - 120_000,
      isDraft: true,
    },
  ],
  team: [],
};
describe("rich tray activity", () => {
  it("pins editing before recent history and keeps original destination indexes", () => {
    expect(visibleWorktrees(rows, "1h", now).map(({ index }) => index)).toEqual(
      [1],
    );
    expect(
      visibleWorktrees(rows, "3 days", now).map(({ index }) => index),
    ).toEqual([1, 0, 2]);
    const local = new Date(now);
    expect(worktreeCutoff("Today", now)).toBe(local.setHours(0, 0, 0, 0));
  });
  it("has independent range controls and routes the original indexed rows", () => {
    const action = vi.fn();
    localStorage.setItem("giteverything.tray-worktree-range", "4h");
    render(<TrayPopover snapshot={snapshot} onAction={action} />);
    const active = screen.getByRole("region", { name: "Active Worktrees" });
    const recent = screen.getByRole("region", { name: "Recent Worktrees" });
    expect(within(active).getByText("editing")).toBeTruthy();
    expect(within(recent).getByText("recent")).toBeTruthy();
    fireEvent.click(within(recent).getByRole("button", { name: "1h" }));
    expect(within(active).getByText("editing")).toBeTruthy();
    expect(within(recent).queryByText("recent")).toBeNull();
    const mrs = screen.getByRole("region", { name: "Merge Requests" });
    expect(
      within(mrs)
        .getByRole("button", { name: "3 days" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    fireEvent.click(within(mrs).getByRole("button", { name: "24h" }));
    expect(action).toHaveBeenCalledWith("range", undefined, 1);
    fireEvent.click(within(active).getByRole("button"));
    expect(action).toHaveBeenCalledWith("worktree", 1);
    fireEvent.click(
      within(mrs).getByRole("button", { name: /Improve navigation/ }),
    );
    expect(action).toHaveBeenCalledWith("mine", 0);
    expect(screen.getByText("Draft")).toBeTruthy();
    localStorage.clear();
  });
});
