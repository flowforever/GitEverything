import type { ProjectSnapshot } from "./project-model.ts";

export type SelectionRequest = Readonly<{ requestId: string }>;
export type ProjectActivation = Readonly<{
  registrationId: string;
  leaseId: string;
  worktreeId: string;
  repoPath: string;
}>;
const record = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);
export function projectId(v: unknown): v is string {
  return (
    typeof v === "string" &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v) &&
    v !== "00000000-0000-0000-0000-000000000000"
  );
}
export function nativeSelectionRequest(v: unknown): SelectionRequest | null {
  return record(v) && projectId(v.requestId)
    ? { requestId: v.requestId }
    : null;
}
export function nativeProjectActivation(
  v: unknown,
  expectedRepoPath: string,
): ProjectActivation | null {
  if (
    !record(v) ||
    !projectId(v.registrationId) ||
    !projectId(v.leaseId) ||
    !projectId(v.worktreeId) ||
    v.repoPath !== expectedRepoPath ||
    v.registrationId === v.worktreeId ||
    v.registrationId === v.leaseId ||
    v.worktreeId === v.leaseId
  )
    return null;
  return {
    registrationId: v.registrationId,
    leaseId: v.leaseId,
    worktreeId: v.worktreeId,
    repoPath: expectedRepoPath,
  };
}
const files = new Set([
  "package.json",
  "package-lock.json",
  "npm-shrinkwrap.json",
  "pnpm-workspace.yaml",
  "pnpm-lock.yaml",
  "yarn.lock",
  ".yarnrc.yml",
  ".pnp.cjs",
  ".pnp.js",
]);
const textFiles = new Set([
  "package.json",
  "pnpm-workspace.yaml",
  ".yarnrc.yml",
]);
function filePath(v: unknown): v is string {
  if (
    typeof v !== "string" ||
    !v ||
    v.length > 4096 ||
    v.includes("\\") ||
    v.includes(":") ||
    [...v].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
  )
    return false;
  const parts = v.split("/");
  return (
    parts.length <= 25 &&
    parts.every(
      (p) =>
        p.length > 0 &&
        p !== "." &&
        p !== ".." &&
        p.toLowerCase() !== ".git" &&
        p.length <= 255,
    ) &&
    files.has(parts[parts.length - 1])
  );
}
// Bind local-only host response to exact active registration/lease. No
// command bodies or privilege claims accepted. Contents stay in memory for
// pure project discovery, never logged, persisted or sent to AI/plugins.
export function nativeProjectSnapshot(
  v: unknown,
  activation: ProjectActivation,
): ProjectSnapshot | null {
  if (
    !record(v) ||
    !record(v.identity) ||
    v.identity.checkoutId !== activation.registrationId ||
    v.identity.worktreeId !== activation.worktreeId ||
    v.identity.generation !== activation.leaseId ||
    !projectId(v.identity.revision) ||
    typeof v.complete !== "boolean" ||
    !Array.isArray(v.files) ||
    v.files.length > 4096
  )
    return null;
  let textLength = 0;
  const seen = new Set<string>();
  const result: ProjectSnapshot["files"][number][] = [];
  for (const f of v.files) {
    if (
      !record(f) ||
      !filePath(f.path) ||
      seen.has(f.path) ||
      typeof f.digest !== "string" ||
      !/^[0-9a-f]{64}$/.test(f.digest) ||
      (f.text !== undefined &&
        (typeof f.text !== "string" ||
          f.text.length > 256 * 1024 ||
          !textFiles.has(f.path.split("/").at(-1) ?? "")))
    )
      return null;
    if (typeof f.text === "string") {
      textLength += f.text.length;
      if (textLength > 2 * 1024 * 1024) return null;
    }
    seen.add(f.path);
    result.push({
      path: f.path,
      digest: f.digest,
      ...(f.text === undefined ? {} : { text: f.text }),
    });
  }
  return {
    identity: {
      checkoutId: activation.registrationId,
      worktreeId: activation.worktreeId,
      generation: activation.leaseId,
      revision: v.identity.revision,
    },
    files: result,
    complete: v.complete,
  };
}
