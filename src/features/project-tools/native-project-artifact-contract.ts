import type {
  ArtifactIdentity,
  ArtifactText,
} from "../../lib/extensions/node-artifact-source-map";
import type { ProjectActivation } from "./native-project-contract.ts";
import { projectId } from "./native-project-contract.ts";

export type ArtifactRequest = Readonly<{
  revision: string;
  issuerPath: string;
  issuerDigest: string;
  manifestPath: string;
  manifestDigest: string;
  lockPath: string;
  lockDigest: string;
  packageName: string;
  locator: string;
  version: string;
}>;
export type OpenedProjectArtifact = Readonly<{
  grantId: string;
  identity: ArtifactIdentity;
  manager: "npm" | "pnpm" | "yarn-pnp";
  name: string;
  version: string;
  files: readonly string[];
}>;
const record = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);
const digest = (v: unknown): v is string =>
  typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
export function artifactSourcePath(p: unknown): p is string {
  if (
    typeof p !== "string" ||
    !p ||
    p.length > 2048 ||
    /[\\:%?#]/.test(p) ||
    [...p].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
  )
    return false;
  const parts = p.split("/");
  return (
    parts.length <= 128 &&
    parts.every(
      (part) =>
        part.length > 0 &&
        part.length <= 255 &&
        part !== "." &&
        part !== ".." &&
        !part.startsWith(".") &&
        part.toLowerCase() !== "node_modules",
    ) &&
    (parts.at(-1) === "package.json" ||
      /\.(?:[cm]?tsx?|[cm]?jsx?|map)$/.test(p))
  );
}
function identity(
  raw: unknown,
  activation: ProjectActivation,
  revision: string,
  locator: string,
): ArtifactIdentity | null {
  if (
    !record(raw) ||
    raw.checkoutId !== activation.registrationId ||
    raw.worktreeId !== activation.worktreeId ||
    raw.generation !== activation.leaseId ||
    raw.revision !== revision ||
    raw.locator !== locator ||
    !digest(raw.artifactDigest)
  )
    return null;
  return {
    checkoutId: activation.registrationId,
    worktreeId: activation.worktreeId,
    generation: activation.leaseId,
    revision,
    locator,
    artifactDigest: raw.artifactDigest,
  };
}
export function decodeOpenedArtifact(
  value: unknown,
  activation: ProjectActivation,
  request: ArtifactRequest,
): OpenedProjectArtifact | null {
  if (
    !record(value) ||
    !projectId(value.grantId) ||
    (value.manager !== "npm" &&
      value.manager !== "pnpm" &&
      value.manager !== "yarn-pnp") ||
    value.name !== request.packageName ||
    value.version !== request.version ||
    !Array.isArray(value.files) ||
    value.files.length > 4096
  )
    return null;
  const verified = identity(
    value.identity,
    activation,
    request.revision,
    request.locator,
  );
  if (!verified) return null;
  const files: string[] = [];
  const seen = new Set<string>();
  for (const path of value.files) {
    if (!artifactSourcePath(path) || seen.has(path)) return null;
    seen.add(path);
    files.push(path);
  }
  if (!seen.has("package.json")) return null;
  return {
    grantId: value.grantId,
    identity: verified,
    manager: value.manager,
    name: request.packageName,
    version: request.version,
    files,
  };
}
export function decodeArtifactText(
  value: unknown,
  activation: ProjectActivation,
  opened: OpenedProjectArtifact,
  path: string,
): ArtifactText | null {
  if (
    !record(value) ||
    value.path !== path ||
    !opened.files.includes(path) ||
    !artifactSourcePath(value.path) ||
    !digest(value.digest) ||
    typeof value.text !== "string" ||
    value.text.length > 4 * 1024 * 1024 ||
    value.text.includes("\0")
  )
    return null;
  const verified = identity(
    value.identity,
    activation,
    opened.identity.revision,
    opened.identity.locator,
  );
  if (!verified || verified.artifactDigest !== opened.identity.artifactDigest)
    return null;
  return { identity: verified, path, digest: value.digest, text: value.text };
}
