import {
  type DeclarativeSnapshotIdentity,
  declarativeSnapshotIdentity,
  type ExtensionState,
  type ExtensionSummary,
  extensionKind,
  matchesDeclarativeSnapshot,
  validExtensionSource,
} from "./api";

export type InstallPreviewDisposition =
  | { kind: "installable" }
  | { kind: "already-installed" | "conflicting"; installed: ExtensionSummary }
  | {
      kind: "upgradeable";
      installed: ExtensionSummary;
      identity: DeclarativeSnapshotIdentity;
    }
  | { kind: "unavailable" };

/** Preview projection only. Native repeats exact identity, version and source
 * checks under its store lock. Local paths are not tracked; selecting a new
 * local directory is explicit approval, not proof of path continuity. */
function sameUpdateOrigin(a: ExtensionSummary, b: ExtensionSummary): boolean {
  if (a.source !== b.source) return false;
  if (a.source === "local-directory") return true;
  if (!a.sourceLock || !b.sourceLock || a.sourceLock.kind !== b.sourceLock.kind)
    return false;
  const old = a.sourceLock,
    next = b.sourceLock;
  switch (old.kind) {
    case "npm":
      return !!old.packageName && old.packageName === next.packageName;
    case "github-directory": {
      const x = old.canonicalURL.split("/"),
        y = next.canonicalURL.split("/");
      return (
        x.slice(3, 5).join("/") === y.slice(3, 5).join("/") &&
        x.slice(7).join("/") === y.slice(7).join("/")
      );
    }
    case "github-asset":
      return (
        old.canonicalURL.split("/").slice(4, 6).join("/") ===
        next.canonicalURL.split("/").slice(4, 6).join("/")
      );
  }
}
function strictlyNewer(a: string, b: string): boolean {
  const x = a.split(".").map(Number),
    y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return y[i] > x[i];
  return false;
}

export function installPreviewDisposition(
  state: ExtensionState | undefined,
  preview: ExtensionSummary,
): InstallPreviewDisposition {
  if (
    state?.developerMode !== true ||
    !Array.isArray(state.plugins) ||
    !preview.id ||
    preview.enabled !== false ||
    preview.descriptorRetired !== undefined ||
    preview.builtIn !== false ||
    preview.runtimeKind !== "declarative" ||
    !validExtensionSource(preview)
  )
    return { kind: "unavailable" };
  const kind = extensionKind(preview);
  if (
    !kind ||
    state.harnessDescriptorRegistryAvailable === false ||
    state.passiveSlotRegistryAvailable === false ||
    (kind === "harness-descriptor" &&
      (state.harnessDescriptorRegistryAvailable !== true ||
        !Array.isArray(state.harnessDescriptors)))
  )
    return { kind: "unavailable" };
  const descriptors = state.harnessDescriptors ?? [];
  if (
    !Array.isArray(descriptors) ||
    descriptors.some(
      (d) =>
        extensionKind(d) !== "harness-descriptor" || !validExtensionSource(d),
    )
  )
    return { kind: "unavailable" };
  const passiveConflicts = state.passiveSlotConflicts ?? [];
  if (
    !Array.isArray(passiveConflicts) ||
    passiveConflicts.some(
      (p) =>
        p.passiveSlotSessionOnly !== true ||
        p.enabled !== false ||
        !validExtensionSource(p) ||
        p.id === preview.id,
    )
  )
    return { kind: "unavailable" };
  const matches = [
    ...state.plugins,
    ...descriptors,
    ...passiveConflicts,
  ].filter((plugin) => plugin?.id === preview.id);
  if (matches.length === 0) return { kind: "installable" };
  if (matches.length !== 1) return { kind: "unavailable" };
  const installed = matches[0];
  const sameSnapshot =
    installed.builtIn === false &&
    installed.descriptorRetired === undefined &&
    installed.runtimeKind === "declarative" &&
    extensionKind(installed) === kind &&
    validExtensionSource(installed) &&
    installed.version === preview.version &&
    installed.publisher === preview.publisher &&
    installed.digest === preview.digest &&
    installed.source === preview.source &&
    installed.lockDigest === preview.lockDigest;
  if (sameSnapshot) return { kind: "already-installed", installed };
  const identity = declarativeSnapshotIdentity(installed);
  if (
    identity &&
    declarativeSnapshotIdentity(preview) &&
    installed.publisher === preview.publisher &&
    installed.digest !== preview.digest &&
    installed.passiveSlotSessionOnly === preview.passiveSlotSessionOnly &&
    strictlyNewer(installed.version, preview.version) &&
    sameUpdateOrigin(installed, preview)
  )
    return { kind: "upgradeable", installed, identity };
  return { kind: "conflicting", installed };
}

/** Freeze the old displayed identity at preview time. An outstanding update
 * must never retarget a newly installed snapshot or become a fresh install. */
export function boundInstallPreviewDisposition(
  state: ExtensionState | undefined,
  preview: ExtensionSummary,
  previous: DeclarativeSnapshotIdentity | null,
): InstallPreviewDisposition {
  const d = installPreviewDisposition(state, preview);
  if (d.kind === "upgradeable")
    return previous && matchesDeclarativeSnapshot(d.installed, previous)
      ? d
      : { kind: "conflicting", installed: d.installed };
  if (previous && d.kind === "installable") return { kind: "unavailable" };
  return d;
}
