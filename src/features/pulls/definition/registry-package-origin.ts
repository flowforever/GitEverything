import { fetch } from "@tauri-apps/plugin-http";
import { lockedRegistryVersion } from "./registry-source-tags";

const REGISTRY = "https://registry.npmjs.org";

/** Ask only the public registry for an exact package already locked to it.
 * Never send local paths, repository names or private registry dependencies. */
export async function verifiedRegistryOrigin(
  lock: string,
  name: string,
  signal: AbortSignal,
): Promise<string | null> {
  const version = lockedRegistryVersion(lock, name);
  if (!version) return null;
  try {
    const { packages } = JSON.parse(lock);
    const suffix = `node_modules/${name}`;
    const entries = Object.entries(
      packages as Record<string, { resolved?: string; integrity?: string }>,
    )
      .filter(([path]) => path === suffix || path.endsWith(`/${suffix}`))
      .map(([, entry]) => entry);
    const first = entries[0];
    if (
      !first?.resolved ||
      !first.integrity ||
      new URL(first.resolved).origin !== REGISTRY ||
      entries.some(
        (item) =>
          item.resolved !== first.resolved ||
          item.integrity !== first.integrity,
      )
    )
      return null;
    const response = await fetch(
      `${REGISTRY}/${encodeURIComponent(name)}/${encodeURIComponent(version)}`,
      {
        signal: AbortSignal.any([signal, AbortSignal.timeout(2500)]),
        redirect: "error",
        maxRedirections: 0,
        connectTimeout: 2500,
      },
    );
    if (!response.ok || signal.aborted) return null;
    const data = await response.json();
    if (
      data?.name !== name ||
      data.version !== version ||
      data.dist?.tarball !== first.resolved ||
      data.dist.integrity !== first.integrity
    )
      return null;
    const remote =
      typeof data.repository === "string"
        ? data.repository
        : data.repository?.url;
    return typeof remote === "string" ? remote : null;
  } catch {
    return null;
  }
}
