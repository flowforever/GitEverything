import { withAppStoreLock } from "@/lib/app-store-lock";
import {
  memoizedStoreLoader,
  reloadToleratingEmptyStore,
} from "@/lib/plugin-store";
import { writeWithRollback } from "@/lib/plugin-store-rollback";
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
    // The shared lock must be held: an older instance may not acknowledge
    // another run or rewrite its newer history from a stale snapshot.
    return withAppStoreLock(
      FILE,
      async () => {
        await reloadToleratingEmptyStore(store);
        const old = readWhatsNewState(await store.get(KEY));
        const state = fn(old);
        if (state === old) return state;
        return writeWithRollback(store, async () => {
          await store.set(KEY, state);
          await store.save();
          return state;
        });
      },
      true,
    );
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
