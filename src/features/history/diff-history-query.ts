import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type {
  CommitDetails,
  DiffStatEntry,
  FileDiff,
  FileLogEntry,
} from "@/lib/git/types";
import { invoke } from "@/lib/tauri/invoke";
import {
  type DiffHistoryRequest,
  historyOid,
  historyPath,
} from "./diff-history-request";

const PAGE = 50;
const MAX_SKIP = 500;
type HistoryPage = {
  repoPath: string;
  path: string;
  revision: string;
  kind: "file" | "folder";
  entries: FileLogEntry[];
  hasMore: boolean;
  partial: boolean;
};
export function decodeHistoryPage(
  value: unknown,
  request: DiffHistoryRequest,
): HistoryPage {
  if (!value || typeof value !== "object")
    throw Error("History response unavailable.");
  const p = value as Partial<HistoryPage>;
  if (
    p.repoPath !== request.repoPath ||
    p.path !== request.path ||
    p.revision !== request.revision ||
    p.kind !== request.kind ||
    typeof p.hasMore !== "boolean" ||
    typeof p.partial !== "boolean" ||
    !Array.isArray(p.entries) ||
    p.entries.length > PAGE ||
    (p.hasMore && p.entries.length !== PAGE) ||
    !p.entries.every(
      (x) =>
        x &&
        historyOid(x.hash) &&
        historyPath(x.path) &&
        (request.kind === "file" || x.path === request.path) &&
        typeof x.subject === "string" &&
        typeof x.author === "string" &&
        typeof x.authorEmail === "string" &&
        typeof x.date === "string",
    )
  )
    throw Error("Exact history response changed.");
  return p as HistoryPage;
}
export function useDiffPathHistory(request: DiffHistoryRequest | null) {
  return useInfiniteQuery({
    queryKey: [
      "repo",
      request?.repoPath ?? "",
      "diff-path-history",
      request?.path,
      request?.revision,
      request?.kind,
    ],
    queryFn: async ({ pageParam }) => {
      if (!request || pageParam > MAX_SKIP)
        throw Error("History scope unavailable.");
      const { repoPath, path, revision, kind } = request;
      return decodeHistoryPage(
        await invoke<unknown>("git_diff_path_history", {
          repoPath,
          path,
          revision,
          kind,
          limit: PAGE,
          skip: pageParam,
        }),
        request,
      );
    },
    enabled: request !== null,
    networkMode: "always",
    initialPageParam: 0,
    retry: false,
    getNextPageParam: (last, pages) => {
      const skip = pages.reduce((sum, p) => sum + p.entries.length, 0);
      return last.hasMore && skip <= MAX_SKIP ? skip : undefined;
    },
  });
}

export function useDiffCommitDetails(repoPath: string, hash: string) {
  return useQuery({
    queryKey: ["repo", repoPath, "diff-commit-details", hash],
    queryFn: async () => {
      const value = await invoke<unknown>("git_diff_commit_details", {
        repoPath,
        hash,
      });
      if (!value || typeof value !== "object")
        throw Error("Commit details unavailable.");
      const x = value as Partial<CommitDetails> & {
        repoPath?: unknown;
        parents?: unknown;
      };
      if (
        x.repoPath !== repoPath ||
        x.hash !== hash ||
        typeof x.subject !== "string" ||
        typeof x.body !== "string" ||
        typeof x.author !== "string" ||
        typeof x.authorEmail !== "string" ||
        typeof x.date !== "string" ||
        typeof x.committerDate !== "string" ||
        !Array.isArray(x.parents) ||
        x.parents.length > 256 ||
        !x.parents.every(historyOid)
      )
        throw Error("Exact commit details identity changed.");
      return x as CommitDetails & { parents: string[] };
    },
    enabled: historyOid(hash),
    retry: false,
    networkMode: "always",
  });
}

export function useDiffCommitFiles(
  repoPath: string,
  hash: string,
  path: string,
  kind: "file" | "folder",
) {
  return useQuery({
    queryKey: ["repo", repoPath, "diff-commit-files", hash, path, kind],
    queryFn: async () => {
      const value = await invoke<unknown>("git_diff_commit_files", {
        repoPath,
        hash,
        path,
        kind,
      });
      if (!value || typeof value !== "object")
        throw Error("Scoped changed files unavailable.");
      const x = value as {
        repoPath?: unknown;
        hash?: unknown;
        path?: unknown;
        kind?: unknown;
        entries?: unknown;
        partial?: unknown;
      };
      if (
        x.repoPath !== repoPath ||
        x.hash !== hash ||
        x.path !== path ||
        x.kind !== kind ||
        typeof x.partial !== "boolean" ||
        !Array.isArray(x.entries) ||
        x.entries.length > 1000 ||
        !x.entries.every(
          (v) =>
            v &&
            historyPath(v.path) &&
            (v.path === path ||
              (kind === "folder" && v.path.startsWith(path + "/"))) &&
            Number.isFinite(v.added) &&
            v.added >= 0 &&
            Number.isFinite(v.deleted) &&
            v.deleted >= 0 &&
            typeof v.isBinary === "boolean",
        )
      )
        throw Error("Scoped changed file identity changed.");
      return { entries: x.entries as DiffStatEntry[], partial: x.partial };
    },
    enabled: historyOid(hash) && historyPath(path),
    retry: false,
    networkMode: "always",
  });
}
export function useDiffHistoryFileDiff(
  repoPath: string,
  hash: string,
  path: string,
) {
  return useQuery({
    queryKey: ["repo", repoPath, "diff-history-file-diff", hash, path],
    queryFn: async () => {
      const value = await invoke<unknown>("git_diff_history_file_diff", {
        repoPath,
        hash,
        path,
      });
      if (!value || typeof value !== "object")
        throw Error("Exact local diff unavailable.");
      const x = value as {
        repoPath?: unknown;
        hash?: unknown;
        path?: unknown;
        diff?: Partial<FileDiff>;
      };
      const d = x.diff;
      if (
        x.repoPath !== repoPath ||
        x.hash !== hash ||
        x.path !== path ||
        !d ||
        d.filePath !== path ||
        typeof d.text !== "string" ||
        d.text.length > 4 * 1024 * 1024 ||
        typeof d.isBinary !== "boolean" ||
        typeof d.isTruncated !== "boolean" ||
        (d.oldPath !== undefined && !historyPath(d.oldPath))
      )
        throw Error("Exact local diff identity changed.");
      return d as FileDiff;
    },
    enabled: historyOid(hash) && historyPath(path),
    retry: false,
    networkMode: "always",
  });
}
