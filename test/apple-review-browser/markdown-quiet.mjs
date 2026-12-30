// Pure policy for an observed existing README toolbar. No UI, clock,
// event dispatch, retries of pointer input, or product state mutation here.
const GEOMETRY_SIZE = 19;
const MIN_QUIET_MS = 850; // existing continuous header lock settles at 650ms
const MIN_FRAMES = 8;
const EPSILON = 0.25; // CSS pixels, compared with one baseline, not adjacent drift
const finiteGeometry = (sample) =>
  Array.isArray(sample?.geometry) &&
  sample.geometry.length === GEOMETRY_SIZE &&
  sample.geometry.every(Number.isFinite) &&
  Number.isSafeInteger(sample.quietGeneration) &&
  sample.quietGeneration >= 0 &&
  sample.loading === 0;
export function exactQuietGeometry(ground, next) {
  return (
    finiteGeometry(ground) &&
    finiteGeometry(next) &&
    ground.quietGeneration === next.quietGeneration &&
    ground.geometry.every(
      (v, index) => Math.abs(v - next.geometry[index]) < EPSILON,
    )
  );
}
const ready = (s) =>
  finiteGeometry(s) &&
  Number.isFinite(s.frameTime) &&
  Array.isArray(s.current) &&
  s.current.length === 1 &&
  s.current[0] === "README.md" &&
  s.candidateCount === 1 &&
  s.visible === true &&
  s.enabled === true &&
  s.hit === true &&
  Array.isArray(s.pointerEvents) &&
  s.pointerEvents.length === 0 &&
  Array.isArray(s.events) &&
  s.events.length === 0;
export function createMarkdownQuietWindow() {
  let ground = null,
    frames = 0,
    lastFrame = -Infinity,
    samples = 0,
    resets = 0,
    longestQuietMs = 0;
  return {
    observe(sample) {
      samples++;
      if (!ready(sample)) {
        resets++;
        ground = null;
        frames = 0;
        lastFrame = -Infinity;
        return null;
      }
      if (
        !ground ||
        !exactQuietGeometry(ground, sample) ||
        sample.frameTime <= lastFrame
      ) {
        if (ground) resets++;
        ground = { ...sample, geometry: [...sample.geometry] };
        frames = 1;
        lastFrame = sample.frameTime;
        return null;
      }
      lastFrame = sample.frameTime;
      frames++;
      const quietMs = sample.frameTime - ground.frameTime;
      longestQuietMs = Math.max(longestQuietMs, quietMs);
      return frames >= MIN_FRAMES && quietMs >= MIN_QUIET_MS
        ? { ground, frames }
        : null;
    },
    summary() {
      return {
        samples,
        resets,
        frames,
        longestQuietMs,
        quietBaselinePresent: ground !== null,
      };
    },
  };
}
