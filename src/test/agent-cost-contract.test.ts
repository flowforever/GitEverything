import { describe, expect, it } from "vitest";
import type { ReviewEvent } from "@/lib/ai/agent";
import { estimateRunCost, formatUsd, sessionCost } from "@/lib/ai/cost";
import { createChannelGate, createCliSettle } from "@/lib/ai/stream-settle";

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

const done = (
  text: string,
  costUsd: number | null,
  isError = false,
): ReviewEvent => ({ kind: "done", text, costUsd, isError });
const channel = (boundMs = 20) => {
  const events: ReviewEvent[] = [];
  return {
    events,
    gate: createChannelGate({ boundMs, deliver: (e) => events.push(e) }),
  };
};

it("independent runs retain channel terminal cost instead of duplicate return or late conflicting cost", async () => {
  const a = channel(),
    b = channel();
  const ar = a.gate.finish(done("returned A", 0.99)),
    br = b.gate.finish(done("returned B", null));
  a.gate.onMessage({ kind: "delta", text: "A partial" });
  b.gate.onMessage(done("B explicitly zero", 0));
  a.gate.onMessage(done("A reported first", 0.125));
  a.gate.onMessage(done("A repeated", 0.125));
  b.gate.onMessage(done("B repeated", 0.8));
  await Promise.all([ar, br]);
  expect(a.events).toEqual([
    { kind: "delta", text: "A partial" },
    done("A reported first", 0.125),
  ]);
  expect(b.events).toEqual([done("B explicitly zero", 0)]);
});
it("return-only terminal is replayed once and late channel cost cannot replace it", async () => {
  const a = channel(1);
  await a.gate.finish(done("return-only", 0.375));
  a.gate.onMessage(done("late", 0.9));
  expect(a.events).toEqual([done("return-only", 0.375)]);
});
it("errored terminal retains reported cost and ignores post-terminal duplicates", () => {
  const m = createCliSettle({
    setText: () => undefined,
    setStatus: () => undefined,
  });
  m.onEvent({ kind: "delta", text: "partial" });
  expect(m.onEvent(done("Usage limit reached", 0.25, true))).toMatchObject({
    kind: "failed",
    costUsd: 0.25,
  });
  expect(m.onEvent(done("duplicate", 0.9))).toBeNull();
  expect(m.finish(done("late return", 1), false)).toBeNull();
});
it("reported zero and unknown are distinct wire costs, and historical estimate excludes both zero-only and unknown-only", async () => {
  const u = channel(),
    z = channel(),
    r = channel();
  const unknown = done("unknown", null),
    zero = done("zero", 0),
    recorded = done("actual", 0.4);
  u.gate.onMessage(unknown);
  z.gate.onMessage(zero);
  r.gate.onMessage(recorded);
  await Promise.all([
    u.gate.finish(null),
    z.gate.finish(null),
    r.gate.finish(null),
  ]);
  expect(u.events).toEqual([unknown]);
  expect(z.events).toEqual([zero]);
  if (
    unknown.kind !== "done" ||
    zero.kind !== "done" ||
    recorded.kind !== "done"
  )
    throw Error("Fixture terminal kind");
  const sessions = [
    { turns: [unknown] },
    { turns: [zero] },
    { turns: [recorded, unknown] },
  ];
  expect(sessionCost(sessions[2])).toBe(0.4);
  expect(estimateRunCost(sessions)).toEqual({ perSession: 0.4, sampleSize: 1 });
});
it("bare return with cancellation yields no reported terminal or fabricated billing", async () => {
  const a = channel();
  a.gate.onMessage({ kind: "delta", text: "partial" });
  await a.gate.finish(null);
  expect(a.events).toEqual([{ kind: "delta", text: "partial" }]);
  const m = createCliSettle({
    setText: () => undefined,
    setStatus: () => undefined,
  });
  m.onEvent({ kind: "delta", text: "partial" });
  expect(m.finish(null, true)).toEqual({ kind: "cancelled" });
});
