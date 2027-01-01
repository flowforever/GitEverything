// State-specific event channel. The native cache is not account data and never
// stores note bodies. Do not paint receipt-derived metadata unless a live
// subscription has established the current generation and cache revision.
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useSyncExternalStore } from "react";
import { invoke } from "@/lib/tauri/invoke";

export type BitbucketDiscussionState = {
  generation: string;
  revision: string;
  busy: boolean;
};
const unsigned = /^(0|[1-9][0-9]{0,19})$/;
function valid(value: unknown): value is BitbucketDiscussionState {
  if (!value || typeof value !== "object") return false;
  const state = value as Partial<BitbucketDiscussionState>;
  return (
    typeof state.generation === "string" &&
    unsigned.test(state.generation) &&
    typeof state.revision === "string" &&
    unsigned.test(state.revision) &&
    typeof state.busy === "boolean"
  );
}

let latest: BitbucketDiscussionState | null = null;
let ready = false;
let started = false;
let refreshing = false;
let localMutations = 0;
let refreshId = 0;
const subscribers = new Set<() => void>();
function notify() {
  for (const fn of subscribers) fn();
}
function subscribe(fn: () => void) {
  subscribers.add(fn);
  return () => {
    subscribers.delete(fn);
  };
}
function snapshot() {
  return ready && !refreshing && localMutations === 0 ? latest : null;
}
function accept(value: unknown) {
  if (!valid(value)) {
    latest = null;
    notify();
    return;
  }
  if (
    latest &&
    (BigInt(value.revision) < BigInt(latest.revision) ||
      BigInt(value.generation) < BigInt(latest.generation))
  )
    return;
  if (
    latest?.revision === value.revision &&
    latest.generation === value.generation &&
    latest.busy === value.busy
  )
    return;
  latest = value;
  notify();
}
async function refresh() {
  if (!ready) return;
  const id = ++refreshId;
  refreshing = true;
  notify();
  try {
    const state = await invoke<BitbucketDiscussionState | null>(
      "forge_bb_discussion_count_state",
    );
    if (id === refreshId) accept(state);
  } catch {
    if (id === refreshId) latest = null;
  } finally {
    if (id === refreshId) {
      refreshing = false;
      notify();
    }
  }
}
function start() {
  if (!isTauri() || started) return;
  started = true;
  // Subscribe BEFORE read so changes racing the first snapshot are observed.
  void listen<BitbucketDiscussionState>(
    "bb-discussion-count-state",
    ({ payload }) => accept(payload),
  )
    .then(() => {
      ready = true;
      void refresh();
      window.addEventListener("focus", () => void refresh());
      document.addEventListener("visibilitychange", () => {
        if (!document.hidden) void refresh();
      });
    })
    .catch(() => {
      // No live invalidation channel = no receipt badges.
      ready = false;
      latest = null;
      notify();
    });
}

export function useBitbucketDiscussionState(enabled: boolean) {
  useEffect(() => {
    if (enabled) start();
  }, [enabled]);
  const state = useSyncExternalStore(subscribe, snapshot, () => null);
  return enabled && state && !state.busy ? state : null;
}

/** Same-window invalidation starts synchronously before the native account
 * write. The native busy generation events cover detached/other windows. */
export function beginBitbucketDiscussionAccountChange() {
  localMutations++;
  notify();
  let done = false;
  return () => {
    if (done) return;
    done = true;
    localMutations = Math.max(0, localMutations - 1);
    if (ready) void refresh();
    else notify();
  };
}
