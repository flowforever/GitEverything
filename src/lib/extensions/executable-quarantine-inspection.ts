/** Strict Core renderer decoder for one exact native quarantine observation.
 * This is metadata, not a package capability, signer or invocation grant. */
export interface DisabledExecutableExact {
  identity: {
    id: string;
    publisher: string;
    version: string;
    packageSha256: string;
    sourceLockSha256: string;
    originSha256: string;
    appSourceVersion: string;
    appBundleVersion: string;
    enabled: false;
  };
  incarnation: string;
  epoch: string;
}
type Identity = DisabledExecutableExact["identity"];
export interface ExecutablePackageInspection {
  exact: DisabledExecutableExact;
  package: {
    identity: Identity;
    sourceKind: "github" | "npm" | "local-directory";
    schemaVersion: 2;
    pluginApiVersion: "1.0.0";
    runtimeKind: "wasm-component";
    abi: "1.0.0";
    world: "giteverything:plugin-transform/isolated-transform@1.0.0";
    componentEntry: "component.wasm";
    manifestBytes: number;
    componentBytes: number;
    manifestSha256: string;
    componentSha256: string;
    declaredImports: [];
    declaredExports: ["abi-version", "run"];
    declaredPermissions: [];
    declaredActivationEvents: [];
    appVersionMatches: boolean;
    materialVerified: true;
    componentValidation: "header-only";
    publisherVerified: false;
    executionEnabled: false;
  };
}

const SHA256 = /^[0-9a-f]{64}$/;
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const identityKeys = [
  "id",
  "publisher",
  "version",
  "packageSha256",
  "sourceLockSha256",
  "originSha256",
  "appSourceVersion",
  "appBundleVersion",
  "enabled",
] as const;
const packageKeys = [
  "identity",
  "sourceKind",
  "schemaVersion",
  "pluginApiVersion",
  "runtimeKind",
  "abi",
  "world",
  "componentEntry",
  "manifestBytes",
  "componentBytes",
  "manifestSha256",
  "componentSha256",
  "declaredImports",
  "declaredExports",
  "declaredPermissions",
  "declaredActivationEvents",
  "appVersionMatches",
  "materialVerified",
  "componentValidation",
  "publisherVerified",
  "executionEnabled",
] as const;
function record(v: unknown): Record<string, unknown> | null {
  return typeof v === "object" && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}
function keys(v: Record<string, unknown>, expected: readonly string[]) {
  return (
    Object.keys(v).length === expected.length &&
    expected.every((k) => Object.hasOwn(v, k))
  );
}
function safeString(v: unknown): v is string {
  return (
    typeof v === "string" &&
    v.length > 0 &&
    v.length <= 256 &&
    Array.from(v).every((c) => {
      const n = c.charCodeAt(0);
      return n >= 32 && n !== 127;
    })
  );
}
function hash(v: unknown): v is string {
  return typeof v === "string" && SHA256.test(v) && v !== "0".repeat(64);
}
function identity(v: unknown): Identity | null {
  const r = record(v);
  if (
    !r ||
    !keys(r, identityKeys) ||
    r.enabled !== false ||
    ![
      r.id,
      r.publisher,
      r.version,
      r.appSourceVersion,
      r.appBundleVersion,
    ].every(safeString) ||
    ![r.packageSha256, r.sourceLockSha256, r.originSha256].every(hash)
  )
    return null;
  return r as unknown as Identity;
}
function exact(v: unknown): DisabledExecutableExact | null {
  const r = record(v);
  if (
    !r ||
    !keys(r, ["identity", "incarnation", "epoch"]) ||
    typeof r.incarnation !== "string" ||
    !UUID_V4.test(r.incarnation) ||
    typeof r.epoch !== "string" ||
    !UUID_V4.test(r.epoch)
  )
    return null;
  const i = identity(r.identity);
  return i ? { identity: i, incarnation: r.incarnation, epoch: r.epoch } : null;
}
export function sameDisabledExecutable(
  a: DisabledExecutableExact,
  b: DisabledExecutableExact,
) {
  return (
    a.incarnation === b.incarnation &&
    a.epoch === b.epoch &&
    identityKeys.every((k) => a.identity[k] === b.identity[k])
  );
}
function boundedCount(v: unknown, max: number): boolean {
  return typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v <= max;
}
function empty(v: unknown): boolean {
  return Array.isArray(v) && v.length === 0;
}
/** Accept only the current actually supported quarantined ABI1 declaration.
 * Future runtime capabilities require their own deliberate schema change. */
export function decodeExecutablePackageInspection(
  value: unknown,
  expected: DisabledExecutableExact,
): ExecutablePackageInspection | null {
  const r = record(value);
  if (!r || !keys(r, ["exact", "package"])) return null;
  const observed = exact(r.exact),
    target = exact(expected),
    p = record(r.package);
  if (
    !observed ||
    !target ||
    !sameDisabledExecutable(observed, target) ||
    !p ||
    !keys(p, packageKeys)
  )
    return null;
  const i = identity(p.identity);
  if (!i || !identityKeys.every((k) => i[k] === observed.identity[k]))
    return null;
  if (
    !["github", "npm", "local-directory"].includes(p.sourceKind as string) ||
    p.schemaVersion !== 2 ||
    p.pluginApiVersion !== "1.0.0" ||
    p.runtimeKind !== "wasm-component" ||
    p.abi !== "1.0.0" ||
    p.world !== "giteverything:plugin-transform/isolated-transform@1.0.0" ||
    p.componentEntry !== "component.wasm" ||
    !boundedCount(p.manifestBytes, 16 * 1024) ||
    !boundedCount(p.componentBytes, 1024 * 1024) ||
    !hash(p.manifestSha256) ||
    !hash(p.componentSha256) ||
    !empty(p.declaredImports) ||
    !empty(p.declaredPermissions) ||
    !empty(p.declaredActivationEvents) ||
    !Array.isArray(p.declaredExports) ||
    p.declaredExports.length !== 2 ||
    p.declaredExports[0] !== "abi-version" ||
    p.declaredExports[1] !== "run" ||
    typeof p.appVersionMatches !== "boolean" ||
    p.materialVerified !== true ||
    p.componentValidation !== "header-only" ||
    p.publisherVerified !== false ||
    p.executionEnabled !== false
  )
    return null;
  return {
    exact: observed,
    package: p as unknown as ExecutablePackageInspection["package"],
  };
}
