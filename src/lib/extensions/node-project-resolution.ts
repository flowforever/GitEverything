/**
 * Static Node dependency metadata resolution. This module has no filesystem,
 * networking, process, plugin execution or UI authority. The host must supply
 * documents from one exact scoped revision, validate provenance and authorize
 * the returned package location before opening any files.
 */
export type NodeManager = "npm" | "pnpm" | "yarn-classic" | "yarn-pnp";
export type PackageLocator = {
  manager: NodeManager;
  name: string;
  /** Exact lock/peer locator, not a source revision or a guessed version. */
  locator: string;
  version?: string;
  /** Canonical project-relative location, if the manager proves one. */
  location?: string;
  workspace: boolean;
  /** Unverified lock metadata; must be checked before any artifact read. */
  artifact?: { resolved?: string; integrity?: string };
  evidence: "lock-metadata-only";
};
export type Resolution =
  | { status: "resolved"; package: PackageLocator }
  | {
      status:
        | "unavailable"
        | "ambiguous"
        | "unsupported"
        | "invalid"
        | "capped";
      reason: string;
    };

const MAX_TEXT = 8 * 1024 * 1024;
const MAX_ENTRIES = 100_000;
const MAX_PATH = 2048;
const MAX_SEGMENTS = 128;
const MAX_VALUE = 4096;
const NAME = /^(?:@[a-z0-9_.-]+\/)?[a-z0-9][a-z0-9_.-]*$/;
const pathPart = (part: string) =>
  !part.includes("/") &&
  !part.includes("\\") &&
  !part.includes(":") &&
  [...part].every((c) => c.charCodeAt(0) >= 32);
const own = (object: object, key: string) => Object.hasOwn(object, key);
type RecordValue = Record<string, unknown>;
function record(value: unknown): RecordValue | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as RecordValue)
    : undefined;
}
function str(value: unknown): string | undefined {
  return typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_VALUE
    ? value
    : undefined;
}
function fail(
  status: Exclude<Resolution["status"], "resolved">,
  reason: string,
): Resolution {
  return { status, reason };
}
function result(value: Omit<PackageLocator, "evidence">): Resolution {
  return {
    status: "resolved",
    package: { ...value, evidence: "lock-metadata-only" },
  };
}
function validName(value: string): boolean {
  return value.length <= 214 && NAME.test(value);
}
/** For paths derived from the trusted selected scope, not an arbitrary OS path. */
function canonical(value: string, base = ""): string | undefined {
  if (
    value.length > MAX_PATH ||
    value.startsWith("/") ||
    /^[A-Za-z]:/.test(value)
  )
    return undefined;
  const segments = [...(base ? base.split("/") : []), ...value.split("/")];
  if (segments.length > MAX_SEGMENTS) return undefined;
  const output: string[] = [];
  for (const part of segments) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!output.length) return undefined;
      output.pop();
    } else if (!pathPart(part)) return undefined;
    else output.push(part);
  }
  return output.join("/");
}
function exactPath(value: string): boolean {
  return canonical(value) === value;
}
function parent(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash < 0 ? "" : path.slice(0, slash);
}
function join(path: string, child: string): string {
  return path ? path + "/" + child : child;
}
function parse(text: string): { body: RecordValue } | { error: Resolution } {
  if (text.length > MAX_TEXT) return { error: fail("capped", "metadata-size") };
  try {
    const body = record(JSON.parse(text));
    return body ? { body } : { error: fail("invalid", "metadata-object") };
  } catch {
    return { error: fail("invalid", "metadata-json") };
  }
}
function artifact(value: RecordValue): PackageLocator["artifact"] {
  const resolved = str(value.resolved);
  const integrity = str(value.integrity);
  return resolved || integrity ? { resolved, integrity } : undefined;
}

/** npm v2/v3 package-lock uses locations, not one global version per name.
 * Walk from the issuer directory relative to the same lock root,
 * honoring nested package locations and workspace-link entries. */
export function resolveNpmPackage(
  lockText: string,
  issuerDirectory: string,
  dependency: string,
): Resolution {
  if (!validName(dependency) || !exactPath(issuerDirectory))
    return fail("invalid", "issuer-or-package");
  const parsed = parse(lockText);
  if ("error" in parsed) return parsed.error;
  const { body } = parsed;
  if (body.lockfileVersion !== 2 && body.lockfileVersion !== 3)
    return fail("unsupported", "npm-lock-version");
  const packages = record(body.packages);
  if (!packages || !own(packages, "")) return fail("invalid", "npm-packages");
  if (Object.keys(packages).length > MAX_ENTRIES)
    return fail("capped", "npm-packages");
  // Issuer must belong to a locked package location. Any unrelated local
  // subfolder or snapshot cannot become an issuer by guessing a lock root.
  let containing = issuerDirectory;
  while (!own(packages, containing) && containing)
    containing = parent(containing);
  if (!record(packages[containing])) return fail("invalid", "npm-issuer");
  // The file's actual ancestor directories matter: node can have nested
  // node_modules even below a package root. The lock records their exact keys.
  let current = issuerDirectory;
  for (;;) {
    if (current.split("/").at(-1) !== "node_modules") {
      const location = join(current, "node_modules/" + dependency);
      if (own(packages, location)) {
        let entry = record(packages[location]);
        if (!entry) return fail("invalid", "npm-entry");
        if (entry.link === true) {
          const link = str(entry.resolved);
          const target = link === undefined ? undefined : canonical(link);
          // package-lock workspace links are root-relative locations, not
          // executable loader instructions. Do not follow symlinks ourselves.
          if (target === undefined || !own(packages, target))
            return fail("unavailable", "npm-link-target");
          entry = record(packages[target]);
          if (!entry || entry.link === true)
            return fail("unsupported", "npm-link-chain");
          if (typeof entry.name === "string" && entry.name !== dependency)
            return fail("unsupported", "npm-link-alias");
          return result({
            manager: "npm",
            name: dependency,
            locator: target,
            location: target,
            workspace: true,
            version: str(entry.version),
          });
        }
        const name = str(entry.name) ?? dependency;
        if (!validName(name)) return fail("invalid", "npm-entry-name");
        const version = str(entry.version);
        if (!version) return fail("invalid", "npm-entry-version");
        return result({
          manager: "npm",
          name,
          locator: location,
          location,
          version,
          workspace: false,
          artifact: artifact(entry),
        });
      }
    }
    if (!current) break;
    current = parent(current);
  }
  return fail("unavailable", "npm-lock-no-location");
}

export type PnpmIssuer =
  | { kind: "importer"; path: string }
  | { kind: "snapshot"; locator: string };

/** pnpm v9 decoded lock (YAML parsing belongs to a bounded, safe host
 * metadata decoder). Importers and snapshots differ; capture exact peer
 * suffixes rather than substituting a package of the same name/version.
 * Never guess a virtual-store filesystem path from a lock locator. */
export function resolvePnpmPackage(
  decoded: unknown,
  issuer: PnpmIssuer,
  dependency: string,
): Resolution {
  if (!validName(dependency)) return fail("invalid", "package-name");
  const body = record(decoded);
  if (
    !body ||
    (body.lockfileVersion !== 9 &&
      body.lockfileVersion !== "9" &&
      body.lockfileVersion !== "9.0")
  )
    return fail("unsupported", "pnpm-lock-version");
  const importers = record(body.importers);
  const snapshots = record(body.snapshots);
  const packages = record(body.packages);
  if (!importers || !snapshots || !packages)
    return fail("invalid", "pnpm-lock-tables");
  if (
    Object.keys(importers).length +
      Object.keys(snapshots).length +
      Object.keys(packages).length >
    MAX_ENTRIES
  )
    return fail("capped", "pnpm-lock-tables");
  if (issuer.kind === "importer" && !exactPath(issuer.path))
    return fail("invalid", "pnpm-issuer");
  if (issuer.kind === "snapshot" && !str(issuer.locator))
    return fail("invalid", "pnpm-issuer");
  const key = issuer.kind === "importer" ? issuer.path || "." : issuer.locator;
  const table = issuer.kind === "importer" ? importers : snapshots;
  const from = own(table, key) ? record(table[key]) : undefined;
  if (!from) return fail("unavailable", "pnpm-issuer");
  const refs = new Set<string>();
  for (const group of [
    "dependencies",
    "devDependencies",
    "optionalDependencies",
  ]) {
    const values = record(from[group]);
    if (!values || !own(values, dependency)) continue;
    const value = values[dependency];
    const ref = str(
      issuer.kind === "importer" ? record(value)?.version : value,
    );
    if (!ref) return fail("unsupported", "pnpm-reference-shape");
    refs.add(ref);
  }
  if (refs.size > 1) return fail("ambiguous", "pnpm-conflicting-edges");
  const ref = [...refs][0];
  if (!ref) return fail("unavailable", "pnpm-no-edge");
  if (ref.startsWith("link:")) {
    if (issuer.kind !== "importer")
      return fail("unsupported", "pnpm-link-from-snapshot");
    const linked = canonical(ref.slice(5), issuer.path);
    if (linked === undefined || !own(importers, linked || "."))
      return fail("unavailable", "pnpm-link-target");
    return result({
      manager: "pnpm",
      name: dependency,
      locator: linked || ".",
      location: linked,
      workspace: true,
    });
  }
  // Direct registry refs and exact alias/snapshot IDs. Other protocols remain
  // unsupported until separately proven; no arbitrary file/cache paths.
  const direct = dependency + "@" + ref;
  const alias = ref.startsWith("npm:") ? ref.slice(4) : ref;
  const keys = new Set([direct, alias].filter((k) => own(snapshots, k)));
  if (keys.size !== 1)
    return fail(keys.size ? "ambiguous" : "unavailable", "pnpm-snapshot");
  const locator = [...keys][0];
  const base = locator.split("(")[0];
  // Scoped names contain an initial @; the second @ separates the version.
  const at = base.lastIndexOf("@");
  const name = base.slice(0, at);
  const version = base.slice(at + 1);
  if (
    at < 1 ||
    !validName(name) ||
    !str(version) ||
    !/^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.+-]+)?$/.test(version)
  )
    return fail("unsupported", "pnpm-package-id");
  const metadata = own(packages, base) ? record(packages[base]) : undefined;
  if (!metadata) return fail("unavailable", "pnpm-package-metadata");
  const resolution = record(metadata.resolution) ?? {};
  return result({
    manager: "pnpm",
    name,
    locator,
    version,
    workspace: false,
    artifact: {
      resolved: str(resolution.tarball),
      integrity: str(resolution.integrity),
    },
  });
}

/** Yarn Classic lock descriptor selected by the exact issuer's manifest/edge.
 * This does not implement hoisting or prove the installed filesystem. */
export function resolveYarnClassicPackage(
  text: string,
  name: string,
  requestedRange: string,
): Resolution {
  if (!validName(name) || !str(requestedRange))
    return fail("invalid", "yarn-descriptor");
  if (
    /^(?:npm:|file:|link:|workspace:|https?:|git[+:]|github:|portal:)/.test(
      requestedRange,
    )
  )
    return fail("unsupported", "yarn-descriptor-protocol");
  if (text.length > MAX_TEXT) return fail("capped", "metadata-size");
  if (!/^# yarn lockfile v1\s*$/m.test(text))
    return fail("unsupported", "yarn-lock-version");
  const descriptor = name + "@" + requestedRange;
  let matches = 0,
    count = 0;
  let active = false;
  let entry: RecordValue = {};
  let selected: RecordValue | undefined;
  function finish(): Resolution | undefined {
    if (!active) return;
    if (++matches !== 1) return fail("ambiguous", "yarn-descriptor");
    selected = entry;
  }
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      const error = finish();
      if (error) return error;
      if (++count > MAX_ENTRIES) return fail("capped", "yarn-entries");
      const header =
        /^((?:"(?:[^"\\]|\\.)+"|[^":,\s]+)(?:, (?:"(?:[^"\\]|\\.)+"|[^":,\s]+))*):$/.exec(
          line,
        );
      if (!header) return fail("unsupported", "yarn-header");
      const parts = header[1].match(/"(?:[^"\\]|\\.)+"|[^",\s]+/g) ?? [];
      try {
        active = parts.some(
          (x) => (x.startsWith('"') ? JSON.parse(x) : x) === descriptor,
        );
      } catch {
        return fail("invalid", "yarn-header");
      }
      entry = {};
    } else if (active) {
      const field = /^ {2}(version|resolved|integrity) (.+)$/.exec(line);
      if (!field) continue;
      if (own(entry, field[1])) return fail("invalid", "yarn-duplicate-field");
      try {
        entry[field[1]] = field[2].startsWith('"')
          ? JSON.parse(field[2])
          : field[2];
      } catch {
        return fail("invalid", "yarn-field");
      }
    }
  }
  const error = finish();
  if (error) return error;
  if (!selected) return fail("unavailable", "yarn-descriptor");
  const version = str(selected.version);
  if (!version) return fail("invalid", "yarn-version");
  return result({
    manager: "yarn-classic",
    name,
    version,
    locator: descriptor,
    workspace: false,
    artifact: artifact(selected),
  });
}

type PnpEntry = {
  name: string | null;
  reference: string | null;
  location: string;
  body: RecordValue;
};
function pnpKey(name: string | null, reference: string | null): string {
  return JSON.stringify([name, reference]);
}
/** PnP virtual paths encode the depth from the virtual prefix before the
 * physical suffix. Keep the logical locator, normalize only safe paths. */
function physicalPnpPath(path: string): string | undefined {
  const parts = path.split("/");
  const virtual = parts.indexOf("__virtual__");
  if (virtual < 0) return canonical(path);
  if (
    parts.indexOf("__virtual__", virtual + 1) >= 0 ||
    !parts[virtual + 1] ||
    !/^\d+$/.test(parts[virtual + 2] ?? "")
  )
    return undefined;
  const depth = Number(parts[virtual + 2]);
  if (!Number.isSafeInteger(depth) || depth > virtual) return undefined;
  return canonical(
    [...parts.slice(0, virtual - depth), ...parts.slice(virtual + 3)].join("/"),
  );
}

/** Yarn Berry PnP data-only spec. Resolve dependency from an exact issuer
 * locator or the longest non-discarded logical package location. A .pnp.cjs
 * loader, ignore regex, fallback policy or outside-root path is not evaluated. */
export function resolveYarnPnpPackage(
  dataText: string,
  issuer: { path: string } | { name: string | null; reference: string | null },
  dependency: string,
): Resolution {
  if (!validName(dependency)) return fail("invalid", "package-name");
  const parsed = parse(dataText);
  if ("error" in parsed) return parsed.error;
  const { body } = parsed;
  if (body.ignorePatternData != null)
    return fail("unsupported", "pnp-ignore-pattern");
  if (!Array.isArray(body.packageRegistryData))
    return fail("invalid", "pnp-registry");
  const entries = new Map<string, PnpEntry>();
  for (const group of body.packageRegistryData) {
    if (
      !Array.isArray(group) ||
      group.length !== 2 ||
      !(group[0] === null || typeof group[0] === "string") ||
      !Array.isArray(group[1])
    )
      return fail("invalid", "pnp-registry-group");
    const packageName = group[0] as string | null;
    if (packageName !== null && !validName(packageName))
      return fail("invalid", "pnp-name");
    for (const item of group[1]) {
      if (entries.size >= MAX_ENTRIES) return fail("capped", "pnp-registry");
      if (
        !Array.isArray(item) ||
        item.length !== 2 ||
        !(item[0] === null || str(item[0]))
      )
        return fail("invalid", "pnp-registry-entry");
      const reference = item[0] as string | null;
      if ((packageName === null) !== (reference === null))
        return fail("invalid", "pnp-top-level");
      const value = record(item[1]);
      const rawLocation = value && str(value.packageLocation);
      if (!value || !rawLocation) return fail("invalid", "pnp-location");
      if (value.linkType !== "HARD" && value.linkType !== "SOFT")
        return fail("invalid", "pnp-link-type");
      const location = canonical(rawLocation);
      if (location === undefined)
        return fail("unsupported", "pnp-external-location");
      const key = pnpKey(packageName, reference);
      if (entries.has(key)) return fail("ambiguous", "pnp-duplicate-locator");
      entries.set(key, { name: packageName, reference, location, body: value });
    }
  }
  let source: PnpEntry | undefined;
  if ("path" in issuer) {
    if (!exactPath(issuer.path)) return fail("invalid", "pnp-issuer-path");
    let longest = -1,
      tied = false;
    for (const row of entries.values()) {
      if (row.body.discardFromLookup === true) continue;
      if (
        row.location &&
        issuer.path !== row.location &&
        !issuer.path.startsWith(row.location + "/")
      )
        continue;
      if (row.location.length > longest) {
        source = row;
        longest = row.location.length;
        tied = false;
      } else if (row.location.length === longest) tied = true;
    }
    // A top-level alias and named workspace can legitimately share location;
    // require exact locator instead of picking one silently.
    if (tied) return fail("ambiguous", "pnp-issuer-location");
  } else {
    source = entries.get(pnpKey(issuer.name, issuer.reference));
  }
  if (!source || !Array.isArray(source.body.packageDependencies))
    return fail("unavailable", "pnp-issuer");
  const edges = source.body.packageDependencies.filter(
    (x) => Array.isArray(x) && x[0] === dependency,
  );
  if (edges.length > 1) return fail("ambiguous", "pnp-edge");
  if (edges.length === 1 && edges[0].length !== 2)
    return fail("invalid", "pnp-edge");
  if (!edges.length)
    return fail(
      body.enableTopLevelFallback ? "unsupported" : "unavailable",
      "pnp-no-edge",
    );
  const ref = edges[0][1];
  if (ref === null) return fail("unavailable", "pnp-unmet-peer");
  const actualName = Array.isArray(ref) ? ref[0] : dependency;
  const actualRef = Array.isArray(ref) ? ref[1] : ref;
  if (
    typeof actualName !== "string" ||
    !validName(actualName) ||
    !str(actualRef) ||
    (Array.isArray(ref) && ref.length !== 2)
  )
    return fail("invalid", "pnp-edge");
  const located = entries.get(pnpKey(actualName, actualRef));
  if (!located) return fail("unavailable", "pnp-target");
  const location = physicalPnpPath(located.location);
  if (location === undefined)
    return fail("unsupported", "pnp-virtual-location");
  return result({
    manager: "yarn-pnp",
    name: actualName,
    locator: pnpKey(actualName, actualRef),
    location,
    workspace: actualRef.startsWith("workspace:"),
  });
}
