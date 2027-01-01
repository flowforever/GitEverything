import { expect, it } from "vitest";
import {
  advanceFileEdgeGesture,
  emptyFileEdgeGesture,
  fileEdgePullOffset,
  releaseFileEdgeGesture as releaseWithPrefs,
} from "@/features/pulls/pr-file-edge-gesture";
import { DEFAULT_DIFF_NAVIGATION } from "@/lib/settings/diff-navigation-profile";

const legacy = {
  ...DEFAULT_DIFF_NAVIGATION,
  distance: 120,
  release: 160,
  minMs: 180,
  ticks: 3,
  noise: 2,
  linePx: 16,
  decelerate: true,
  legacyNotch: true,
  commitRelease: true,
  shortFill: 100,
  shortGuard: false,
  showCue: true,
};
const FILE_EDGE_IDLE_MS = 160;
const releaseFileEdgeGesture = (
  state: Parameters<typeof releaseWithPrefs>[0],
  now: number,
) => releaseWithPrefs(state, now, legacy);
type Packet = [number, number, boolean, boolean?];
function replay(events: Packet[]) {
  let state = emptyFileEdgeGesture;
  return events.map(([now, delta, atEdge, discrete = false]) => {
    const result = advanceFileEdgeGesture(
      state,
      {
        now,
        delta,
        atEdge,
        discrete,
      },
      legacy,
    );
    state = result.next;
    return result;
  });
}

it.each([1, -1])(
  "locks a fling inside the same file, including a long noisy acceleration (%s)",
  (direction) => {
    const results = replay([
      [0, 290 * direction, false],
      ...Array.from(
        { length: 35 },
        (_, i): Packet => [
          16 * (i + 1),
          [12, 11, 12, 10, 11, 24][i % 6] * direction,
          true,
        ],
      ),
    ]);
    expect(results.some((r) => r.cue || r.next.armed || r.switchFile)).toBe(
      false,
    );
    const last = results.at(-1)!.next;
    expect(releaseFileEdgeGesture(last, last.at + FILE_EDGE_IDLE_MS)).toBe(
      false,
    );
  },
);

it.each([1, -1])(
  "requires fresh 120px held for at least 180ms and commits on release, not while fingers push (%s)",
  (direction) => {
    const results = replay([
      [0, 50 * direction, false],
      [120, 10 * direction, true],
      ...Array.from(
        { length: 15 },
        (_, i): Packet => [280 + i * 16, 8 * direction, true],
      ),
    ]);
    expect(results.slice(0, 2).some((r) => r.cue)).toBe(false);
    expect(results.slice(0, -1).some((r) => r.next.armed)).toBe(false);
    const last = results.at(-1)!.next;
    expect(last.distance).toBe(120);
    expect(last.armed).toBe(true);
    expect(results.some((r) => r.switchFile)).toBe(false);
    expect(releaseFileEdgeGesture(last, last.at + 159)).toBe(false);
    expect(releaseFileEdgeGesture(last, last.at + 160)).toBe(true);
  },
);

it("does not arm for distance alone or duration alone", () => {
  const fast = replay([
    [0, 50, true],
    [20, 50, true],
    [40, 50, true],
  ]);
  expect(fast.at(-1)!.next.armed).toBe(false);
  const slow = replay(
    Array.from({ length: 18 }, (_, i): Packet => [16 * i, 5, true]),
  );
  expect(slow.at(-1)!.next.armed).toBe(false);
});

it("ignores a decelerating fling beginning at the boundary", () => {
  const result = replay(
    [60, 55, 48, 42, 38, 25, 14, 8, 5, 3, 2, 2, 2].map((delta, i) => [
      i * 16,
      delta,
      true,
    ]),
  );
  expect(result.at(-1)!.next.blocked).toBe(true);
  expect(result.some((r) => r.next.armed || r.switchFile)).toBe(false);
});

it.each([1, -1])(
  "cancels even an armed gesture on reversal or entering another scroll range (%s)",
  (direction) => {
    const events: Packet[] = Array.from({ length: 16 }, (_, i) => [
      16 * i,
      8 * direction,
      true,
    ]);
    const reversed = replay([
      ...events,
      [250, -8 * direction, true],
      [265, 30 * direction, true],
    ]);
    expect(reversed[15].next.armed).toBe(true);
    expect(reversed.slice(16).every((r) => !r.cue && r.next.blocked)).toBe(
      true,
    );
    expect(releaseFileEdgeGesture(reversed.at(-1)!.next, 425)).toBe(false);
    const moved = replay([...events, [250, 8 * direction, false]]);
    expect(moved.at(-1)!.next.blocked).toBe(true);
  },
);

it("keeps a release arm through harmless decay and subpixel sign noise", () => {
  const events: Packet[] = Array.from({ length: 16 }, (_, i) => [
    16 * i,
    8,
    true,
  ]);
  const result = replay([
    ...events,
    [248, -0.5, true],
    [256, 7, true],
    [272, 5, true],
    [288, 3, true],
  ]);
  expect(result.slice(15).every((r) => r.cue && r.next.armed)).toBe(true);
  expect(releaseFileEdgeGesture(result.at(-1)!.next, 448)).toBe(true);
});

it.each([1, -1])(
  "discrete wheel switches when three notches span 180ms and consumes the rest of the burst (%s)",
  (direction) => {
    const result = replay([
      [0, 16 * direction, true, true],
      [90, 16 * direction, true, true],
      [180, 16 * direction, true, true],
      [245, 16 * direction, true, true],
      [300, -16 * direction, true, true],
    ]);
    expect(result.map((r) => r.switchFile)).toEqual([
      false,
      false,
      true,
      false,
      false,
    ]);
    expect(releaseFileEdgeGesture(result[2].next, 340)).toBe(false);
  },
);

it("does not page a discrete fast burst from inside or a three-notch burst under 180ms", () => {
  const initial = replay([
    [0, 16, false, true],
    [90, 16, true, true],
    [180, 16, true, true],
    [270, 16, true, true],
  ]);
  expect(initial.some((r) => r.switchFile || r.cue)).toBe(false);
  const fast = replay([
    [0, 16, true, true],
    [50, 16, true, true],
    [100, 16, true, true],
  ]);
  expect(fast.some((r) => r.switchFile)).toBe(false);
});

it("pulls down at the top, lifts the bottom, and caps movement at 36 pixels", () => {
  expect(fileEdgePullOffset(-1, 0)).toBe(0);
  expect(fileEdgePullOffset(1, 24)).toBeLessThan(0);
  expect(fileEdgePullOffset(1, 24)).toBeGreaterThan(-36);
  expect(fileEdgePullOffset(1, 120, 120)).toBe(-36);
  expect(fileEdgePullOffset(-1, 120, 120)).toBe(36);
  expect(fileEdgePullOffset(-1, 150, 120)).toBe(36);
});
