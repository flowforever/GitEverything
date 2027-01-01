import {
  DEFAULT_DIFF_NAVIGATION,
  type DiffNavigationSettings,
} from "@/lib/settings/diff-navigation-profile";

// WheelEvent does not expose the hardware gesture phase. The adjustable gap
// estimates release. Short files use an independent, longer gap to avoid
// classifying the tail of one push as a new gesture.
export const FILE_EDGE_IDLE_MS = DEFAULT_DIFF_NAVIGATION.release;
export const FILE_EDGE_MIN_PIXEL_STEP = DEFAULT_DIFF_NAVIGATION.noise;
const MAX_PULL = 36;
const LEGACY_TICKS = 3;
export function fileEdgeIdleMs(
  settings: Readonly<DiffNavigationSettings>,
  short: boolean,
) {
  return short && settings.shortGuard
    ? Math.max(settings.release, settings.shortRest)
    : settings.release;
}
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
  threshold = DEFAULT_DIFF_NAVIGATION.distance,
) {
  const progress = Math.max(0, Math.min(1, distance / Math.max(1, threshold)));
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

/** Release-gated is an optional profile. Legacy line/page wheel mode keeps its
 * historical immediate notch behavior. The default commits at distance+time. */
export function releaseFileEdgeGesture(
  state: FileEdgeGesture,
  now: number,
  settings: Readonly<DiffNavigationSettings> = DEFAULT_DIFF_NAVIGATION,
  short = false,
) {
  return (
    settings.commitRelease &&
    !(state.discrete && settings.legacyNotch) &&
    state.armed &&
    !state.blocked &&
    !state.switched &&
    now - state.at >= fileEdgeIdleMs(settings, short)
  );
}

export function advanceFileEdgeGesture(
  previous: FileEdgeGesture,
  {
    now,
    delta,
    atEdge,
    discrete,
    short = false,
  }: {
    now: number;
    delta: number;
    atEdge: boolean;
    discrete: boolean;
    short?: boolean;
  },
  settings: Readonly<DiffNavigationSettings> = DEFAULT_DIFF_NAVIGATION,
): { next: FileEdgeGesture; cue: boolean; switchFile: boolean } {
  const direction: FileScrollDirection = delta > 0 ? 1 : -1;
  const step = Math.abs(delta);
  const idle = now - previous.at >= fileEdgeIdleMs(settings, short);
  let prior = idle ? emptyFileEdgeGesture : previous;
  if (!Number.isFinite(step) || step < Math.max(0.001, settings.noise)) {
    // A short-file release gap is the end of a continuous stream, including
    // harmless tail packets. Never use their sign to reverse an armed gesture.
    const next =
      short &&
      settings.shortGuard &&
      !idle &&
      (prior.blocked || prior.switched || prior.startedAt !== undefined)
        ? { ...prior, at: now }
        : prior;
    return { next, cue: next.cueSince !== undefined, switchFile: false };
  }
  const reset: FileEdgeGesture = {
    ...emptyFileEdgeGesture,
    direction,
    at: now,
    discrete,
    lastStep: step,
    switched: prior.switched,
  };
  const reversed =
    prior.direction !== undefined && prior.direction !== direction;
  const inputChanged =
    prior.discrete !== undefined && prior.discrete !== discrete;
  if (
    prior.switched ||
    prior.blocked ||
    inputChanged ||
    (reversed && settings.cancelReverse)
  )
    return { next: { ...reset, blocked: true }, cue: false, switchFile: false };
  if (!atEdge)
    return {
      next: {
        ...reset,
        blocked: settings.fresh || (short && settings.shortGuard),
      },
      cue: false,
      switchFile: false,
    };
  if (reversed) prior = emptyFileEdgeGesture;
  const decliningTicks =
    !discrete && prior.direction === direction && step < prior.lastStep - 0.5
      ? prior.decliningTicks + 1
      : 0;
  if (settings.decelerate && !prior.armed && decliningTicks >= 3)
    return { next: { ...reset, blocked: true }, cue: false, switchFile: false };

  const startedAt = prior.startedAt ?? now;
  const ticks = prior.ticks + 1;
  const legacy = discrete && settings.legacyNotch;
  const distance = Math.min(
    settings.distance,
    legacy ? (ticks * settings.distance) / LEGACY_TICKS : prior.distance + step,
  );
  const armed =
    prior.armed ||
    (ticks >= settings.ticks &&
      now - startedAt >= settings.minMs &&
      distance >= settings.distance);
  const switchFile = armed && (!settings.commitRelease || legacy);
  const cueSince = !switchFile ? (prior.cueSince ?? now) : undefined;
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
