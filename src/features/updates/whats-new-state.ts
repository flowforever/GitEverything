import type { ReleaseNote } from "./release-history";
import { hasReleaseHistoryRange } from "./release-history";

export type VersionRange = { from: string; to: string };
export type CompleteHistory = VersionRange & { notes: ReleaseNote[] };
export type WhatsNewState = {
  lastRunVersion: string;
  acknowledgedVersion: string | null;
  pending: VersionRange | null;
  lastAcknowledgedRange: VersionRange | null;
  cached: CompleteHistory | null;
};

export function validStableVersion(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value) &&
    value.split(".").every((part) => Number.isSafeInteger(Number(part)))
  );
}

export function sameRange(a: VersionRange | null, b: VersionRange) {
  return a?.from === b.from && a.to === b.to;
}

function range(value: unknown): value is VersionRange {
  if (!value || typeof value !== "object") return false;
  const { from, to } = value as VersionRange;
  return (
    typeof from === "string" &&
    typeof to === "string" &&
    hasReleaseHistoryRange(from, to)
  );
}

/** API exhaustion, exact target, note bodies and unique in-range versions
 * prove a complete history. Atom recent-only and empty bodies never qualify. */
export function completeHistory(
  requested: VersionRange,
  result: { notes: ReleaseNote[]; recentOnly: boolean },
): CompleteHistory | null {
  if (result.recentOnly || !result.notes.length) return null;
  const seen = new Set<string>();
  for (const note of result.notes) {
    if (
      seen.has(note.version) ||
      !validStableVersion(note.version) ||
      !hasReleaseHistoryRange(requested.from, note.version) ||
      hasReleaseHistoryRange(requested.to, note.version) ||
      !note.body.trim() ||
      note.body.length > 32_000
    )
      return null;
    seen.add(note.version);
  }
  if (
    !seen.has(requested.to) ||
    result.notes.length > 600 ||
    result.notes.reduce((sum, note) => sum + note.body.length, 0) > 1_000_000
  )
    return null;
  return { ...requested, notes: result.notes };
}

/** Malformed durable state fails closed, rather than inventing prior installs. */
export function readWhatsNewState(value: unknown): WhatsNewState | null {
  if (value === undefined || value === null) return null;
  if (!value || typeof value !== "object")
    throw new Error("Invalid update state");
  const state = value as WhatsNewState;
  if (
    !validStableVersion(state.lastRunVersion) ||
    !(
      state.acknowledgedVersion === null ||
      validStableVersion(state.acknowledgedVersion)
    ) ||
    !(state.pending === null || range(state.pending)) ||
    !(
      state.lastAcknowledgedRange === null || range(state.lastAcknowledgedRange)
    ) ||
    !(
      state.cached === null ||
      (range(state.cached) &&
        Array.isArray(state.cached.notes) &&
        state.cached.notes.every(
          (note) => note && typeof note.body === "string",
        ) &&
        completeHistory(state.cached, {
          notes: state.cached.notes,
          recentOnly: false,
        }))
    )
  ) {
    throw new Error("Invalid update state");
  }
  return state;
}

export function observeLaunch(
  current: string,
  previous: WhatsNewState | null,
  legacy: string,
): WhatsNewState {
  if (!validStableVersion(current))
    throw new Error("Invalid running stable version");
  // The pre-existing lastSeenVersion was assigned directly from getVersion on
  // every successful app run (even without notes). It is a known run, not an
  // acknowledgement. An empty/invalid legacy value supplies no invented prior.
  const prior =
    previous?.lastRunVersion ?? (validStableVersion(legacy) ? legacy : current);
  const acknowledgedVersion = previous?.acknowledgedVersion ?? null;
  let pending = previous?.pending ?? null;
  if (
    hasReleaseHistoryRange(prior, current) &&
    (!acknowledgedVersion ||
      hasReleaseHistoryRange(acknowledgedVersion, current))
  ) {
    const from =
      pending &&
      !hasReleaseHistoryRange(pending.to, prior) &&
      hasReleaseHistoryRange(pending.from, prior)
        ? pending.from
        : prior;
    pending = { from, to: current };
  }
  return {
    lastRunVersion: current,
    acknowledgedVersion,
    pending,
    lastAcknowledgedRange: previous?.lastAcknowledgedRange ?? null,
    cached: previous?.cached ?? null,
  };
}

export function pendingForRun(state: WhatsNewState): VersionRange | null {
  return state.pending?.to === state.lastRunVersion ? state.pending : null;
}

export function cacheHistory(
  state: WhatsNewState,
  history: CompleteHistory,
): WhatsNewState {
  // A stale view may not overwrite the cache for a subsequent installed version.
  if (
    !sameRange(state.pending, history) &&
    !sameRange(state.lastAcknowledgedRange, history)
  )
    return state;
  const complete = completeHistory(history, {
    notes: history.notes,
    recentOnly: false,
  });
  return complete ? { ...state, cached: complete } : state;
}

export function acknowledgeHistory(
  state: WhatsNewState,
  requested: VersionRange,
): WhatsNewState {
  if (
    !sameRange(pendingForRun(state), requested) ||
    !state.cached ||
    !sameRange(state.cached, requested)
  )
    return state;
  return {
    ...state,
    acknowledgedVersion: requested.to,
    pending: null,
    lastAcknowledgedRange: requested,
  };
}
