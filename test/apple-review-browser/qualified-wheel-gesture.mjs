// Test-only: qualify the delivered packet stream against the exact application's
// 40ms boundary. All packets, including the post-switch momentum, are measured.
// This function is serialized into the actual renderer by check.mjs; do not
// capture Node-only globals or replace the production wheel handler/clock.
export async function qualifiedWheelGesture({
  current,
  wheel,
  now = () => performance.now(),
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  hasCue,
}) {
  const before = current();
  let start = null;
  let previous = null;
  let maxGap = 0;
  let duration = 0;
  let events = 0;
  const packet = () => {
    const scheduled = now();
    const gap = previous === null ? 0 : scheduled - previous;
    maxGap = Math.max(maxGap, gap);
    if (gap >= 40) return false; // Never deliver a known-invalid packet.
    // Wheel adapter records delivery in a capture listener on the actual
    // pane, immediately before the product's bubble listener. Detect even a
    // preemption between the scheduled timestamp and actual event arrival.
    const delivered = wheel(50);
    if (!Number.isFinite(delivered) || delivered < scheduled)
      throw new Error("Wheel packet delivery was not observed");
    const observedGap = previous === null ? 0 : delivered - previous;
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
    events,
    maxGap,
  });
  const invalid = (phase) => ({
    ...snapshot(),
    invalidHostStream: true,
    phase,
    error: "Host did not deliver a continuous <40ms packet stream",
  });
  // 64 × 4ms leaves enough real elapsed time for the approved 100ms minimum
  // without relying on timer delays large enough to cross the release gap.
  for (let i = 0; i < 64; i++) {
    if (!packet()) return invalid("push");
    events++;
    duration = previous - start;
    await wait(4);
    const next = current();
    if (!next || next === before) continue;
    // A switch observed before the minimum time/ticks is an app failure,
    // never masked by a later scheduling stall in the momentum tail.
    if (duration < 100 || events < 4)
      return { ...snapshot(), next, error: "Switched before approved push" };
    for (let tail = 0; tail < 5; tail++) {
      if (current() !== next)
        return { ...snapshot(), next, error: "Momentum skipped another file" };
      if (!packet()) return { ...invalid("tail"), next };
      await wait(4);
    }
    return { ...snapshot(), next, hidden: !hasCue() };
  }
  return { ...snapshot(), error: "Valid continuous push did not switch" };
}
