import {
  type ExtensionState,
  type ExtensionSummary,
  extensionKind,
  validExtensionSource,
} from "./api";

export type InstallPreviewDisposition =
  | { kind: "installable" }
  | { kind: "already-installed" | "conflicting"; installed: ExtensionSummary }
  | { kind: "unavailable" };

/** Native installation remains the atomic authority. This is a read-only
 * UX projection of its current duplicate-ID rule, never replacement logic.
 * Identical package bytes from a different remote source lock are not the
 * same installed snapshot; local source directories are not tracked. */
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
  const matches = [...state.plugins, ...descriptors].filter(
    (plugin) => plugin?.id === preview.id,
  );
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
  return {
    kind: sameSnapshot ? "already-installed" : "conflicting",
    installed,
  };
}
