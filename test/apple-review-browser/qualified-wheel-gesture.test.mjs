import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { Worker } from "node:worker_threads";
import {
  createWheelPacketCadence,
  qualifiedWheelGesture,
} from "./qualified-wheel-gesture.mjs";

// Deterministic tests exercise only the qualifier's classification logic.
// The actual browser adapter uses delivered performance.now() timestamps,
// production WheelEvents, real task yields and a real rendering settle.
function fixture({
  tail = false,
  stallAfter,
  gap = 40,
  delayDeliveryOf,
  blockDispatchOf,
  earlySwitch,
  skipAtTail,
  noSwitch,
  deferred = true,
  settleDelay = 300,
  tinyGap = false,
  earlyPullEnd,
  tailPullAt,
  expensiveDispatch = false,
} = {}) {
  let t = 0;
  let start = null;
  let sent = 0;
  let push = 0;
  let yields = 0;
  let file = "one";
  let pending = "one";
  let pulling = true;
  let settled = false;
  const result = qualifiedWheelGesture({
    current: () => file,
    expectedNext: "two",
    tail,
    now: () => t,
    wheel: (delta) => {
      assert.equal(delta, 50);
      sent++;
      if (sent === delayDeliveryOf) t += 36;
      const delivered = t;
      start ??= delivered;
      if (
        (earlySwitch === sent ||
          (!noSwitch && delivered - start >= 100 && sent >= 4)) &&
        pending === "one"
      ) {
        push = sent;
        pending = "two";
        // A deliberately early switch must be visible before another packet.
        if (!deferred || earlySwitch === sent) file = pending;
      }
      pulling =
        pending === "one" &&
        !(noSwitch && delivered - start >= 100 && sent >= 4);
      if (sent === earlyPullEnd) pulling = false;
      if (tailPullAt && push && sent === push + tailPullAt) pulling = true;
      if (skipAtTail && push && sent === push + skipAtTail) {
        pending = "three";
        if (!deferred) file = pending;
      }
      if (sent === blockDispatchOf) t += 40;
      if (expensiveDispatch) t += 30;
      return delivered;
    },
    yieldPacket: () => {
      if (expensiveDispatch) return undefined;
      yields++;
      t += sent === stallAfter ? gap : tinyGap ? 0.1 : 4;
      return Promise.resolve();
    },
    settle: async () => {
      settled = true;
      file = pending;
      t += settleDelay;
    },
    hasCue: () => false,
    isPulling: () => pulling,
  });
  return {
    result,
    sent: () => sent,
    yields: () => yields,
    settled: () => settled,
  };
}

test("qualifying push alone switches exactly once without tail input", async () => {
  const f = fixture();
  const r = await f.result;
  assert.equal(r.error, undefined);
  assert.equal(r.duration, 100);
  assert.equal(r.events, 26);
  assert.equal(r.tailPackets, 0);
  assert.equal(r.maxGap, 4);
  assert.equal(r.next, "two");
  assert.equal(r.after, "two");
  assert.equal(f.sent(), 26);
  assert.equal(f.yields(), 25);
  assert.ok(f.settled());
});

test("five actual tail packets precede a deferred expensive render", async () => {
  const f = fixture({ tail: true, settleDelay: 300 });
  const r = await f.result;
  assert.equal(r.error, undefined);
  assert.equal(r.duration, 100);
  assert.equal(r.events, 26);
  assert.equal(r.tailPackets, 5);
  assert.equal(r.maxGap, 4);
  assert.equal(r.next, "two");
  assert.equal(r.after, "two");
  assert.equal(r.hidden, true);
  assert.equal(f.sent(), 31);
  // No yield or render wait is inserted between switch and tail.
  assert.equal(f.yields(), 25);
  assert.ok(f.settled());
});

test("40ms exact or greater invalidates before sending the next packet", async () => {
  for (const gap of [40, 40.9]) {
    const f = fixture({ stallAfter: 1, gap });
    const r = await f.result;
    assert.equal(r.invalidHostStream, true);
    assert.equal(r.phase, "push");
    assert.equal(r.maxGap, gap);
    assert.equal(f.sent(), 1);
    assert.equal(f.settled(), false);
  }
});

test("39.9ms is continuous and not retried", async () => {
  const f = fixture({ stallAfter: 1, gap: 39.9 });
  const r = await f.result;
  assert.equal(r.error, undefined);
  assert.equal(r.maxGap, 39.9);
});

test("blocked threshold dispatch invalidates same-task tail, never passes", async () => {
  const f = fixture({ tail: true, blockDispatchOf: 26 });
  const r = await f.result;
  assert.equal(r.invalidHostStream, true);
  assert.equal(r.phase, "tail");
  assert.equal(r.tailPackets, 0);
  assert.equal(f.sent(), 26);
  assert.equal(f.settled(), false);
});

test("tail stalls after some packets still invalidate the full stream", async () => {
  const f = fixture({ tail: true, blockDispatchOf: 28 });
  const r = await f.result;
  assert.equal(r.invalidHostStream, true);
  assert.equal(r.phase, "tail");
  assert.equal(r.tailPackets, 2);
  assert.equal(f.sent(), 28);
});

test("early application switch remains fatal even before a scheduling stall", async () => {
  const f = fixture({ earlySwitch: 3, blockDispatchOf: 3 });
  const r = await f.result;
  assert.equal(r.invalidHostStream, undefined);
  assert.equal(r.error, "Switched before approved push");
});

test("synchronous skipped momentum remains fatal even before a stall", async () => {
  const f = fixture({
    tail: true,
    deferred: false,
    skipAtTail: 1,
    blockDispatchOf: 27,
  });
  const r = await f.result;
  assert.equal(r.invalidHostStream, undefined);
  assert.equal(r.error, "Momentum skipped another file");
});

test("deferred skipped momentum cannot pass by accepting any different file", async () => {
  const f = fixture({ tail: true, skipAtTail: 3 });
  const r = await f.result;
  assert.equal(r.invalidHostStream, undefined);
  assert.equal(r.error, "Momentum skipped another file");
  assert.equal(r.after, "three");
  assert.equal(r.tailPackets, 5);
});

test("valid threshold without application switch fails instead of retrying", async () => {
  const f = fixture({ noSwitch: true });
  const r = await f.result;
  assert.equal(r.invalidHostStream, undefined);
  assert.equal(r.error, "Valid continuous push did not switch");
  assert.equal(f.sent(), 26);
});

test("late observed second delivery cannot qualify from earlier scheduling time", async () => {
  const f = fixture({ delayDeliveryOf: 2 });
  const r = await f.result;
  assert.equal(r.invalidHostStream, true);
  assert.equal(r.maxGap, 40);
  assert.equal(f.sent(), 2);
});

test("a bounded too-short stream cannot pass by reaching only distance", async () => {
  const f = fixture({ tinyGap: true });
  const r = await f.result;
  assert.equal(r.invalidHostStream, undefined);
  assert.match(r.error, /did not reach approved threshold/);
  assert.equal(f.sent(), 64);
  assert.equal(f.settled(), false);
});

test("a deferred premature pull end fails before any render wait or host retry", async () => {
  const f = fixture({ earlyPullEnd: 3, blockDispatchOf: 3 });
  const r = await f.result;
  assert.equal(r.error, "Pull ended before approved threshold");
  assert.equal(r.invalidHostStream, undefined);
  assert.equal(f.sent(), 3);
});

test("tail starting another pull fails even without a committed second file", async () => {
  const f = fixture({ tail: true, tailPullAt: 2 });
  const r = await f.result;
  assert.equal(r.error, "Momentum started another pull");
  assert.equal(r.invalidHostStream, undefined);
});

test("expensive actual dispatch needs no extra task delay", async () => {
  const f = fixture({ tail: true, expensiveDispatch: true });
  const r = await f.result;
  assert.equal(r.error, undefined);
  assert.equal(r.events, 5);
  assert.equal(r.tailPackets, 5);
  assert.equal(r.duration, 120);
  assert.equal(r.maxGap, 30);
  assert.equal(f.yields(), 0);
});

function bracketedFixture({
  actualThreshold = 100,
  firstOffset = 0,
  before = 2,
  after = 3,
  fail = false,
} = {}) {
  let clock = 0;
  let started;
  let pulling = true;
  let pending = "one";
  let selected = "one";
  let sent = 0;
  return qualifiedWheelGesture({
    current: () => selected,
    expectedNext: "two",
    now: () => clock,
    wheel: () => {
      const capture = clock;
      const handler = capture + (sent === 0 ? firstOffset : before);
      sent++;
      started ??= handler;
      if (!fail && handler - started >= actualThreshold && sent >= 4) {
        pulling = false;
        pending = "two";
      }
      clock = Math.max(handler, capture + after);
      return { before: capture, after: clock };
    },
    yieldPacket: () => {
      clock += 10 - after;
      return Promise.resolve();
    },
    settle: async () => {
      selected = pending;
    },
    hasCue: () => false,
    isPulling: () => pulling,
  });
}

test("capture elapsed 100 is not alone a proven handler threshold", async () => {
  // Handler clock first = 3, packet at capture100 reads 102 (<100 elapsed).
  // Its still-active pull is legitimate; packet at capture110 proves ≥100.
  const r = await bracketedFixture({ firstOffset: 3 });
  assert.equal(r.error, undefined);
  assert.equal(r.duration, 107);
  assert.equal(r.durationUpper, 113);
  assert.equal(r.events, 12);
  assert.equal(r.after, "two");
});

test("ambiguous actual switch is not accepted and can use a fresh scene", async () => {
  const r = await bracketedFixture({ firstOffset: 0 });
  assert.equal(r.invalidHostStream, true);
  assert.equal(r.phase, "threshold-clock");
  assert.equal(r.duration, 97);
  assert.equal(r.durationUpper, 103);
});

test("known early actual switch stays a product failure", async () => {
  const r = await bracketedFixture({ actualThreshold: 60 });
  assert.equal(r.invalidHostStream, undefined);
  assert.equal(r.error, "Pull ended before approved threshold");
});

test("known eligible actual stream without switch stays a product failure", async () => {
  const r = await bracketedFixture({ firstOffset: 3, fail: true });
  assert.equal(r.invalidHostStream, undefined);
  assert.equal(r.error, "Qualified packet did not end the pull");
  assert.equal(r.duration, 107);
  assert.equal(r.maxGap, 13);
});

test("independent worker schedules real tasks with at most one unacknowledged tick", async () => {
  let worker, adapter, termination;
  let messages = 0;
  let holdAck = true;
  let held = false;
  const cadence = createWheelPacketCadence({
    // Execute the exact browser producer script inside a real Node worker,
    // adapting only the browser message port API.
    createWorker(source) {
      worker = new Worker(
        `const { parentPort } = require("node:worker_threads");
        globalThis.postMessage = data => parentPort.postMessage(data);
        parentPort.on("message", data => globalThis.onmessage?.({data}));
        ${source}`,
        { eval: true },
      );
      adapter = {
        onmessage: null,
        onerror: null,
        postMessage(data) {
          if (holdAck) held = true;
          else worker.postMessage(data);
        },
        terminate() {
          termination = worker.terminate();
        },
      };
      worker.on("message", (data) => {
        messages++;
        adapter.onmessage?.({ data });
      });
      worker.on("error", (error) => adapter.onerror?.(error));
      return adapter;
    },
  });
  try {
    await cadence.start();
    assert.equal(held, true);
    assert.equal(messages, 1);
    // Independent producer is running, but cannot queue a backlog.
    await delay(32);
    assert.equal(messages, 1);
    holdAck = false;
    const before = performance.now();
    const next = cadence.waitAfter(before);
    worker.postMessage("ack");
    if (next) await next;
    assert.ok(performance.now() - before >= 4);
    assert.ok(messages >= 2 || next === undefined);
  } finally {
    cadence.close();
    await termination;
  }
  assert.ok(termination, "producer was terminated");
  assert.equal(adapter.onmessage, null);
});

test("cadence drops premature ticks, skips delay after expensive dispatch and cancels outstanding wait", async () => {
  let t = 0;
  const posted = [];
  let terminated = 0;
  const producer = {
    onmessage: null,
    onerror: null,
    postMessage: (value) => posted.push(value),
    terminate: () => terminated++,
  };
  const cadence = createWheelPacketCadence({
    createWorker: () => producer,
    now: () => t,
  });
  try {
    const ready = cadence.start();
    producer.onmessage({ data: 1 });
    await ready;
    let woke = false;
    const wait = cadence.waitAfter(0).then(() => {
      woke = true;
    });
    t = 3;
    producer.onmessage({ data: 2 });
    await Promise.resolve();
    assert.equal(woke, false);
    t = 4;
    producer.onmessage({ data: 3 });
    await wait;
    assert.equal(woke, true);
    assert.equal(cadence.waitAfter(0), undefined);
    const pending = cadence.waitAfter(t);
    const rejected = assert.rejects(pending, /closed/);
    cadence.close();
    await rejected;
    assert.equal(terminated, 1);
    assert.deepEqual(posted, ["ack", "ack", "ack"]);
  } finally {
    cadence.close();
  }
});

test("qualified gesture owns independent cadence lifetime and still rejects a real late task", async () => {
  let t = 0;
  let started = 0;
  let closed = 0;
  let sent = 0;
  const result = await qualifiedWheelGesture({
    current: () => "one",
    expectedNext: "two",
    now: () => t,
    wheel: () => {
      sent++;
      return { before: t, after: t + 1 };
    },
    isPulling: () => true,
    hasCue: () => false,
    createCadence: () => ({
      start: async () => {
        started++;
      },
      waitAfter: () => {
        t += 40;
        return Promise.resolve();
      },
      close: () => {
        closed++;
      },
    }),
  });
  assert.equal(started, 1);
  assert.equal(closed, 1);
  assert.equal(sent, 1);
  assert.equal(result.invalidHostStream, true);
  assert.equal(result.maxGap, 40);
  assert.equal(result.timing.invalidGapKind, "before-dispatch");
  assert.equal(result.timing.maxDispatchMs, 1);
  assert.equal(result.timing.maxTaskDelayMs, 39);
});

test("independent cadence is closed even on producer startup failure", async () => {
  let closed = 0;
  await assert.rejects(
    qualifiedWheelGesture({
      current: () => "one",
      expectedNext: "two",
      wheel: () => {
        throw Error("no actual wheel should be delivered");
      },
      createCadence: () => ({
        start: async () => {
          throw Error("producer failed");
        },
        waitAfter: () => undefined,
        close: () => {
          closed++;
        },
      }),
    }),
    /producer failed/,
  );
  assert.equal(closed, 1);
});

function sampledFixture({ dispatch = 31, offset = 2, overrideSample } = {}) {
  let t = 0;
  let n = 0;
  let first;
  let pulling = true;
  let current = "one";
  let pending = "one";
  return qualifiedWheelGesture({
    current: () => current,
    expectedNext: "two",
    requireHandlerSample: true,
    now: () => t,
    wheel: () => {
      const before = t;
      const after = before + dispatch;
      const handler = overrideSample
        ? overrideSample(n, before, after)
        : before + offset;
      n++;
      first ??= handler;
      if (handler - first >= 100 && n >= 4) {
        pending = "two";
        pulling = false;
      }
      t = after;
      return { before, after, handler };
    },
    yieldPacket: () => undefined,
    settle: async () => {
      current = pending;
    },
    hasCue: () => false,
    isPulling: () => pulling,
  });
}

test("actual samples prove 31ms intervals even when total dispatch brackets span 62ms", async () => {
  const r = await sampledFixture();
  assert.equal(r.error, undefined);
  assert.equal(r.duration, 124);
  assert.equal(r.events, 5);
  assert.equal(r.maxGap, 31);
  assert.equal(r.timing.clock, "actual-handler");
  assert.equal(r.timing.maxDispatchMs, 31);
  assert.equal(r.timing.maxBracketGap, 62);
  assert.equal(r.timing.maxBeforeClockMs, 2);
  assert.equal(r.timing.maxAfterClockMs, 29);
  assert.equal(r.after, "two");
});

test("missing, outside-bracket, or nonfinite actual handler sample fails closed", async () => {
  for (const handler of [
    () => null,
    () => undefined,
    () => NaN,
    (_n, before) => before - 1,
    (_n, _before, after) => after + 1,
  ]) {
    await assert.rejects(
      sampledFixture({ overrideSample: handler }),
      /actual wheel handler clock/,
    );
  }
});

test("actual handler gap of 40ms is rejected despite shorter capture and dispatch intervals", async () => {
  const r = await sampledFixture({
    dispatch: 31,
    overrideSample: (n, before) => before + (n === 0 ? 0 : 9),
  });
  assert.equal(r.invalidHostStream, true);
  assert.equal(r.timing.invalidGapKind, "handler-clock-gap");
  assert.equal(r.timing.lastPacket.captureGap, 31);
  assert.equal(r.timing.lastPacket.handlerGap, 40);
});

test("a synchronous 40ms dispatch is a performance failure even on the first packet", async () => {
  for (const dispatch of [40, 43.3]) {
    const r = await sampledFixture({ dispatch });
    assert.equal(r.invalidHostStream, undefined);
    assert.equal(r.performanceFailure, true);
    assert.equal(r.timing.invalidGapKind, "dispatch-window");
    assert.equal(r.timing.maxDispatchMs, dispatch);
    assert.equal(r.error, "Actual synchronous wheel dispatch reached 40ms");
    assert.equal(r.after, "one");
  }
});

test("actual capture gap of 40ms still rejects a late task even if handler offsets could differ", async () => {
  let t = 0;
  const r = await qualifiedWheelGesture({
    current: () => "one",
    expectedNext: "two",
    requireHandlerSample: true,
    now: () => t,
    wheel: () => {
      const before = t;
      t += 1;
      return { before, after: t, handler: t };
    },
    yieldPacket: () => {
      t += 39;
      return Promise.resolve();
    },
    hasCue: () => false,
    isPulling: () => true,
  });
  assert.equal(r.invalidHostStream, true);
  assert.equal(r.maxGap, 40);
  assert.equal(r.timing.invalidGapKind, "before-dispatch");
});
