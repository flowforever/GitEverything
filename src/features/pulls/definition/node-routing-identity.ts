import { isTauri } from "@tauri-apps/api/core";
import { listExtensions } from "@/features/extensions/api";
import { builtinEntries } from "@/lib/extensions/builtin-contract";

/** Fresh host identity at package-navigation action/landing boundaries.
 * Browser fixtures are local synthetic components, not native authority. */
export async function currentNodeRoutingIdentity(): Promise<string | null> {
  if (!isTauri()) return "fixture-node";
  try {
    const rows = builtinEntries((await listExtensions()).builtIns);
    const item = rows?.find(
      (row) => row.id === "ge.project.node" && row.enabled,
    );
    return item
      ? JSON.stringify([item.id, item.epoch, item.version, item.digest])
      : null;
  } catch {
    return null;
  }
}
