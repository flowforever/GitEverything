import { describe, expect, it } from "vitest";
import {
  curatedClosedSessionPresentation,
  curatedHarnessStatus,
} from "@/features/extensions/CuratedHarnessPanel";

const opencode = {
  id: "giteverything.opencode",
  provider: "opencode",
  source: "host-catalog",
  existingIntegration: "unchanged",
  readiness: "native-selection-unavailable",
  grant: "unavailable",
  executionAuthorized: false,
};
const pi = {
  ...opencode,
  id: "giteverything.pi",
  provider: "pi",
  existingIntegration: "not-integrated",
};
const nativeSession = {
  state: "native-authority-unavailable",
  attach: false,
  send: false,
  cancel: false,
  resume: false,
  stream: false,
};
describe("host native Harness lifecycle availability", () => {
  it("keeps old exact host receipts and new explicitly closed lifecycle receipts", () => {
    expect(curatedHarnessStatus([opencode, pi])).toEqual({
      opencode: { readiness: "native-selection-unavailable" },
      pi: { readiness: "native-selection-unavailable" },
    });
    expect(
      curatedHarnessStatus([
        { ...opencode, nativeSession },
        { ...pi, nativeSession },
      ]),
    ).toEqual({
      opencode: {
        readiness: "native-selection-unavailable",
        nativeSessionUnavailable: true,
      },
      pi: {
        readiness: "native-selection-unavailable",
        nativeSessionUnavailable: true,
      },
    });
  });
  it("refuses any active, unknown, extra or incomplete native session availability", () => {
    for (const operation of ["attach", "send", "cancel", "resume", "stream"]) {
      expect(
        curatedHarnessStatus([
          {
            ...opencode,
            nativeSession: { ...nativeSession, [operation]: true },
          },
        ]),
      ).toBeNull();
    }
    for (const invalid of [
      null,
      [],
      { ...nativeSession, state: "available" },
      { ...nativeSession, providerSessionId: "foreign" },
      { ...nativeSession, stream: undefined },
    ]) {
      expect(
        curatedHarnessStatus([{ ...opencode, nativeSession: invalid }]),
      ).toBeNull();
    }
    expect(
      curatedHarnessStatus([{ ...opencode, nativeSession, owner: "foreign" }]),
    ).toBeNull();
    expect(
      curatedHarnessStatus([
        { ...opencode, nativeSession },
        { ...pi, nativeSession: { ...nativeSession, send: true } },
      ]),
    ).toBeNull();
  });
  it("projects only exact closed native lifecycle status and source-local launch policy", () => {
    expect(curatedClosedSessionPresentation([opencode, pi], "pi")).toBeNull();
    const closed = [
      { ...opencode, nativeSession },
      { ...pi, nativeSession },
    ];
    expect(curatedClosedSessionPresentation(closed, "pi")).toEqual({
      operations: ["Attach", "Send", "Cancel", "Stream", "Resume"],
      localDeveloperLaunch:
        "fixed-recipe-awaiting-independent-native-launch-authority",
    });
    expect(curatedClosedSessionPresentation(closed, "opencode")).toEqual({
      operations: ["Attach", "Send", "Cancel", "Stream", "Resume"],
      localDeveloperLaunch: "attach-only-no-verified-isolated-startup",
    });
    expect(
      curatedClosedSessionPresentation(
        [{ ...opencode, nativeSession: { ...nativeSession, send: true } }],
        "opencode",
      ),
    ).toBeNull();
    expect(
      curatedClosedSessionPresentation([{ ...opencode, nativeSession }], "pi"),
    ).toBeNull();
  });
});
