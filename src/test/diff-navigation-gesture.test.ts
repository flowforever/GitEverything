import { describe, expect, it } from "vitest";
import {
  advanceFileEdgeGesture,
  emptyFileEdgeGesture,
  fileEdgeIdleMs,
  fileEdgePullOffset,
  releaseFileEdgeGesture,
} from "@/features/pulls/pr-file-edge-gesture";
import {
  DEFAULT_DIFF_NAVIGATION,
  diffNavigationPreset,
} from "@/lib/settings/diff-navigation-profile";

function replay(
  events: [number, number, boolean][],
  short = false,
  settings = DEFAULT_DIFF_NAVIGATION,
) {
  let state = emptyFileEdgeGesture;
  return events.map(([now, delta, atEdge]) => {
    const result = advanceFileEdgeGesture(
      state,
      { now, delta, atEdge, discrete: false, short },
      settings,
    );
    state = result.next;
    return result;
  });
}
describe("default file navigation gesture", () => {
  it.each([1, -1])(
    "requires actual distance and duration, commits immediately (%s)",
    (direction) => {
      const packets: [number, number, boolean][] = [
        0, 25, 50, 75, 100, 125,
      ].map((now) => [now, 50 * direction, true]);
      const r = replay(packets);
      expect(r.map((p) => p.switchFile)).toEqual([
        false,
        false,
        false,
        false,
        true,
        false,
      ]);
      expect(r[4].next.distance).toBe(200);
      expect(r[4].next.armed).toBe(true);
      expect(releaseFileEdgeGesture(r[3].next, 140)).toBe(false);
    },
  );
  it("rejects distance-only and time-only pushes", () => {
    expect(
      replay([
        [0, 250, true],
        [15, 20, true],
      ]).some((r) => r.switchFile),
    ).toBe(false);
    expect(
      replay([
        [0, 1, true],
        [30, 1, true],
        [60, 1, true],
        [90, 1, true],
        [120, 1, true],
      ]).some((r) => r.switchFile),
    ).toBe(false);
  });
  it("prevents an internal scroll at the short boundary from skipping", () => {
    const r = replay(
      [
        [0, 300, false],
        [60, 200, true],
        [120, 200, true],
        [180, 200, true],
      ],
      true,
    );
    expect(r.every((x) => !x.switchFile && x.next.blocked)).toBe(true);
    expect(fileEdgeIdleMs(DEFAULT_DIFF_NAVIGATION, true)).toBe(200);
    expect(fileEdgeIdleMs(DEFAULT_DIFF_NAVIGATION, false)).toBe(40);
  });
  it("short-file low delta tail prolongs the quiet boundary", () => {
    const r = replay(
      [
        [0, 300, false],
        [160, 0.1, true],
        [300, 300, true],
      ],
      true,
    );
    expect(r[1].next.at).toBe(160);
    expect(r[2].next.blocked).toBe(true);
  });
  it("optional hold-and-release commits only after quiet", () => {
    const settings = { ...DEFAULT_DIFF_NAVIGATION, commitRelease: true };
    const r = replay(
      [0, 25, 50, 75, 100].map((n) => [n, 50, true]),
      false,
      settings,
    );
    expect(r.at(-1)?.next.armed).toBe(true);
    expect(r.some((x) => x.switchFile)).toBe(false);
    expect(releaseFileEdgeGesture(r.at(-1)!.next, 139, settings)).toBe(false);
    expect(releaseFileEdgeGesture(r.at(-1)!.next, 140, settings)).toBe(true);
  });
  it("profiles independently change the distance and time, not the commit policy", () => {
    const fast = diffNavigationPreset("sensitive"),
      steady = diffNavigationPreset("steady");
    expect(
      replay(
        [
          [0, 50, true],
          [20, 50, true],
          [40, 50, true],
          [60, 50, true],
        ],
        false,
        fast,
      ).at(-1)?.switchFile,
    ).toBe(true);
    expect(
      replay(
        [
          [0, 50, true],
          [20, 50, true],
          [40, 50, true],
          [60, 50, true],
        ],
        false,
        steady,
      ).at(-1)?.switchFile,
    ).toBe(false);
    expect(fileEdgePullOffset(1, 200)).toBe(-36);
    expect(fileEdgePullOffset(-1, 140, 140)).toBe(36);
  });
});
