import {
  memoizedStoreLoader,
  reloadToleratingEmptyStore,
} from "@/lib/plugin-store";
import { writeWithRollback } from "@/lib/plugin-store-rollback";
import { invoke } from "@/lib/tauri/invoke";
import { COLD_START } from "@/lib/test-mode";
import {
  acknowledgeHistory,
  type CompleteHistory,
  cacheHistory,
  observeLaunch,
  readWhatsNewState,
  type VersionRange,
  type WhatsNewState,
} from "./whats-new-state";

const FILE = "whats-new.json";
const KEY = "versionHistory";
const getStore = memoizedStoreLoader(FILE);
let chain: Promise<unknown> = Promise.resolve();

function change(
  fn: (state: WhatsNewState | null) => WhatsNewState,
): Promise<WhatsNewState> {
  const run = chain.then(async () => {
    const store = await getStore();
    const lock = COLD_START
      ? null
      : await invoke<string | null>("app_store_lock_acquire", { store: FILE });
    // Fail closed rather than letting a stale process acknowledge another run.
    if (!COLD_START && !lock) throw new Error("Update history store busy");
    try {
      await reloadToleratingEmptyStore(store);
      const old = readWhatsNewState(await store.get(KEY));
      const state = fn(old);
      if (state !== old)
        await writeWithRollback(store, async () => {
          await store.set(KEY, state);
          await store.save();
        });
      return state;
    } finally {
      if (lock)
        await invoke("app_store_lock_release", { id: lock }).catch(
          () => undefined,
        );
    }
  });
  chain = run.catch(() => undefined);
  return run;
}

export function recordWhatsNewLaunch(current: string, legacy: string) {
  return change((state) => observeLaunch(current, state, legacy));
}

export function saveCompleteWhatsNew(history: CompleteHistory) {
  return change((state) => {
    if (!state) throw new Error("Missing launch state");
    return cacheHistory(state, history);
  });
}

export function acknowledgeWhatsNew(range: VersionRange) {
  return change((state) => {
    if (!state) throw new Error("Missing launch state");
    return acknowledgeHistory(state, range);
  });
}
