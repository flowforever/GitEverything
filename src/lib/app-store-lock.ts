import { invoke } from "@/lib/tauri/invoke";
import { COLD_START } from "@/lib/test-mode";

/**
 * Runs `fn` holding the cross-process advisory lock on app-data store `file`
 * (its bare name, e.g. `"local-prs.json"`), the lock the Rust-side writers and
 * the MCP server take too. It serializes WRITERS across app instances, plus any
 * reader whose reload could discard a writer's staged values; other readers
 * never take it. Existing callers are fail-open by default: an acquire that
 * errors or answers null runs `fn` unlocked. A caller that needs a verified
 * exclusive transaction (e.g. version-history acknowledgement) opts into
 * requireLock and rejects without running `fn` if the acquire fails. Keep the hold ms-scale: resolve
 * identity keys and spawn git BEFORE calling this, since contenders stop waiting
 * after ~475ms; past ~5s this process's next acquire of the same store evicts the
 * hold, and past ~10s any process can. The release is awaited so this chain's next
 * acquire never races it. Cold-start instances skip it: their `coldstart-*` files
 * have no second writer.
 */
export async function withAppStoreLock<T>(
  file: string,
  fn: () => Promise<T>,
  requireLock = false,
): Promise<T> {
  if (COLD_START) return fn();
  const id = await invoke<string | null>("app_store_lock_acquire", {
    store: file,
  }).catch(() => null);
  if (requireLock && !id) throw new Error("App store lock busy");
  try {
    return await fn();
  } finally {
    if (id)
      await invoke("app_store_lock_release", { id }).catch(() => undefined);
  }
}
