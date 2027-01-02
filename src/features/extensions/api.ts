import { recordDiagnostic } from "@/lib/diagnostics";
import {
  HARNESS_CAPABILITIES,
  type HarnessCapability,
} from "@/lib/extensions/agent-harness-contract";
import type { BuiltinEntry } from "@/lib/extensions/builtin-contract";
import { invoke } from "@/lib/tauri/invoke";
import type {
  ExtensionView,
  ThemeResource,
} from "../../../packages/plugin-api/index.mjs";

export interface ExtensionPermission {
  capability: string;
  scope: string;
}

export interface ExtensionReviewProfile {
  id: string;
  title: string;
  prompt: string;
  description?: string;
}

export type {
  ExtensionView,
  StructuredView,
  ViewNode,
  ViewRoute,
} from "../../../packages/plugin-api/index.mjs";

export interface AgentAdapterDescriptor {
  id: string;
  provider: "opencode" | "pi";
  providerVersion: string;
  protocolVersion: 1;
  transport: "local-companion";
  declaredProfileSha256: string;
  capabilities: HarnessCapability[];
}

export interface ExtensionSummary {
  id: string;
  displayName: string;
  version: string;
  publisher: string;
  runtimeKind: "declarative";
  manifestSchemaVersion?: 1 | 2;
  descriptorConflict?: boolean;
  /** Native stored legacy row only, never a new preview or live adapter. */
  descriptorRetired?: true;
  /** Downgrade-isolated passive package; explicit enable is session-only. */
  passiveSlotSessionOnly?: true;
  enabled: boolean;
  builtIn: boolean;
  source: "local-directory" | "github-directory" | "github-asset" | "npm";
  sourceLock?: ExtensionSourceLock;
  lockDigest?: string;
  digest: string;
  permissions: ExtensionPermission[];
  contributes: {
    reviewProfiles?: ExtensionReviewProfile[];
    views?: ExtensionView[];
    agentAdapters?: unknown;
    themes?: ThemeResource[];
  };
}

/** Manifest-declared publisher and verified content identity, not a signature. */
export interface ExtensionSourceLock {
  schemaVersion: 1;
  kind: "github-directory" | "github-asset" | "npm";
  canonicalURL: string;
  signatureState: "unverified";
  pluginId: string;
  publisher: string;
  pluginVersion: string;
  pluginApiVersion: string;
  packageDigest: string;
  integrity: string;
  integrityAlgorithm: string;
  resolvedCommit?: string;
  observedTagCommit?: string;
  releaseId?: number;
  assetId?: number;
  archiveSha256?: string;
  packageName?: string;
  resolvedVersion?: string;
}
export interface ExtensionSourcePreview {
  token: string;
  expiresInSeconds: number;
  summary: ExtensionSummary;
}

const sha256 = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length === 64 &&
  /^[0-9a-f]{64}$/.test(value);
const sha1 = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{40}$/.test(value);
const numericId = (value: unknown) =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;

const validSegment = (v: unknown): v is string =>
  typeof v === "string" &&
  !/\s/u.test(v) &&
  /^[a-z0-9][a-z0-9-]{0,62}$/.test(v) &&
  !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/.test(v);
const stableVersion = (v: unknown): v is string =>
  typeof v === "string" &&
  !/\s/u.test(v) &&
  /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.test(v) &&
  v.split(".").every((x) => Number(x) <= 0xffffffff);

/** Decode only an inert descriptor, never a live capability or transport. */
type StoredAdapter = Omit<AgentAdapterDescriptor, "provider"> & {
  provider: AgentAdapterDescriptor["provider"] | "python";
};
function decodeStoredAdapter(plugin: ExtensionSummary): StoredAdapter | null {
  const identity = typeof plugin.id === "string" ? plugin.id.split(".") : [];
  if (
    identity.length !== 2 ||
    !identity.every(validSegment) ||
    identity[0] !== plugin.publisher ||
    plugin.publisher === "giteverything" ||
    !stableVersion(plugin.version) ||
    !sha256(plugin.digest) ||
    typeof plugin.displayName !== "string" ||
    !plugin.displayName.trim() ||
    new TextEncoder().encode(plugin.displayName).length > 120 ||
    [...plugin.displayName].some((char) => {
      const cp = char.codePointAt(0) ?? 0;
      return (
        cp <= 0x1f ||
        (cp >= 0x7f && cp <= 0x9f) ||
        (cp >= 0x202a && cp <= 0x202e) ||
        (cp >= 0x2066 && cp <= 0x2069)
      );
    }) ||
    plugin.manifestSchemaVersion !== 2 ||
    plugin.runtimeKind !== "declarative" ||
    plugin.enabled !== false ||
    plugin.builtIn !== false ||
    !Array.isArray(plugin.permissions) ||
    plugin.permissions.length !== 0 ||
    !plugin.contributes ||
    Object.keys(plugin.contributes).some(
      (k) => !["reviewProfiles", "views", "agentAdapters"].includes(k),
    ) ||
    (plugin.contributes.reviewProfiles !== undefined &&
      (!Array.isArray(plugin.contributes.reviewProfiles) ||
        plugin.contributes.reviewProfiles.length !== 0)) ||
    (plugin.contributes.views !== undefined &&
      (!Array.isArray(plugin.contributes.views) ||
        plugin.contributes.views.length !== 0)) ||
    (plugin.descriptorConflict !== undefined &&
      typeof plugin.descriptorConflict !== "boolean")
  )
    return null;
  const rows = plugin.contributes.agentAdapters;
  if (!Array.isArray(rows) || rows.length !== 1) return null;
  const row: unknown = rows[0];
  if (!row || typeof row !== "object" || Array.isArray(row)) return null;
  const keys = [
    "id",
    "provider",
    "providerVersion",
    "protocolVersion",
    "transport",
    "declaredProfileSha256",
    "capabilities",
  ];
  if (
    Object.keys(row).length !== keys.length ||
    !keys.every((k) => Object.hasOwn(row, k))
  )
    return null;
  const a = row as Record<string, unknown>;
  if (
    !validSegment(a.id) ||
    !stableVersion(a.providerVersion) ||
    (a.provider !== "opencode" &&
      a.provider !== "pi" &&
      a.provider !== "python") ||
    a.protocolVersion !== 1 ||
    a.transport !== "local-companion" ||
    !sha256(a.declaredProfileSha256) ||
    !Array.isArray(a.capabilities) ||
    !a.capabilities.length ||
    a.capabilities.length > HARNESS_CAPABILITIES.length ||
    !a.capabilities.every((c) => HARNESS_CAPABILITIES.includes(c)) ||
    new Set(a.capabilities).size !== a.capabilities.length
  )
    return null;
  return {
    id: a.id,
    provider: a.provider,
    providerVersion: a.providerVersion,
    protocolVersion: 1,
    transport: "local-companion",
    declaredProfileSha256: a.declaredProfileSha256,
    capabilities: [...a.capabilities],
  };
}

/** Active descriptor decoder expressly excludes retired or unmarked Python. */
export function agentAdapterDescriptor(
  plugin: ExtensionSummary,
): AgentAdapterDescriptor | null {
  if (plugin.descriptorRetired !== undefined) return null;
  const candidate = decodeStoredAdapter(plugin);
  if (!candidate || candidate.provider === "python") return null;
  return { ...candidate, provider: candidate.provider };
}
/** Inert exact legacy row recognition for display/removal only. */
export function retiredHarnessDescriptor(plugin: ExtensionSummary): boolean {
  return (
    plugin.descriptorRetired === true &&
    decodeStoredAdapter(plugin)?.provider === "python"
  );
}

export function extensionKind(plugin: ExtensionSummary) {
  if (!plugin?.contributes) return null;
  if (plugin.manifestSchemaVersion === 2)
    return agentAdapterDescriptor(plugin) || retiredHarnessDescriptor(plugin)
      ? "harness-descriptor"
      : null;
  if (
    (plugin.manifestSchemaVersion === 1 ||
      plugin.manifestSchemaVersion === undefined) &&
    !Object.hasOwn(plugin.contributes, "agentAdapters") &&
    plugin.descriptorConflict === undefined &&
    plugin.descriptorRetired === undefined
  )
    return "declarative";
  return null;
}

/** Native acquisition remains authoritative. Refuse inconsistent or unknown
 * source metadata before rendering an installable preview or contribution. */
export function validExtensionSource(plugin: ExtensionSummary): boolean {
  if (!sha256(plugin.digest) || !extensionKind(plugin)) return false;
  if (plugin.source === "local-directory")
    return plugin.sourceLock === undefined && plugin.lockDigest === undefined;
  const lock = plugin.sourceLock;
  if (
    !lock ||
    !sha256(plugin.lockDigest) ||
    lock.schemaVersion !== 1 ||
    lock.signatureState !== "unverified" ||
    lock.kind !== plugin.source ||
    lock.pluginId !== plugin.id ||
    lock.publisher !== plugin.publisher ||
    lock.pluginVersion !== plugin.version ||
    lock.pluginApiVersion !== "1.0.0" ||
    lock.packageDigest !== plugin.digest ||
    typeof lock.canonicalURL !== "string" ||
    typeof lock.integrity !== "string"
  )
    return false;
  switch (lock.kind) {
    case "github-directory":
      return (
        /^https:\/\/github\.com\/[a-z0-9-]+\/[a-z0-9._-]+\/tree\/[0-9a-f]{40}(?:\/[a-zA-Z0-9._-]+)*$/.test(
          lock.canonicalURL,
        ) &&
        sha1(lock.resolvedCommit) &&
        lock.canonicalURL.split("/")[6] === lock.resolvedCommit &&
        lock.integrityAlgorithm === "sha256-package" &&
        lock.integrity === plugin.digest
      );
    case "github-asset":
      return (
        /^https:\/\/api\.github\.com\/repos\/[a-z0-9-]+\/[a-z0-9._-]+\/releases\/assets\/[0-9]+$/.test(
          lock.canonicalURL,
        ) &&
        numericId(lock.assetId) &&
        numericId(lock.releaseId) &&
        lock.canonicalURL.endsWith("/" + lock.assetId) &&
        sha1(lock.observedTagCommit) &&
        sha256(lock.archiveSha256) &&
        lock.integrityAlgorithm === "sha256-asset" &&
        lock.integrity === "sha256:" + lock.archiveSha256
      );
    case "npm":
      return (
        typeof lock.packageName === "string" &&
        /^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/.test(lock.packageName) &&
        lock.resolvedVersion === plugin.version &&
        /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(
          plugin.version,
        ) &&
        lock.canonicalURL ===
          `https://registry.npmjs.org/${lock.packageName}/-/${lock.packageName.split("/").at(-1)}-${plugin.version}.tgz` &&
        sha256(lock.archiveSha256) &&
        lock.integrityAlgorithm === "sha512-tarball" &&
        /^sha512-[A-Za-z0-9+/]{86}==$/.test(lock.integrity)
      );
    default:
      return false;
  }
}
export function validSourcePreview(preview: ExtensionSourcePreview): boolean {
  return (
    !!preview &&
    typeof preview.token === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
      preview.token,
    ) &&
    Number.isInteger(preview.expiresInSeconds) &&
    preview.expiresInSeconds > 0 &&
    preview.expiresInSeconds <= 120 &&
    !!preview.summary &&
    preview.summary.source !== "local-directory" &&
    preview.summary.enabled === false &&
    preview.summary.builtIn === false &&
    preview.summary.runtimeKind === "declarative" &&
    preview.summary.descriptorRetired === undefined &&
    Array.isArray(preview.summary.permissions) &&
    !!preview.summary.contributes &&
    validExtensionSource(preview.summary)
  );
}

export interface ExtensionState {
  developerMode: boolean;
  builtIns?: unknown;
  plugins: ExtensionSummary[];
  // Separate host-owned, read-only catalog. Never treat it as installed plugin
  // authority, or as a persisted grant. Decode it strictly at use.
  curatedHarnesses?: unknown;
  harnessDescriptors?: ExtensionSummary[];
  harnessDescriptorRegistryAvailable?: boolean;
  passiveSlotRegistryAvailable?: boolean;
  passiveSlotConflicts?: ExtensionSummary[];
}

export const extensionKey = ["extensions", "registry"] as const;

/** Exact displayed declarative snapshot; null is the local origin, never a
 * wildcard for a remote package. Native compares this under its store lock. */
export interface DeclarativeSnapshotIdentity {
  id: string;
  version: string;
  expectedDigest: string;
  expectedLockDigest: string | null;
}

export function declarativeSnapshotIdentity(
  plugin: ExtensionSummary,
): DeclarativeSnapshotIdentity | null {
  if (
    plugin.builtIn !== false ||
    plugin.runtimeKind !== "declarative" ||
    extensionKind(plugin) !== "declarative" ||
    !validExtensionSource(plugin) ||
    typeof plugin.id !== "string" ||
    !plugin.id ||
    !stableVersion(plugin.version)
  )
    return null;
  return {
    id: plugin.id,
    version: plugin.version,
    expectedDigest: plugin.digest,
    expectedLockDigest: plugin.lockDigest ?? null,
  };
}

export function matchesDeclarativeSnapshot(
  plugin: ExtensionSummary,
  expected: DeclarativeSnapshotIdentity,
): boolean {
  const actual = declarativeSnapshotIdentity(plugin);
  return (
    actual !== null &&
    actual.id === expected.id &&
    actual.version === expected.version &&
    actual.expectedDigest === expected.expectedDigest &&
    actual.expectedLockDigest === expected.expectedLockDigest
  );
}

function validDeclarativeIdentity(identity: DeclarativeSnapshotIdentity) {
  return (
    identity &&
    typeof identity.id === "string" &&
    Boolean(identity.id) &&
    stableVersion(identity.version) &&
    sha256(identity.expectedDigest) &&
    (identity.expectedLockDigest === null ||
      sha256(identity.expectedLockDigest))
  );
}
export type ExtensionAction =
  | { kind: "developerMode"; enabled: boolean }
  | { kind: "builtinEnabled"; row: BuiltinEntry; enabled: boolean }
  | {
      kind: "install";
      path: string;
      expectedDigest: string;
      replaceIdentity?: DeclarativeSnapshotIdentity;
    }
  | {
      kind: "installSource";
      token: string;
      expectedDigest: string;
      expectedLockDigest: string;
      replaceIdentity?: DeclarativeSnapshotIdentity;
    }
  | { kind: "enabled"; identity: DeclarativeSnapshotIdentity; enabled: boolean }
  | { kind: "uninstall"; identity: DeclarativeSnapshotIdentity }
  | {
      kind: "uninstallHarness";
      id: string;
      version: string;
      expectedDigest: string;
    };

// Same typed transport as the existing native setting panels. Diagnostics
// carry only fixed event names: never plugin names, digests, paths or errors.
async function request<T>(operation: () => Promise<T>): Promise<T> {
  recordDiagnostic("extension_manager_started");
  try {
    const result = await operation();
    recordDiagnostic("extension_manager_succeeded");
    return result;
  } catch (error) {
    recordDiagnostic("extension_manager_failed");
    throw error;
  }
}

export const listExtensions = () =>
  request(() => invoke<ExtensionState>("extension_list"));

export const previewExtensionDirectory = (path: string) =>
  request(() =>
    invoke<ExtensionSummary>("extension_preview_directory", { path }),
  );

export const previewExtensionSource = (source: string) =>
  request(() =>
    invoke<ExtensionSourcePreview>("extension_preview_source", {
      source,
      networkApproved: true,
    }),
  );

export const cancelExtensionSource = (token: string) =>
  request(() => invoke<void>("extension_cancel_source", { token }));

export function changeExtensions(
  action: ExtensionAction,
): Promise<ExtensionState> {
  return request(() => {
    switch (action.kind) {
      case "builtinEnabled":
        return invoke<ExtensionState>("extension_set_builtin_enabled", {
          identity: {
            id: action.row.id,
            version: action.row.version,
            expectedDigest: action.row.digest,
            expectedEpoch: action.row.epoch,
          },
          enabled: action.enabled,
        });
      case "developerMode":
        return invoke<ExtensionState>("extension_set_dev_mode", {
          enabled: action.enabled,
        });
      case "install":
        // The backend revalidates and binds the exact preview digest. Never
        // issue an install based on a stale or missing manifest identity.
        if (
          !/^[0-9a-f]{64}$/.test(action.expectedDigest) ||
          (action.replaceIdentity !== undefined &&
            !validDeclarativeIdentity(action.replaceIdentity))
        ) {
          throw new Error("Extension preview is no longer valid.");
        }
        return invoke<ExtensionState>("extension_install_directory", {
          path: action.path,
          expectedDigest: action.expectedDigest,
          ...(action.replaceIdentity === undefined
            ? {}
            : { replaceIdentity: action.replaceIdentity }),
        });
      case "installSource":
        if (
          !sha256(action.expectedDigest) ||
          !sha256(action.expectedLockDigest) ||
          (action.replaceIdentity !== undefined &&
            !validDeclarativeIdentity(action.replaceIdentity))
        )
          throw new Error("Extension preview is no longer valid.");
        return invoke<ExtensionState>("extension_install_source", {
          token: action.token,
          expectedDigest: action.expectedDigest,
          expectedLockDigest: action.expectedLockDigest,
          ...(action.replaceIdentity === undefined
            ? {}
            : { replaceIdentity: action.replaceIdentity }),
        });
      case "enabled":
        if (!validDeclarativeIdentity(action.identity))
          throw new Error("Extension preview is no longer valid.");
        return invoke<ExtensionState>("extension_set_enabled", {
          identity: action.identity,
          enabled: action.enabled,
        });
      case "uninstall":
        if (!validDeclarativeIdentity(action.identity))
          throw new Error("Extension preview is no longer valid.");
        return invoke<ExtensionState>("extension_uninstall", {
          identity: action.identity,
        });
      case "uninstallHarness":
        if (!sha256(action.expectedDigest))
          throw new Error("Extension preview is no longer valid.");
        return invoke<ExtensionState>(
          "extension_uninstall_harness_descriptor",
          {
            id: action.id,
            version: action.version,
            expectedDigest: action.expectedDigest,
          },
        );
    }
  });
}
