import { withAppStoreLock } from "@/lib/app-store-lock";
import {
  memoizedStoreLoader,
  reloadToleratingEmptyStore,
} from "@/lib/plugin-store";
import { writeWithRollback } from "@/lib/plugin-store-rollback";
import { COLD_START } from "@/lib/test-mode";
import { retireLegacyTrackingSettings } from "./api";

// Migration only: no identity is created or sent. Retire exactly the
// obsolete key written by the former SDK integration's dedicated store.
const getStore = memoizedStoreLoader("analytics.json");

async function retireLegacyIdentity(): Promise<void> {
  return withAppStoreLock(
    "analytics.json",
    async () => {
      const store = await getStore();
      await reloadToleratingEmptyStore(store);
      if (!(await store.has("distinct_id"))) return;
      return writeWithRollback(store, async () => {
        await store.delete("distinct_id");
        await store.save();
      });
    },
    true,
  );
}

// The previous SDK used its default project-key persistence names, including
// its session-window and consent keys. Do not clear unrelated app preferences.
function retiredSdkKey(key: string): boolean {
  return (
    /^ph_[a-z0-9_-]+_posthog(?:_window_id|_primary_window_exists)?$/i.test(
      key,
    ) || /^__ph_opt_in_out_[a-z0-9_-]+$/i.test(key)
  );
}

function retireWebviewStorage(get: () => Storage): void {
  try {
    const storage = get();
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key !== null && retiredSdkKey(key)) keys.push(key);
    }
    for (const key of keys) storage.removeItem(key);
  } catch {
    // Some WebViews deny browser storage; never block boot.
  }
}

export function retireLegacyWebviewTrackingData(): void {
  retireWebviewStorage(() => localStorage);
  retireWebviewStorage(() => sessionStorage);
  try {
    for (const entry of document.cookie.split(";")) {
      const name = entry.trim().split("=")[0];
      if (name && retiredSdkKey(name))
        document.cookie = name + "=; Max-Age=0; Path=/";
    }
  } catch {
    // The old SDK's own-origin JS cookies are the only targets.
  }
}

/** No account or network interaction. Try independent local retirements even
 * when a storage mechanism fails; a failed migration never restores capture. */
export async function retireLegacyTrackingData(): Promise<void> {
  // Cold-start test instances share the WebView origin with the real install.
  if (COLD_START) return;
  retireLegacyWebviewTrackingData();
  await Promise.allSettled([
    retireLegacyTrackingSettings(),
    retireLegacyIdentity(),
  ]);
}
