import assert from "node:assert/strict";
import test from "node:test";
import { qualifiedWheelGesture } from "./qualified-wheel-gesture.mjs";

// Deterministic tests exercise only the *qualification logic*. The real
// browser path measures performance.now() and dispatches real WheelEvents.
function fixture({
  stallAfter,
  switchAfter = 26,
  skipAfter,
  gap = 40,
  delayDeliveryOf,
} = {}) {
  let t = 0;
  let sent = 0;
  let file = "one";
  const result = qualifiedWheelGesture({
    current: () => file,
    now: () => t,
    wheel: (delta) => {
      assert.equal(delta, 50);
      sent++;
      if (sent === switchAfter) file = "two";
      if (sent === skipAfter) file = "three";
      if (sent === delayDeliveryOf) t += 36;
      return t;
    },
    wait: async () => {
      t += sent === stallAfter ? gap : 4;
    },
    hasCue: () => false,
  });
  return { result, sent: () => sent };
}

test("qualified continuous push and measured five-packet tail", async () => {
  const f = fixture();
  const r = await f.result;
  assert.equal(r.error, undefined);
  assert.equal(r.invalidHostStream, undefined);
  assert.equal(r.duration, 100);
  assert.equal(r.events, 26);
  assert.equal(r.maxGap, 4);
  assert.equal(r.next, "two");
  assert.equal(r.after, "two");
  assert.equal(r.hidden, true);
  assert.equal(f.sent(), 31);
});

test("40ms exact or greater invalidates delivery before sending the next packet", async () => {
  for (const gap of [40, 40.9]) {
    const f = fixture({ stallAfter: 1, gap });
    const r = await f.result;
    assert.equal(r.invalidHostStream, true);
    assert.equal(r.phase, "push");
    assert.equal(r.maxGap, gap);
    assert.equal(f.sent(), 1);
  }
});

test("39.9ms is still continuous and is not retried", async () => {
  const f = fixture({ stallAfter: 1, gap: 39.9 });
  const r = await f.result;
  assert.equal(r.error, undefined);
  assert.equal(r.maxGap, 39.9);
});

test("tail stall after a qualified switch invalidates the stream", async () => {
  const f = fixture({ stallAfter: 28 });
  const r = await f.result;
  assert.equal(r.invalidHostStream, true);
  assert.equal(r.phase, "tail");
  assert.equal(r.next, "two");
  assert.equal(f.sent(), 28);
});

test("early switch remains an application failure even if followed by a stall", async () => {
  const f = fixture({ switchAfter: 3, stallAfter: 3 });
  const r = await f.result;
  assert.equal(r.invalidHostStream, undefined);
  assert.equal(r.error, "Switched before approved push");
});

test("skipped momentum remains failure, not classified as host invalid", async () => {
  const f = fixture({ skipAfter: 27, stallAfter: 27 });
  const r = await f.result;
  assert.equal(r.invalidHostStream, undefined);
  assert.equal(r.error, "Momentum skipped another file");
});

test("valid stream without application switch fails rather than retrying", async () => {
  const f = fixture({ switchAfter: Infinity });
  const r = await f.result;
  assert.equal(r.invalidHostStream, undefined);
  assert.equal(r.error, "Valid continuous push did not switch");
  assert.equal(f.sent(), 64);
});

test("late observed second packet cannot be qualified by earlier scheduling time", async () => {
  const f = fixture({ delayDeliveryOf: 2 });
  const r = await f.result;
  assert.equal(r.invalidHostStream, true);
  assert.equal(r.maxGap, 40);
  assert.equal(f.sent(), 2);
});
