import { gitStatus } from "@/lib/git/api/status";

export type DiffHistoryRequest = Readonly<{
  repoPath: string;
  path: string;
  revision: string;
  kind: "file" | "folder";
  commit?: string;
  line?: number;
  lens?: "origin" | "upstream";
}>;
export const DIFF_HISTORY_EVENT = "ge:diff-history-request";
export function historyOid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value) &&
    !/^0+$/.test(value)
  );
}
function controls(value: string) {
  return [...value].some(
    (c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127,
  );
}
export function historyPath(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 4096 &&
    !value.includes("\\") &&
    !value.includes(":") &&
    !controls(value) &&
    value
      .split("/")
      .every(
        (part) =>
          part !== "" &&
          part !== "." &&
          part !== ".." &&
          part.toLowerCase() !== ".git",
      )
  );
}
export function validatedHistoryRequest(
  value: unknown,
): DiffHistoryRequest | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Partial<DiffHistoryRequest>;
  if (
    typeof v.repoPath !== "string" ||
    !v.repoPath ||
    v.repoPath.length > 4096 ||
    controls(v.repoPath) ||
    !historyPath(v.path) ||
    !historyOid(v.revision) ||
    (v.kind !== "file" && v.kind !== "folder") ||
    (v.commit !== undefined && !historyOid(v.commit)) ||
    (v.lens !== undefined && v.lens !== "origin" && v.lens !== "upstream") ||
    (v.line !== undefined &&
      (!Number.isSafeInteger(v.line) || v.line < 1 || v.kind !== "file"))
  )
    return null;
  return {
    repoPath: v.repoPath,
    path: v.path,
    revision: v.revision,
    kind: v.kind,
    ...(v.commit ? { commit: v.commit } : {}),
    ...(v.line ? { line: v.line } : {}),
    ...(v.lens ? { lens: v.lens } : {}),
  };
}
let generation = 0;
/** One document-local request; never a cross-window event or a repository write. */
export function openDiffHistory(request: DiffHistoryRequest): void {
  const exact = validatedHistoryRequest(request);
  if (!exact) return;
  generation++;
  window.dispatchEvent(new CustomEvent(DIFF_HISTORY_EVENT, { detail: exact }));
}
/** Live file/folder menus must freeze the real HEAD OID first. Never pass HEAD
 * as a mutable history anchor. A later explicit request retires this read. */
export async function openLiveDiffHistory(
  repoPath: string,
  path: string,
  kind: DiffHistoryRequest["kind"],
  target?: { commit: string; line?: number },
  stillValid: () => boolean = () => true,
): Promise<void> {
  if (!historyPath(path)) return;
  const gen = ++generation;
  const result = await gitStatus(repoPath);
  if (gen !== generation || !stillValid()) return;
  if (!historyOid(result.branch.oid))
    throw Error("Exact checkout history is unavailable.");
  openDiffHistory({
    repoPath,
    path,
    kind,
    revision: result.branch.oid,
    ...target,
  });
}
