// Independent test-only packet cadence. The Worker schedules actual tasks;
// it supplies no timestamps to the application's gesture clock. A handshake
// permits at most one outstanding tick, even when the renderer is stalled.
export function createWheelPacketCadence({
  createWorker,
  now = () => performance.now(),
  timeoutMs = 3000,
} = {}) {
  const source = `
    let sequence = 0, outstanding = false;
    function tick() {
      if (outstanding) return;
      outstanding = true;
      postMessage(++sequence);
    }
    globalThis.onmessage = event => {
      if (event.data === "ack") outstanding = false;
    };
    setInterval(tick, 8);
    tick();
  `;
  let worker;
  let url;
  try {
    if (createWorker) worker = createWorker(source);
    else {
      url = URL.createObjectURL(
        new Blob([source], { type: "text/javascript" }),
      );
      worker = new Worker(url);
    }
  } catch (error) {
    if (url) URL.revokeObjectURL(url);
    throw error;
  }
  let nextSequence = 1;
  let pending = null;
  let failed = null;
  let closed = false;
  const fail = (error) => {
    failed = error;
    if (pending) {
      clearTimeout(pending.timer);
      pending.reject(error);
      pending = null;
    }
  };
  worker.onmessage = (event) => {
    if (closed || failed) return;
    if (event.data !== nextSequence++) {
      fail(new Error("Unexpected independent wheel cadence sequence"));
      return;
    }
    worker.postMessage("ack");
    if (pending && now() >= pending.notBefore) {
      clearTimeout(pending.timer);
      const resolve = pending.resolve;
      pending = null;
      resolve();
    }
  };
  worker.onerror = () =>
    fail(new Error("Independent wheel cadence worker failed"));
  const wait = (notBefore) =>
    new Promise((resolve, reject) => {
      if (failed || closed || pending) {
        reject(failed ?? new Error("Independent wheel cadence unavailable"));
        return;
      }
      pending = {
        notBefore,
        resolve,
        reject,
        timer: setTimeout(() => {
          fail(new Error("Independent wheel cadence timed out"));
        }, timeoutMs),
      };
    });
  return {
    // Warm up the independent producer before measuring the first packet.
    start: () => wait(-Infinity),
    waitAfter: (delivered) => {
      // Expensive dispatch already supplied the desired minimum cadence.
      // Otherwise wait for a real independent message task; no nested timer
      // in the renderer and no synchronous busy wait.
      if (now() - delivered >= 4) return undefined;
      return wait(delivered + 4);
    },
    close: () => {
      if (closed) return;
      closed = true;
      fail(new Error("Independent wheel cadence closed"));
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
      if (url) URL.revokeObjectURL(url);
    },
  };
}

// Test-only: qualify actual delivery timestamps against the strict 40ms
// release boundary. The function is serialized into the real renderer;
// never replace the product's event handler, clock or thresholds.
export async function qualifiedWheelGesture({
  current,
  wheel,
  expectedNext,
  tail = false,
  now = () => performance.now(),
  yieldPacket,
  createCadence = createWheelPacketCadence,
  settle = async () => {
    await new Promise((resolve) => setTimeout(resolve, 120));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => requestAnimationFrame(resolve));
  },
  hasCue,
  isPulling,
}) {
  const cadence = yieldPacket ? null : createCadence();
  const pause = yieldPacket ?? cadence.waitAfter;
  let cadenceClosed = false;
  const stopCadence = () => {
    if (!cadenceClosed) {
      cadenceClosed = true;
      cadence?.close();
    }
  };
  try {
    if (cadence) await cadence.start();
    return await run();
  } finally {
    stopCadence();
  }

  async function run() {
    const before = current();
    if (!before || !expectedNext || before === expectedNext)
      throw new Error("Missing exact neighboring fixture file");
    let start = null;
    let previous = null;
    let maxGap = 0;
    let duration = 0;
    let durationUpper = 0;
    let events = 0;
    let tailPackets = 0;
    let maxDispatchMs = 0;
    let maxTaskDelayMs = 0;
    let maxCaptureDelayMs = 0;
    let invalidGapKind;
    let lastPacket = null;
    const packet = () => {
      const scheduled = now();
      const gap = previous === null ? 0 : scheduled - previous.before;
      const taskDelay = previous === null ? 0 : scheduled - previous.after;
      maxTaskDelayMs = Math.max(maxTaskDelayMs, taskDelay);
      maxGap = Math.max(maxGap, gap);
      lastPacket = { scheduledGap: gap, taskDelay };
      if (gap >= 40) {
        invalidGapKind = "before-dispatch";
        return false;
      }
      // Delivery is observed in the actual pane's capture listener, not an
      // invented WheelEvent timestamp. Preemption between schedule and delivery
      // invalidates a packet stream just as a delayed browser task does.
      const observed = wheel(50);
      // The production clock read is *inside* the native wheel handler, after
      // geometry inspection. Bracket that read without modifying the app.
      const delivered =
        typeof observed === "number"
          ? { before: observed, after: observed }
          : observed;
      if (
        !Number.isFinite(delivered?.before) ||
        !Number.isFinite(delivered?.after) ||
        delivered.before < scheduled ||
        delivered.after < delivered.before
      )
        throw new Error("Wheel packet delivery was not observed");
      // Upper bound for two consecutive handler clock samples. A packet
      // sequence that cannot prove a strict <40ms gap cannot be admitted.
      const observedGap =
        previous === null ? 0 : delivered.after - previous.before;
      const dispatchMs = delivered.after - delivered.before;
      const captureDelay = delivered.before - scheduled;
      const captureGap =
        previous === null ? 0 : delivered.before - previous.before;
      maxDispatchMs = Math.max(maxDispatchMs, dispatchMs);
      maxCaptureDelayMs = Math.max(maxCaptureDelayMs, captureDelay);
      lastPacket = {
        ...lastPacket,
        dispatchMs,
        captureDelay,
        captureGap,
        upperGap: observedGap,
      };
      maxGap = Math.max(maxGap, observedGap);
      if (observedGap >= 40) {
        invalidGapKind = "handler-bracket";
        return false;
      }
      start ??= delivered;
      previous = delivered;
      return true;
    };
    const snapshot = () => ({
      before,
      after: current(),
      duration,
      durationUpper,
      events,
      tailPackets,
      maxGap,
      timing: {
        maxDispatchMs,
        maxTaskDelayMs,
        maxCaptureDelayMs,
        invalidGapKind,
        lastPacket,
      },
    });
    const invalid = (phase) => ({
      ...snapshot(),
      invalidHostStream: true,
      phase,
      error: "Host did not deliver a continuous <40ms packet stream",
    });
    const failure = (error) => ({ ...snapshot(), error });
    const observedFailure = (qualified) => {
      const path = current();
      if (!path) return "Current file disappeared during gesture";
      if (path !== before && !qualified) return "Switched before approved push";
      if (path !== before && path !== expectedNext)
        return "Momentum skipped another file";
      return undefined;
    };
    for (let i = 0; i < 64; i++) {
      if (!packet()) return invalid("push");
      events++;
      duration = Math.max(0, previous.before - start.after);
      durationUpper = previous.after - start.before;
      const qualified = duration >= 100 && events >= 4; // ≥200px at 50px/packet.
      const possible = durationUpper >= 100 && events >= 4;
      const error = observedFailure(possible);
      if (error) return failure(error);
      // Only claim a duration threshold crossing if the entire handler clock
      // interval proves it. At an ambiguous boundary, a still-active pull may
      // legitimately need one more packet; an ended pull gives inconclusive
      // timing, never a pass. Genuine early/late behavior remains fatal.
      if (isPulling() && qualified)
        return failure("Qualified packet did not end the pull");
      if (!isPulling() && !possible)
        return failure("Pull ended before approved threshold");
      if (!isPulling() && !qualified)
        return {
          ...snapshot(),
          invalidHostStream: true,
          phase: "threshold-clock",
          error: "Switch crossed an unprovable handler-clock interval",
        };
      if (qualified) {
        // The first fresh scene (tail=false) proves the threshold packet itself
        // switches exactly one file without any extra input. The separate tail
        // scene repeats the qualified push and delivers all five tail packets
        // within this same actual task, before yielding to the expensive next
        // file render. Every packet is still timed; no invalid tail can pass.
        // Waiting for the new file DOM before sending momentum would serialize
        // input behind React's render/layout work and change the gesture.
        if (tail) {
          for (let index = 0; index < 5; index++) {
            const beforePacketError = observedFailure(true);
            if (beforePacketError) return failure(beforePacketError);
            if (!packet()) return invalid("tail");
            tailPackets++;
            if (isPulling()) return failure("Momentum started another pull");
          }
          const lastPacketError = observedFailure(true);
          if (lastPacketError) return failure(lastPacketError);
        }
        // Input is finished. Stop independent ticks before the next file's
        // deferred render/transition, so the test does not add paint work.
        stopCadence();
        await settle();
        const after = current();
        if (after !== expectedNext)
          return failure(
            after === before
              ? "Valid continuous push did not switch"
              : "Momentum skipped another file",
          );
        return { ...snapshot(), next: after, hidden: !hasCue() };
      }
      const scheduledYield = pause(previous.before);
      if (scheduledYield) await scheduledYield;
      // Check the application before measuring/retrying the next input. A
      // premature switch followed by a scheduling stall is still a failure.
      const early = observedFailure(possible);
      if (early) return failure(early);
      if (!isPulling()) return failure("Pull ended before approved threshold");
    }
    return failure("Valid continuous push did not reach approved threshold");
  }
}
