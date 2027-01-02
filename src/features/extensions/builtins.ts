import { isTauri } from "@tauri-apps/api/core";
import {
  type BuiltinId,
  builtinEnabled,
  builtinEntries,
} from "@/lib/extensions/builtin-contract";
import { useExtensionRegistry } from "./registry";

export function useBuiltinStatus(
  id: BuiltinId,
): "enabled" | "disabled" | "loading" | "unavailable" {
  const native = isTauri();
  const registry = useExtensionRegistry(native);
  if (!native) return "enabled";
  if (registry.isPending) return "loading";
  if (!registry.isSuccess || !builtinEntries(registry.data?.builtIns))
    return "unavailable";
  return builtinEnabled(registry.data?.builtIns, id) ? "enabled" : "disabled";
}
export function useBuiltinEnabled(id: BuiltinId): boolean {
  return useBuiltinStatus(id) === "enabled";
}
