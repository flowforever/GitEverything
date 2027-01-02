import {
  type PnpmIssuer,
  type Resolution,
  resolvePnpmPackage,
} from "./node-project-resolution.ts";
import { decodeSafeProjectYaml } from "./safe-project-yaml.ts";

/** Raw pnpm v9 lock text -> safe primitive data -> exact importer resolver.
 * Read-only; no pnpm subprocess, install, lifecycle or project JS. */
export function resolvePnpmLockText(
  text: string,
  issuer: PnpmIssuer,
  dependency: string,
): Resolution {
  const parsed = decodeSafeProjectYaml(text);
  if (parsed.status !== "parsed") return parsed;
  return resolvePnpmPackage(parsed.value, issuer, dependency);
}
