/** Shared application preference for paged file navigation. Values are pixels
 * and milliseconds in wheel-event coordinates, not physical finger distance. */
export type DiffNavigationPreset =
  | "sensitive"
  | "balanced"
  | "steady"
  | "custom";
export type DiffNavigationSettings = {
  preset: DiffNavigationPreset;
  distance: number;
  release: number;
  fresh: boolean;
  cancelReverse: boolean;
  commitRelease: boolean;
  minMs: number;
  ticks: number;
  noise: number;
  linePx: number;
  decelerate: boolean;
  legacyNotch: boolean;
  shortFill: number;
  shortGuard: boolean;
  shortRest: number;
  showCue: boolean;
  slide: boolean;
  slideMs: number;
};

type BuiltIn = Exclude<DiffNavigationPreset, "custom">;
export const DEFAULT_DIFF_NAVIGATION: Readonly<DiffNavigationSettings> =
  Object.freeze({
    preset: "balanced",
    distance: 200,
    release: 40,
    fresh: true,
    cancelReverse: true,
    commitRelease: false,
    minMs: 100,
    ticks: 0,
    noise: 1,
    linePx: 24,
    decelerate: false,
    legacyNotch: false,
    shortFill: 150,
    shortGuard: true,
    shortRest: 200,
    showCue: false,
    slide: true,
    slideMs: 360,
  });

export const DIFF_NAVIGATION_PRESETS = [
  "sensitive",
  "balanced",
  "steady",
] as const;

export function diffNavigationPreset(preset: BuiltIn): DiffNavigationSettings {
  const base = { ...DEFAULT_DIFF_NAVIGATION, preset };
  if (preset === "sensitive")
    return { ...base, distance: 140, minMs: 60, shortRest: 160, slideMs: 280 };
  if (preset === "steady")
    return {
      ...base,
      distance: 260,
      release: 80,
      minMs: 150,
      shortRest: 260,
      slideMs: 400,
    };
  return base;
}

type NumericKey = Exclude<
  {
    [K in keyof DiffNavigationSettings]: DiffNavigationSettings[K] extends number
      ? K
      : never;
  }[keyof DiffNavigationSettings],
  undefined
>;
/** Bounds are shared by the options UI and the store healer. */
export const DIFF_NAVIGATION_RANGES: Record<
  NumericKey,
  readonly [number, number, number]
> = {
  distance: [30, 300, 5],
  release: [40, 350, 10],
  minMs: [0, 400, 10],
  ticks: [0, 10, 1],
  noise: [0, 12, 1],
  linePx: [10, 80, 2],
  shortFill: [100, 200, 5],
  shortRest: [40, 400, 10],
  slideMs: [100, 900, 10],
};

const booleans = [
  "fresh",
  "cancelReverse",
  "commitRelease",
  "decelerate",
  "legacyNotch",
  "shortGuard",
  "showCue",
  "slide",
] as const;

/** Heal incomplete/hand-edited settings without ever sharing mutable defaults.
 * A nonmatching named preset is correctly marked custom, not silently reset. */
export function healDiffNavigation(value: unknown): DiffNavigationSettings {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return { ...DEFAULT_DIFF_NAVIGATION };
  const raw = value as Record<string, unknown>;
  const named = DIFF_NAVIGATION_PRESETS.find((preset) => preset === raw.preset);
  const base = named
    ? diffNavigationPreset(named)
    : { ...DEFAULT_DIFF_NAVIGATION };
  const out = { ...base };
  for (const key of Object.keys(DIFF_NAVIGATION_RANGES) as NumericKey[]) {
    const [min, max] = DIFF_NAVIGATION_RANGES[key];
    const v = raw[key];
    if (typeof v === "number" && Number.isFinite(v))
      out[key] = Math.min(max, Math.max(min, Math.round(v)));
  }
  for (const key of booleans) {
    const v = raw[key];
    if (typeof v === "boolean") out[key] = v;
  }
  if (
    raw.preset === "custom" ||
    Object.keys(DIFF_NAVIGATION_RANGES).some(
      (k) => out[k as NumericKey] !== base[k as NumericKey],
    ) ||
    booleans.some((k) => out[k] !== base[k])
  )
    out.preset = "custom";
  return out;
}

/** Applying a named preset is atomic. Editing a field preserves all other
 * persisted fields even if another review window wrote them first. */
export type DiffNavigationChange =
  | { preset: BuiltIn }
  | { patch: Partial<Omit<DiffNavigationSettings, "preset">> };

export function applyDiffNavigationChange(
  current: unknown,
  change: DiffNavigationChange,
): DiffNavigationSettings {
  if ("preset" in change) return diffNavigationPreset(change.preset);
  return healDiffNavigation({
    ...healDiffNavigation(current),
    ...change.patch,
    preset: "custom",
  });
}
