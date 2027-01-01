import { describe, expect, it } from "vitest";
import {
  acknowledgeHistory,
  cacheHistory,
  completeHistory,
  observeLaunch,
  pendingForRun,
  readWhatsNewState,
} from "@/features/updates/whats-new-state";

const notes = [
  { version: "0.15.116", body: "## Added\n- New behavior" },
  { version: "0.15.115", body: "## Fixed\n- Fixed behavior" },
];
const range = { from: "0.15.114", to: "0.15.116" };
describe("post-install What's New history", () => {
  it("does not invent a previous installed version on first adoption", () => {
    for (const legacy of ["", "invalid", "0.15.116-preview"]) {
      const state = observeLaunch("0.15.116", null, legacy);
      expect(state.lastRunVersion).toBe("0.15.116");
      expect(state.acknowledgedVersion).toBeNull();
      expect(pendingForRun(state)).toBeNull();
    }
  });
  it("uses the former getVersion-backed run marker without acknowledging it", () => {
    const state = observeLaunch("0.15.116", null, "0.15.114");
    expect(pendingForRun(state)).toEqual(range);
    expect(state.acknowledgedVersion).toBeNull();
  });
  it("retains an incomplete upgrade across restarts and extends skipped releases", () => {
    const first = observeLaunch("0.15.116", null, "0.15.114");
    expect(pendingForRun(observeLaunch("0.15.116", first, ""))).toEqual(range);
    expect(pendingForRun(observeLaunch("0.15.118", first, ""))).toEqual({
      from: "0.15.114",
      to: "0.15.118",
    });
  });
  it("requires complete exact release-history evidence before acknowledgement", () => {
    const state = observeLaunch("0.15.116", null, "0.15.114");
    expect(acknowledgeHistory(state, range)).toBe(state);
    expect(completeHistory(range, { notes, recentOnly: true })).toBeNull();
    expect(
      completeHistory(range, { notes: [notes[1]], recentOnly: false }),
    ).toBeNull();
    expect(
      completeHistory(range, {
        notes: [...notes, notes[0]],
        recentOnly: false,
      }),
    ).toBeNull();
    expect(
      completeHistory(range, {
        notes: [{ version: range.to, body: " " }, notes[1]],
        recentOnly: false,
      }),
    ).toBeNull();
    expect(
      completeHistory(range, {
        notes: [...notes, { version: range.from, body: "old" }],
        recentOnly: false,
      }),
    ).toBeNull();
    expect(completeHistory(range, { notes, recentOnly: false })).toEqual({
      ...range,
      notes,
    });
  });
  it("acknowledges complete current history only and reopens it offline without repeating", () => {
    const state = observeLaunch("0.15.116", null, "0.15.114");
    const cached = cacheHistory(state, { ...range, notes });
    const acked = acknowledgeHistory(cached, range);
    expect(acked.lastAcknowledgedRange).toEqual(range);
    expect(acked.cached).toEqual({ ...range, notes });
    expect(acked.acknowledgedVersion).toBe(range.to);
    expect(pendingForRun(observeLaunch("0.15.116", acked, ""))).toBeNull();
    const later = observeLaunch("0.15.117", acked, "");
    expect(pendingForRun(later)).toEqual({ from: "0.15.116", to: "0.15.117" });
    expect(acknowledgeHistory(later, range)).toBe(later);
  });
  it("does not pop on downgrade and does not repeat an acknowledged reinstall", () => {
    const acked = acknowledgeHistory(
      cacheHistory(observeLaunch("0.15.116", null, "0.15.114"), {
        ...range,
        notes,
      }),
      range,
    );
    const down = observeLaunch("0.15.115", acked, "");
    expect(pendingForRun(down)).toBeNull();
    expect(down.lastRunVersion).toBe("0.15.115");
    expect(pendingForRun(observeLaunch("0.15.116", down, ""))).toBeNull();
  });
  it("fails closed on corrupt stored history", () => {
    expect(() => readWhatsNewState({ lastRunVersion: "0.15.116" })).toThrow();
    expect(() =>
      readWhatsNewState({
        lastRunVersion: "0.15.116",
        acknowledgedVersion: null,
        pending: null,
        lastAcknowledgedRange: null,
        cached: { ...range, notes: [] },
      }),
    ).toThrow();
    expect(readWhatsNewState(undefined)).toBeNull();
    const state = cacheHistory(observeLaunch("0.15.116", null, "0.15.114"), {
      ...range,
      notes,
    });
    expect(readWhatsNewState(JSON.parse(JSON.stringify(state)))).toEqual(state);
  });
});
