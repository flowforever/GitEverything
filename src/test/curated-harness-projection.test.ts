import assert from "node:assert/strict";
import { test } from "vitest";
import {
  CuratedProjectionSubscription,
  parseCuratedProjectionBinding,
  parseCuratedProjectionFrame,
} from "@/lib/extensions/curated-harness-projection";

const binding = {
  subscriptionId: "10000000-0000-4000-8000-000000000001",
  runId: "20000000-0000-4000-8000-000000000001",
  generation: "2",
  provider: "pi",
};
const frame = (
  deliverySequence: number,
  nativeSequence: number,
  outcome: null | "completed" | "failed" | "cancelled" = null,
) => ({
  ...binding,
  deliverySequence,
  nativeSequence,
  assistantText: "normalized text",
  tools: [{ key: "a".repeat(64), category: "read", status: "completed" }],
  checkoutChanges: ["src/example.ts"],
  outcome,
});
function fixture() {
  let callback: ((frame: unknown) => void) | null = null;
  let stopped = 0,
    closed = 0;
  return {
    source: {
      async open() {
        return {
          binding,
          listen(cb: (frame: unknown) => void) {
            callback = cb;
            return () => {
              stopped++;
              callback = null;
            };
          },
          close() {
            closed++;
          },
        };
      },
    },
    emit(v: unknown) {
      callback?.(v);
    },
    counts() {
      return [stopped, closed];
    },
  };
}
test("accepts exact normalized Pi frames, duplicates are idempotent, terminal only native outcome", async () => {
  const f = fixture(),
    sub = new CuratedProjectionSubscription(),
    seen: unknown[] = [];
  await sub.start(f.source, (s) => {
    seen.push(s);
    s.assistantText = "mutated outside";
  });
  f.emit(frame(1, 3));
  f.emit(frame(1, 3));
  assert.equal(seen.length, 1);
  assert.equal(sub.read()?.assistantText, "normalized text");
  assert.equal(sub.read()?.outcome, null);
  f.emit(frame(2, 7, "completed"));
  assert.equal(seen.length, 2);
  assert.equal(sub.read()?.outcome, "completed");
  f.emit(frame(3, 8));
  await Promise.resolve();
  assert.equal(sub.read(), null);
  assert.deepEqual(f.counts(), [1, 1]);
});
test("foreign run, generation and subscription never alter exact owner route", async () => {
  const f = fixture(),
    sub = new CuratedProjectionSubscription(),
    seen: unknown[] = [];
  await sub.start(f.source, (s) => seen.push(s));
  for (const change of [
    { generation: "3" },
    { subscriptionId: "30000000-0000-4000-8000-000000000001" },
    { runId: "40000000-0000-4000-8000-000000000001" },
    { provider: "opencode" },
  ])
    f.emit({ ...frame(1, 1), ...change, untrustedExtra: "ignored foreign" });
  assert.equal(seen.length, 0);
  assert.deepEqual(f.counts(), [0, 0]);
  f.emit(frame(1, 4));
  assert.equal(seen.length, 1);
  f.emit({ ...frame(1, 4), assistantText: "conflicting duplicate" });
  await Promise.resolve();
  assert.deepEqual(f.counts(), [1, 1]);
});
test("gaps and nonmonotonic provider sequence fail closed, no false terminal", async () => {
  const f = fixture(),
    sub = new CuratedProjectionSubscription();
  await sub.start(f.source, () => {
    /* Intentionally no observation callback in this fixture. */
  });
  f.emit(frame(1, 10));
  f.emit(frame(3, 11, "completed"));
  assert.equal(sub.read(), null);
  await Promise.resolve();
  assert.deepEqual(f.counts(), [1, 1]);
  const g = fixture(),
    u = new CuratedProjectionSubscription();
  await u.start(g.source, () => {
    /* Intentionally no observation callback in this fixture. */
  });
  g.emit(frame(1, 2));
  g.emit(frame(2, 2, "cancelled"));
  assert.equal(u.read(), null);
});
test("strict normalized fields, bounded text paths and duplicate tool identities", () => {
  assert.throws(() =>
    parseCuratedProjectionBinding({ ...binding, generation: "01" }),
  );
  assert.throws(() =>
    parseCuratedProjectionBinding({
      ...binding,
      generation: "18446744073709551616",
    }),
  );
  for (const change of [
    { provider: "codex" },
    { nativeSequence: 1025 },
    { assistantText: "x".repeat(65537) },
    { checkoutChanges: ["../secret"] },
    { checkoutChanges: ["/secret"] },
    { checkoutChanges: ["C:\\secret"] },
    { outcome: "done" },
    { credentials: "secret" },
    { tools: [frame(1, 1).tools[0], frame(1, 1).tools[0]] },
  ])
    assert.throws(() =>
      parseCuratedProjectionFrame({ ...frame(1, 1), ...change }),
    );
  assert.equal(
    parseCuratedProjectionFrame({
      ...frame(1, 1),
      provider: "opencode",
      checkoutChanges: null,
      outcome: "failed",
    }).outcome,
    "failed",
  );
});
test("dispose before native open resolves closes exact owner without registering a callback", async () => {
  let release: (
    value: Awaited<ReturnType<ReturnType<typeof fixture>["source"]["open"]>>,
  ) => void = () => {
    /* Intentionally no observation callback in this fixture. */
  };
  const f = fixture(),
    sub = new CuratedProjectionSubscription();
  const pending = sub.start(
    {
      open: () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    },
    () => {
      throw new Error("unexpected callback");
    },
  );
  await sub.dispose();
  release(await f.source.open());
  await pending;
  assert.deepEqual(f.counts(), [0, 1]);
  assert.equal(sub.read(), null);
});
