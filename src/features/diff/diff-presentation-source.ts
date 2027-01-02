import { useQuery } from "@tanstack/react-query";
import { FULL_OID_RE } from "@/lib/git/oid";
import type { CommitDetails, RemoteLens } from "@/lib/git/types";
import { invoke } from "@/lib/tauri/invoke";
import type { DiffSide } from "./diff-presentation-model";
export type ExactDiffSource = {
  repoPath: string;
  path: string;
  revision: string;
  source: "commit" | "index" | "worktree";
  lens?: RemoteLens;
  /** Exact current raw text for a mutable snapshot; the native command
   * verifies its digest, so a stale/normalized file is unavailable. */
  text?: string;
};
export type DiffSources = Partial<Record<DiffSide, ExactDiffSource>>;
export type DiffBlameRecord = {
  lineNo: number;
  content: string;
  hash: string | null;
  author: string | null;
  time: number | null;
  summary: string | null;
  originalLine: number | null;
  status: "committed" | "uncommitted";
};
type BlameResult = Pick<
  ExactDiffSource,
  "repoPath" | "path" | "revision" | "source"
> & { lines: DiffBlameRecord[] };
export function exactDiffSource(
  repoPath: string | undefined,
  path: string,
  rev: string | null | undefined,
  text: string | null | undefined,
  baseRevision?: string | null,
  lens?: RemoteLens,
): ExactDiffSource | undefined {
  if (
    !repoPath ||
    rev === undefined ||
    !path ||
    path.length > 4096 ||
    path.includes("\\") ||
    path.includes(":") ||
    [...path].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) ||
    path
      .split("/")
      .some(
        (part) =>
          !part ||
          part === "." ||
          part === ".." ||
          part.toLowerCase() === ".git",
      )
  )
    return;
  if (typeof rev === "string" && FULL_OID_RE.test(rev) && !/^0+$/.test(rev))
    return {
      repoPath,
      path,
      revision: rev.toLowerCase(),
      source: "commit",
      text: text ?? undefined,
      lens,
    };
  if (
    !baseRevision ||
    !FULL_OID_RE.test(baseRevision) ||
    /^0+$/.test(baseRevision)
  )
    return;
  if (rev === "HEAD")
    return {
      repoPath,
      path,
      revision: baseRevision.toLowerCase(),
      source: "commit",
      text: text ?? undefined,
      lens,
    };
  if (text === undefined || text === null) return;
  const source =
    rev === ":0" || rev === "index"
      ? "index"
      : rev === null || rev === "worktree"
        ? "worktree"
        : null;
  return source
    ? {
        repoPath,
        path,
        revision: baseRevision.toLowerCase(),
        source,
        text,
        lens,
      }
    : undefined;
}
export async function sourceSnapshotDigest(text: string) {
  const raw = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return Array.from(new Uint8Array(raw), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
}
export async function readDiffBlame(
  source: ExactDiffSource,
  lines: { lineNo: number; expectedContent: string }[],
  digest?: string,
): Promise<DiffBlameRecord[]> {
  if (
    !FULL_OID_RE.test(source.revision) ||
    lines.length < 1 ||
    lines.length > 200
  )
    throw Error("Blame scope unavailable");
  const snapshotDigest =
    source.source === "commit"
      ? null
      : source.text === undefined
        ? null
        : (digest ?? (await sourceSnapshotDigest(source.text)));
  if (source.source !== "commit" && !snapshotDigest)
    throw Error("Blame snapshot unavailable");
  const result = await invoke<BlameResult>("git_diff_blame", {
    repoPath: source.repoPath,
    path: source.path,
    revision: source.revision,
    source: source.source,
    lines,
    snapshotDigest,
  });
  if (
    result.repoPath !== source.repoPath ||
    result.path !== source.path ||
    result.revision !== source.revision ||
    result.source !== source.source ||
    result.lines.length !== lines.length
  )
    throw Error("Blame scope changed");
  const records = new Map(result.lines.map((x) => [x.lineNo, x]));
  return lines.map((x) => {
    const row = records.get(x.lineNo);
    if (
      !row ||
      row.content !== x.expectedContent ||
      (row.status === "committed"
        ? !row.hash || !FULL_OID_RE.test(row.hash) || /^0+$/.test(row.hash)
        : row.status !== "uncommitted" || row.hash !== null)
    )
      throw Error("Blame result changed");
    return row;
  });
}

/** Derive first parent only from the exact bounded metadata of the exact
 * selected commit. No arbitrary frontend rev expressions are sent to native. */
export function useExactParentRevision(
  repoPath: string | undefined,
  oldRev: string | null | undefined,
  newRev: string | null | undefined,
  enabled: boolean,
) {
  const valid =
    !!repoPath &&
    typeof newRev === "string" &&
    FULL_OID_RE.test(newRev) &&
    oldRev === newRev + "~1";
  const result = useQuery({
    queryKey: ["diff-blame-commit", repoPath, newRev],
    queryFn: () =>
      invoke<CommitDetails & { repoPath: string; parents: string[] }>(
        "git_diff_commit_details",
        { repoPath, hash: newRev },
      ),
    enabled: enabled && valid,
    retry: false,
    staleTime: 60000,
    networkMode: "always",
  });
  const row = result.data;
  return valid &&
    row !== undefined &&
    row.repoPath === repoPath &&
    row.hash === newRev &&
    Array.isArray(row.parents) &&
    typeof row.parents[0] === "string" &&
    FULL_OID_RE.test(row.parents[0])
    ? row.parents[0]
    : undefined;
}
