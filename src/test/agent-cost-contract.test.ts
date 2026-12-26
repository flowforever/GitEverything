import { describe, expect, it } from "vitest";
import { estimateRunCost, formatUsd, sessionCost } from "@/lib/ai/cost";

const session = (...costs: (number | null)[]) => ({
  turns: costs.map((costUsd) => ({ costUsd })),
});

describe("recorded agent costs", () => {
  it("totals only recorded costs over all turns without inventing missing spend", () => {
    expect(sessionCost(session(0.125, null, 0.25))).toBe(0.375);
    expect(sessionCost(session(null, null))).toBe(0);
  });

  it("returns an unknown estimate when no nonzero cost was reported", () => {
    expect(estimateRunCost([session(), session(null), session(0)])).toEqual({
      perSession: null,
      sampleSize: 0,
    });
  });

  it("estimates from the recorded session totals and excludes unknown or zero-only samples", () => {
    expect(
      estimateRunCost([
        session(0.125, 0.375),
        session(null, 1),
        session(null),
        session(0),
      ]),
    ).toEqual({ perSession: 0.75, sampleSize: 2 });
    expect(formatUsd(0.084)).toBe("$0.084");
    expect(formatUsd(1.2345)).toBe("$1.23");
  });
});
