// WheelEvent does not expose hardware gesture phase or reliably identify
// pixel-mode wheels. Treat line/page mode as discrete, pixel mode as a
// continuous push. A sequence that moved within a file stays latched there
// until silence, even when its momentum accelerates or fluctuates.
export const FILE_EDGE_IDLE_MS = 160;
const MIN_PUSH_MS = 180;
const SWITCH_DISTANCE = 120;
const MAX_PULL = 36;
const MIN_TICKS = 3;
export const FILE_EDGE_MIN_PIXEL_STEP = 2;
export type FileScrollDirection = -1 | 1;

export type FileEdgeGesture = {
  direction?: FileScrollDirection;
  at: number;
  startedAt?: number;
  cueSince?: number;
  distance: number;
  ticks: number;
  lastStep: number;
  decliningTicks: number;
  blocked: boolean;
  discrete?: boolean;
  armed: boolean;
  switched: boolean;
};

export const emptyFileEdgeGesture: FileEdgeGesture = {
  at: -Infinity,
  distance: 0,
  ticks: 0,
  lastStep: 0,
  decliningTicks: 0,
  blocked: false,
  armed: false,
  switched: false,
};

export function fileEdgePullOffset(
  direction: FileScrollDirection,
  distance: number,
) {
  const progress = Math.max(0, Math.min(1, distance / SWITCH_DISTANCE));
  return -direction * MAX_PULL * (1 - (1 - progress) ** 1.45);
}

export function animateFileEdgeArrival(
  viewer: HTMLElement | null,
  direction: FileScrollDirection,
): (() => void) | undefined {
  if (
    !viewer?.animate ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return;
  viewer.setAttribute("data-edge-entering", "");
  const arrival = viewer.animate(
    [{ translate: `0 ${direction * MAX_PULL}px` }, { translate: "none" }],
    { duration: 200, easing: "cubic-bezier(0.22, 0.7, 0.25, 1)" },
  );
  const clear = () => viewer.removeAttribute("data-edge-entering");
  arrival.onfinish = clear;
  return () => {
    arrival.onfinish = null;
    arrival.cancel();
    clear();
  };
}

/** Pixel-mode gestures commit only after an uninterrupted outward push has
 * armed and then gone quiet. Reversing, leaving the boundary, or a new file
 * selection clears the arm. Line/page-mode wheels commit on a sustained third
 * (or subsequent) notch; the switched latch absorbs the rest of that sequence.
 */
export function releaseFileEdgeGesture(state: FileEdgeGesture, now: number) {
  return (
    state.armed &&
    !state.discrete &&
    !state.blocked &&
    !state.switched &&
    now - state.at >= FILE_EDGE_IDLE_MS
  );
}

export function advanceFileEdgeGesture(
  previous: FileEdgeGesture,
  {
    now,
    delta,
    atEdge,
    discrete,
  }: { now: number; delta: number; atEdge: boolean; discrete: boolean },
): { next: FileEdgeGesture; cue: boolean; switchFile: boolean } {
  const direction: FileScrollDirection = delta > 0 ? 1 : -1;
  const step = Math.abs(delta);
  const idle = now - previous.at >= FILE_EDGE_IDLE_MS;
  const prior = idle ? emptyFileEdgeGesture : previous;
  // Horizontal packets and subpixel sign noise should neither arm nor revoke
  // an existing push. The caller also ignores them before normalization.
  if (step < (discrete ? 1 : FILE_EDGE_MIN_PIXEL_STEP))
    return {
      next: prior,
      cue: prior.cueSince !== undefined,
      switchFile: false,
    };

  const reset: FileEdgeGesture = {
    ...emptyFileEdgeGesture,
    direction,
    at: now,
    discrete,
    lastStep: step,
    switched: prior.switched,
  };
  // Once a sequence has reached the edge from inside a file, it must stop
  // there. Never interpret a rise in its tail as a new gesture. The same latch
  // prevents a reversed push or a discrete mouse burst from skipping a file.
  if (
    prior.switched ||
    prior.blocked ||
    !atEdge ||
    (prior.direction !== undefined &&
      (prior.direction !== direction || prior.discrete !== discrete))
  )
    return { next: { ...reset, blocked: true }, cue: false, switchFile: false };

  // Before arming, a clear run of deceleration is a fling from the boundary.
  // Freeze the pull until quiet; an already armed deliberate push stays armed
  // during its release tail but still cancels immediately on reversal.
  const decliningTicks =
    !discrete && prior.direction === direction && step < prior.lastStep - 0.5
      ? prior.decliningTicks + 1
      : 0;
  if (!prior.armed && decliningTicks >= 3)
    return {
      next: { ...reset, blocked: true },
      cue: false,
      switchFile: false,
    };

  const startedAt = prior.startedAt ?? now;
  const ticks = prior.ticks + 1;
  const distance = Math.min(
    SWITCH_DISTANCE,
    discrete ? (ticks * SWITCH_DISTANCE) / MIN_TICKS : prior.distance + step,
  );
  const armed =
    prior.armed ||
    (ticks >= MIN_TICKS &&
      now - startedAt >= MIN_PUSH_MS &&
      distance >= SWITCH_DISTANCE);
  const switchFile = discrete && armed;
  const cueSince =
    ticks >= 2 && !switchFile ? (prior.cueSince ?? now) : undefined;
  const next = {
    ...reset,
    startedAt,
    ticks,
    distance,
    decliningTicks,
    cueSince,
    armed,
    switched: switchFile,
  };
  return { next, cue: cueSince !== undefined, switchFile };
}
