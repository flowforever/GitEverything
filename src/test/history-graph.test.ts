import { expect, it } from "vitest";
import { historyGraph } from "@/features/history/history-graph";

it("connects only proved parents and keeps merge lanes separate until their common ancestor", () => {
  const rows = historyGraph([
    { hash: "merge", parents: ["main", "feature"] },
    { hash: "main", parents: ["root"] },
    { hash: "feature", parents: ["root"] },
    { hash: "root", parents: [] },
  ]);
  expect(rows[0].parents).toEqual([0, 1]);
  expect(rows[1].continuing).toEqual([1]);
  expect(rows[2].parents).toEqual([0]);
  expect(rows[3].incoming).toEqual([0]);
  expect(rows[3].parents).toEqual([]);
});
it("does not fabricate edges for filtered, unloaded, or unproven parents", () => {
  const rows = historyGraph([
    { hash: "first", parents: ["filtered-away"] },
    { hash: "unrelated", parents: [] },
    { hash: "legacy" },
  ]);
  expect(rows[0]).toMatchObject({ parents: [], hasUnknownParent: true });
  expect(rows[1]).toMatchObject({
    incoming: [],
    parents: [],
    hasUnknownParent: false,
  });
  expect(rows[2].hasUnknownParent).toBe(true);
});
