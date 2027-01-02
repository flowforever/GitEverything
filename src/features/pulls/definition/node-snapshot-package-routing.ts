import {
  type PackageLocator,
  type Resolution,
  resolveNpmPackage,
  resolveYarnClassicPackage,
  resolveYarnPnpPackage,
} from "../../../lib/extensions/node-project-resolution.ts";
import { resolvePnpmLockText } from "../../../lib/extensions/pnpm-project-lock-reader.ts";

type Scope = {
  /** Inventory of the actual selected side, before virtual source injection. */
  paths: readonly string[];
  issuerPath: string;
  packageName: string;
  /** Read existing selected-revision objects only; no hydrate or cache fetch. */
  readText: (path: string) => Promise<string | null>;
  current: () => boolean;
  immutable: boolean;
};
type Routing =
  | {
      status: "resolved";
      locator: PackageLocator;
      lockPath: string;
      /** Exact lock-selected virtual path for the existing npm source reader.
       * Not a grant to read an installed/cache filesystem location. */
      virtualLocation?: string;
      /** Only exact selected npm row, for legacy Git-pin verifier. */
      npmPinMetadata?: string;
      versionHint: string | null;
      sourceHint: string;
    }
  | {
      status:
        | "unavailable"
        | "unsupported"
        | "ambiguous"
        | "invalid"
        | "capped";
      reason: string;
    };
const lockNames = new Set([
  "package-lock.json",
  "npm-shrinkwrap.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  ".pnp.data.json",
  ".pnp.cjs",
  ".pnp.js",
]);
const versionPattern = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.+-]+)?$/;
function safe(path: string) {
  return (
    path.length > 0 &&
    path.length <= 4096 &&
    !path.includes("\\") &&
    !path.includes(":") &&
    ![...path].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) &&
    path
      .split("/")
      .every((p) => p && p !== "." && p !== ".." && p.toLowerCase() !== ".git")
  );
}
const dir = (p: string) => p.slice(0, p.lastIndexOf("/") + 1);
const ending = (p: string) => p.slice(p.lastIndexOf("/") + 1);
function family(name: string) {
  if (name === "package-lock.json" || name === "npm-shrinkwrap.json")
    return "npm";
  if (name === "pnpm-lock.yaml") return "pnpm";
  return "yarn";
}
function fail(
  status: Exclude<Routing["status"], "resolved">,
  reason: string,
): Routing {
  return { status, reason };
}
function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
function dependencyDescriptor(
  manifest: string,
  packageName: string,
): string | null {
  try {
    const body = object(JSON.parse(manifest));
    if (!body) return null;
    const ranges = new Set<string>();
    for (const key of [
      "dependencies",
      "devDependencies",
      "optionalDependencies",
    ]) {
      const group = object(body[key]);
      if (!group || !Object.hasOwn(group, packageName)) continue;
      const range = group[packageName];
      if (typeof range !== "string" || !range || range.length > 4096)
        return null;
      ranges.add(range);
    }
    return ranges.size === 1 ? [...ranges][0] : null;
  } catch {
    return null;
  }
}

/** Resolve one unresolved imported symbol using the exact issuer's nearest
 * lock in the selected snapshot. Lock metadata is never source provenance.
 * Ambiguous manager roots, executable loaders and absent/oversize local
 * objects stay unavailable rather than silently switching package/revision. */
export async function resolveSnapshotDependency(
  scope: Scope,
): Promise<Routing> {
  if (
    !safe(scope.issuerPath) ||
    !scope.paths.includes(scope.issuerPath) ||
    !scope.current()
  )
    return fail("invalid", "issuer-scope");
  const nearest = scope.paths
    .filter(
      (p) =>
        safe(p) &&
        lockNames.has(ending(p)) &&
        scope.issuerPath.startsWith(dir(p)),
    )
    .map((p) => ({ path: p, root: dir(p), name: ending(p) }))
    .sort((a, b) => b.root.length - a.root.length);
  if (!nearest.length) return fail("unavailable", "no-lock");
  const root = nearest[0].root;
  const candidates = nearest.filter((x) => x.root === root);
  if (new Set(candidates.map((x) => family(x.name))).size !== 1)
    return fail("ambiguous", "mixed-locks");
  const manager = family(candidates[0].name);
  // npm shrinkwrap takes precedence under npm's documented rules.
  let lock = candidates.find(
    (x) =>
      x.name ===
      (manager === "npm"
        ? "npm-shrinkwrap.json"
        : manager === "pnpm"
          ? "pnpm-lock.yaml"
          : ".pnp.data.json"),
  );
  if (
    !lock &&
    manager === "yarn" &&
    candidates.some((x) => x.name === ".pnp.cjs" || x.name === ".pnp.js")
  )
    return fail("unsupported", "pnp-executable-only");
  lock ??= candidates.find(
    (x) => x.name === (manager === "npm" ? "package-lock.json" : "yarn.lock"),
  );
  if (!lock || !scope.current()) return fail("unavailable", "no-lock");
  const raw = await scope.readText(lock.path);
  if (raw === null || !scope.current())
    return fail("unavailable", "lock-bytes");
  const issuerRelative = scope.issuerPath.slice(root.length);
  const issuerDirectory = dir(issuerRelative).replace(/\/$/, "");
  let result: Resolution;
  if (manager === "npm")
    result = resolveNpmPackage(raw, issuerDirectory, scope.packageName);
  else if (lock.name === ".pnp.data.json")
    result = resolveYarnPnpPackage(
      raw,
      { path: issuerRelative },
      scope.packageName,
    );
  else {
    // Limit metadata to the nearest actual package manifest under this lock.
    // Do not guess an importer from an ancestor when its manifest is missing.
    const manifests = scope.paths
      .filter(
        (p) =>
          safe(p) &&
          ending(p) === "package.json" &&
          dir(p).startsWith(root) &&
          scope.issuerPath.startsWith(dir(p)),
      )
      .sort((a, b) => b.length - a.length);
    const manifest = manifests[0];
    if (!manifest || !scope.current())
      return fail("unavailable", "issuer-manifest");
    const text = await scope.readText(manifest);
    if (text === null || !scope.current())
      return fail("unavailable", "issuer-manifest");
    try {
      if (!object(JSON.parse(text))) return fail("invalid", "issuer-manifest");
    } catch {
      return fail("invalid", "issuer-manifest");
    }
    if (manager === "pnpm")
      result = resolvePnpmLockText(
        raw,
        {
          kind: "importer",
          path: dir(manifest).slice(root.length).replace(/\/$/, ""),
        },
        scope.packageName,
      );
    else {
      const range = dependencyDescriptor(text, scope.packageName);
      if (!range) return fail("unavailable", "issuer-descriptor");
      result = resolveYarnClassicPackage(raw, scope.packageName, range);
    }
  }
  if (result.status !== "resolved" || !scope.current())
    return result.status === "resolved"
      ? fail("unavailable", "cancelled")
      : result;
  const locator = result.package;
  // An alias or local-link needs separate manifest/source proof; never inject
  // it under a same-named registry package from another issuer.
  const sameName = locator.name === scope.packageName;
  const version =
    sameName && locator.version && versionPattern.test(locator.version)
      ? locator.version
      : null;
  const virtualLocation =
    manager === "npm" && sameName && !locator.workspace && locator.location
      ? root + locator.location
      : undefined;
  const exactNpm =
    scope.immutable && virtualLocation && locator.artifact?.resolved
      ? JSON.stringify({
          lockfileVersion: 3,
          packages: {
            [locator.location as string]: {
              name: locator.name,
              version: locator.version,
              resolved: locator.artifact.resolved,
              integrity: locator.artifact.integrity,
            },
          },
        })
      : undefined;
  const managerLabel =
    locator.manager === "yarn-pnp"
      ? "Yarn PnP"
      : locator.manager === "yarn-classic"
        ? "Yarn"
        : locator.manager;
  return {
    status: "resolved",
    locator,
    lockPath: lock.path,
    virtualLocation: scope.immutable ? virtualLocation : undefined,
    npmPinMetadata: exactNpm,
    // Live index/worktree bytes have no native generation seal; do not retain
    // an automatic tag target or source mapping across an editable checkout.
    versionHint: scope.immutable ? version : null,
    sourceHint: `${managerLabel} lock metadata${version ? ` · ${locator.name}@${version}` : ""} · ${scope.immutable ? "source not verified" : "live revision, source not verified"}`,
  };
}
