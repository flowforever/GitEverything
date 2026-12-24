import { literalSearchPattern } from "@/features/diff/text-search";
import type { ChangedSearchResult } from "@/features/pulls/PrDiffSearch";
import {
  type PrDiffSearchMatch,
  searchPrDiffs,
} from "@/features/pulls/pr-diff-search";
import {
  type UnchangedSearchScope,
  withReadSlot,
} from "@/features/pulls/pr-unchanged-search";
import {
  gitCommitFileDiff,
  gitDiffFile,
  gitFileBase64,
  gitListFilesAtCommit,
  gitStatus,
} from "@/lib/git/api";
import type { FileDiff, FileEntry, RepoStatus } from "@/lib/git/types";
import { readViewDiff } from "@/lib/git/whitespace-diff";

export type RepoSearchSnapshot =
  | { kind: "worktree"; repoPath: string; status: RepoStatus }
  | {
      kind: "commit";
      repoPath: string;
      hash: string;
      paths: readonly string[];
    };

export function repoSearchKey(snapshot: RepoSearchSnapshot) {
  return snapshot.kind === "commit"
    ? JSON.stringify([snapshot.repoPath, snapshot.hash])
    : JSON.stringify([
        snapshot.repoPath,
        snapshot.status.branch.name,
        snapshot.status.branch.oid,
        snapshot.status.entries.map(
          ({ path, origPath, staged, unstaged, submodule }) => [
            path,
            origPath,
            staged,
            unstaged,
            submodule,
          ],
        ),
      ]);
}
type Target = { path: string; staged?: boolean; untracked?: boolean };
function targets(snapshot: RepoSearchSnapshot): Target[] {
  if (snapshot.kind === "commit")
    return snapshot.paths.map((path) => ({ path }));
  return snapshot.status.entries.flatMap((entry) => {
    if (
      entry.submodule ||
      entry.path.endsWith("/") ||
      entry.staged === "conflicted" ||
      entry.unstaged === "conflicted"
    )
      return [];
    return [
      ...(entry.staged
        ? [{ path: entry.path, staged: true, untracked: false }]
        : []),
      ...(entry.unstaged
        ? [
            {
              path: entry.path,
              staged: false,
              untracked: entry.unstaged === "untracked",
            },
          ]
        : []),
    ];
  });
}
function readPatch(
  snapshot: RepoSearchSnapshot,
  target: Target,
): Promise<FileDiff> {
  // Keyword search reads the complete patch, including whitespace-only edits,
  // independently of the user's display preference. Validation uses the same
  // mode so a saved result never compares against a different patch.
  const hide = false;
  return snapshot.kind === "commit"
    ? readViewDiff(hide, (iw) =>
        gitCommitFileDiff(snapshot.repoPath, snapshot.hash, target.path, iw),
      )
    : readViewDiff(hide, (iw) =>
        gitDiffFile(
          snapshot.repoPath,
          target.path,
          target.staged === true,
          target.untracked === true,
          iw,
        ),
      );
}
export async function searchRepoChanges(
  snapshot: RepoSearchSnapshot,
  query: string,
  matchCase: boolean,
  signal: AbortSignal,
  previous?: ChangedSearchResult,
): Promise<ChangedSearchResult> {
  const entries = targets(snapshot);
  const matches: PrDiffSearchMatch[] = [...(previous?.matches ?? [])];
  const files = new Set<string>(previous?.paths ?? []);
  let total = previous?.total ?? 0;
  const paths = new Set(entries.map((entry) => entry.path));
  let partial =
    (previous?.partial ?? false) ||
    (snapshot.kind === "worktree" &&
      snapshot.status.entries.some((entry) => !paths.has(entry.path)));
  let offset = previous?.nextOffset ?? 0;
  const limit = Math.min(entries.length, offset + 1000);
  const deadline = Date.now() + 45_000;
  let bytes = 0;
  for (; offset < limit; offset += 4) {
    if (signal.aborted) break;
    if (Date.now() > deadline || bytes > 32 * 1024 * 1024) {
      break;
    }
    const batch = entries.slice(offset, Math.min(offset + 4, limit));
    const patches = await Promise.all(
      batch.map((target) =>
        withReadSlot(signal, () => readPatch(snapshot, target)).catch(
          () => undefined,
        ),
      ),
    );
    if (signal.aborted) break;
    for (const [i, patch] of patches.entries()) {
      const target = batch[i];
      if (!patch || patch.isTruncated || patch.undecodable) {
        partial = true;
        continue;
      }
      if (patch.isBinary) continue;
      bytes += patch.text.length;
      const found = searchPrDiffs(
        new Map([[target.path, patch.text]]),
        query,
        matchCase,
      );
      total += found.total;
      if (found.total) files.add(target.path);
      matches.push(
        ...found.matches
          .slice(0, Math.max(0, 500 - matches.length))
          .map((match) => ({
            ...match,
            staged: target.staged,
            query,
            matchCase,
          })),
      );
    }
  }
  return {
    matches,
    total,
    files: files.size,
    partial,
    paths: [...files],
    nextOffset: offset < entries.length ? offset : null,
  };
}

export function repoUnchangedScope(
  snapshot: RepoSearchSnapshot,
): UnchangedSearchScope | null {
  const headSha =
    snapshot.kind === "commit" ? snapshot.hash : snapshot.status.branch.oid;
  if (!headSha || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(headSha))
    return null;
  const excluded = new Set(
    snapshot.kind === "commit"
      ? snapshot.paths
      : snapshot.status.entries.flatMap(({ path, origPath }) =>
          origPath ? [path, origPath] : [path],
        ),
  );
  return {
    repoPath: snapshot.repoPath,
    number: 0,
    lens: "origin",
    headSha,
    excluded,
    provider: {
      list: () => gitListFilesAtCommit(snapshot.repoPath, headSha),
      // A working-tree result must describe the displayed file, not a stale checkout's HEAD.
      read: (path) =>
        gitFileBase64(
          snapshot.repoPath,
          snapshot.kind === "worktree" ? null : headSha,
          path,
          true,
        ),
    },
  };
}

export function worktreeEntry(
  snapshot: RepoSearchSnapshot,
  match: PrDiffSearchMatch,
): FileEntry | undefined {
  return snapshot.kind === "worktree"
    ? snapshot.status.entries.find((entry) => entry.path === match.path)
    : undefined;
}

/** Worktree bytes can change without porcelain status changing. Re-read both the
 * worktree identity and exact line before routing; a stale result never lands
 * on a different line or staged/unstaged side. */
export async function validateRepoSearchMatch(
  snapshot: RepoSearchSnapshot,
  match: PrDiffSearchMatch,
): Promise<boolean> {
  try {
    if (!match.query) return false;
    if (snapshot.kind === "worktree") {
      const status = await gitStatus(snapshot.repoPath);
      if (repoSearchKey({ ...snapshot, status }) !== repoSearchKey(snapshot))
        return false;
    }
    if (match.source === "unchanged") {
      if (worktreeEntry(snapshot, match)) return false;
      const blob = await gitFileBase64(
        snapshot.repoPath,
        snapshot.kind === "commit" ? snapshot.hash : null,
        match.path,
        true,
      );
      if (!blob?.base64 || blob.tooLarge || blob.mime) return false;
      const text = new TextDecoder("utf-8", { fatal: true }).decode(
        Uint8Array.from(atob(blob.base64), (ch) => ch.charCodeAt(0)),
      );
      const line = text.split("\n")[match.line - 1]?.replace(/\r$/, "");
      const pattern = literalSearchPattern(
        match.query,
        match.matchCase ?? false,
      );
      const found = pattern?.exec(line ?? "");
      return !!found && found.index + 1 === match.column;
    }
    const target = targets(snapshot).find(
      (target) => target.path === match.path && target.staged === match.staged,
    );
    if (!target) return false;
    const patch = await readPatch(snapshot, target);
    if (patch.isBinary || patch.isTruncated || patch.undecodable) return false;
    return searchPrDiffs(
      new Map([[target.path, patch.text]]),
      match.query,
      match.matchCase,
    ).matches.some(
      (item) =>
        item.side === match.side &&
        item.line === match.line &&
        item.column === match.column &&
        item.text === match.text,
    );
  } catch {
    return false;
  }
}
