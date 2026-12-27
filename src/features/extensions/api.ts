import { recordDiagnostic } from "@/lib/diagnostics";
import { invoke } from "@/lib/tauri/invoke";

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

export interface ExtensionView {
  id: string;
  title: string;
  location: "repo.tab";
  kind: "dashboard";
  description?: string;
  sections: { title: string; items: { label: string; value: string }[] }[];
}

export interface ExtensionSummary {
  id: string;
  displayName: string;
  version: string;
  publisher: string;
  runtimeKind: "declarative";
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
  typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const sha1 = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{40}$/.test(value);
const numericId = (value: unknown) =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;

/** Native acquisition remains authoritative. Refuse inconsistent or unknown
 * source metadata before rendering an installable preview or contribution. */
export function validExtensionSource(plugin: ExtensionSummary): boolean {
  if (!sha256(plugin.digest)) return false;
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
    Array.isArray(preview.summary.permissions) &&
    !!preview.summary.contributes &&
    validExtensionSource(preview.summary)
  );
}

export interface ExtensionState {
  developerMode: boolean;
  plugins: ExtensionSummary[];
  // Separate host-owned, read-only catalog. Never treat it as installed plugin
  // authority, or as a persisted grant. Decode it strictly at use.
  curatedHarnesses?: unknown;
}

export const extensionKey = ["extensions", "registry"] as const;

export type ExtensionAction =
  | { kind: "developerMode"; enabled: boolean }
  | { kind: "install"; path: string; expectedDigest: string }
  | {
      kind: "installSource";
      token: string;
      expectedDigest: string;
      expectedLockDigest: string;
    }
  | { kind: "enabled"; id: string; enabled: boolean }
  | { kind: "uninstall"; id: string };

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
      case "developerMode":
        return invoke<ExtensionState>("extension_set_dev_mode", {
          enabled: action.enabled,
        });
      case "install":
        // The backend revalidates and binds the exact preview digest. Never
        // issue an install based on a stale or missing manifest identity.
        if (!/^[0-9a-f]{64}$/.test(action.expectedDigest)) {
          throw new Error("Extension preview is no longer valid.");
        }
        return invoke<ExtensionState>("extension_install_directory", {
          path: action.path,
          expectedDigest: action.expectedDigest,
        });
      case "installSource":
        if (
          !sha256(action.expectedDigest) ||
          !sha256(action.expectedLockDigest)
        )
          throw new Error("Extension preview is no longer valid.");
        return invoke<ExtensionState>("extension_install_source", {
          token: action.token,
          expectedDigest: action.expectedDigest,
          expectedLockDigest: action.expectedLockDigest,
        });
      case "enabled":
        return invoke<ExtensionState>("extension_set_enabled", {
          id: action.id,
          enabled: action.enabled,
        });
      case "uninstall":
        return invoke<ExtensionState>("extension_uninstall", { id: action.id });
    }
  });
}
