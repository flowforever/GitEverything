import { isTauri } from "@tauri-apps/api/core";
import { listExtensions } from "@/features/extensions/api";
import { type BuiltinId, builtinEnabled } from "./builtin-contract";
// Called again at user action boundaries; a cached row only controls rendering.
export async function currentBuiltinEnabled(id: BuiltinId): Promise<boolean> {
  if (!isTauri()) return true;
  try {
    return builtinEnabled((await listExtensions()).builtIns, id);
  } catch {
    return false;
  }
}
