// Test-only: qualify actual delivery timestamps against the strict 40ms
// release boundary. The function is serialized into the real renderer;
// never replace the product's event handler, clock or thresholds.
export async function qualifiedWheelGesture({
  current,
  wheel,
  expectedNext,
  tail = false,
  now = () => performance.now(),
  yieldPacket = (delivered) => {
    // Dispatch itself often consumes the 4ms cadence. A second browser task
    // would add unrelated scheduling/render work before the next packet.
    // If real elapsed dispatch time is shorter, use a real timer.
    const left = 4 - (performance.now() - delivered);
    return left > 0
      ? new Promise((resolve) => setTimeout(resolve, left))
      : undefined;
  },
  settle = async () => {
    await new Promise((resolve) => setTimeout(resolve, 120));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => requestAnimationFrame(resolve));
  },
  hasCue,
  isPulling,
}) {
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
  const packet = () => {
    const scheduled = now();
    const gap = previous === null ? 0 : scheduled - previous.before;
    maxGap = Math.max(maxGap, gap);
    if (gap >= 40) return false;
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
    maxGap = Math.max(maxGap, observedGap);
    if (observedGap >= 40) return false;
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
    duration = previous.before - start.after;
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
    const scheduledYield = yieldPacket(previous.before);
    if (scheduledYield) await scheduledYield;
    // Check the application before measuring/retrying the next input. A
    // premature switch followed by a scheduling stall is still a failure.
    const early = observedFailure(possible);
    if (early) return failure(early);
    if (!isPulling()) return failure("Pull ended before approved threshold");
  }
  return failure("Valid continuous push did not reach approved threshold");
}
