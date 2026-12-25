import { literalSearchPattern } from "@/features/diff/text-search";
import {
  gitPrSnapshotFile,
  gitPrSnapshotFiles,
} from "@/lib/git/api/pr-snapshot";
import type { FileBytes } from "@/lib/git/api/workingtree";
import type { PathListingEntry, RemoteLens } from "@/lib/git/types";
import type { PrDiffSearchMatch } from "./pr-diff-search";

export interface UnchangedSearchScope {
  repoPath: string;
  number: number;
  headSha: string;
  lens: RemoteLens;
  excluded: ReadonlySet<string>;
  provider?: {
    list: () => Promise<PathListingEntry[]>;
    read: (path: string) => Promise<FileBytes | null>;
  };
}

export interface UnchangedSearchResult {
  matches: PrDiffSearchMatch[];
  total: number;
  files: number;
  nextOffset: number | null;
  partial: boolean;
}

const MAX_FILES = 1000;
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_BATCH_BYTES = 32 * MAX_FILE_BYTES;
const MAX_BATCH_MS = 45_000;
let reads = 0;
const waiters: (() => void)[] = [];

export async function withReadSlot<T>(
  signal: AbortSignal,
  read: () => Promise<T>,
) {
  if (signal.aborted) return undefined;
  if (reads >= 4) {
    await new Promise<void>((resolve) => waiters.push(resolve));
  } else {
    reads++;
  }
  try {
    if (signal.aborted) return undefined;
    return await read();
  } finally {
    // Transfer the reserved slot directly to the next waiter.
    const next = waiters.shift();
    if (next) next();
    else reads--;
  }
}

/** Bounded read-only search of the exact head, never the active checkout. */
export async function searchUnchangedFiles(
  scope: UnchangedSearchScope,
  query: string,
  matchCase: boolean,
  signal: AbortSignal,
  previous?: UnchangedSearchResult,
): Promise<UnchangedSearchResult> {
  const matches = [...(previous?.matches ?? [])];
  let total = previous?.total ?? 0;
  let files = previous?.files ?? 0;
  let partial = previous?.partial ?? false;
  const pattern = literalSearchPattern(query, matchCase);
  const result = (nextOffset: number | null) => ({
    matches,
    total,
    files,
    partial,
    nextOffset,
  });
  if (!pattern || signal.aborted) return result(null);
  let paths: Awaited<ReturnType<typeof gitPrSnapshotFiles>>;
  try {
    const listing = await withReadSlot(signal, () =>
      scope.provider
        ? scope.provider.list()
        : gitPrSnapshotFiles(
            scope.repoPath,
            scope.number,
            scope.headSha,
            scope.lens,
          ),
    );
    if (!listing) return result(null);
    paths = listing;
  } catch {
    partial = true;
    return result(null);
  }
  const unchanged = paths
    .filter(({ path }) => !scope.excluded.has(path))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const start = previous?.nextOffset ?? 0;
  const end = Math.min(start + MAX_FILES, unchanged.length);
  const deadline = Date.now() + MAX_BATCH_MS;
  let bytes = 0;
  let offset = start;
  while (
    offset < end &&
    !signal.aborted &&
    Date.now() < deadline &&
    bytes < MAX_BATCH_BYTES
  ) {
    const batch = unchanged.slice(offset, Math.min(offset + 4, end));
    const blobs = await Promise.all(
      batch.map(async (entry) => {
        if (entry.undecodable) return null;
        try {
          return await withReadSlot(signal, () =>
            scope.provider
              ? scope.provider.read(entry.path)
              : gitPrSnapshotFile(
                  scope.repoPath,
                  scope.headSha,
                  entry.path,
                  scope.lens,
                ),
          );
        } catch {
          return null;
        }
      }),
    );
    if (signal.aborted) break;
    for (const [i, blob] of blobs.entries()) {
      const entry = batch[i];
      if (
        !blob ||
        blob.tooLarge ||
        blob.base64 === null ||
        (blob.size ?? 0) > MAX_FILE_BYTES ||
        blob.base64.length > Math.ceil(MAX_FILE_BYTES / 3) * 4
      ) {
        partial = true;
        continue;
      }
      if (blob.mime) continue;
      let text: string;
      try {
        const decoded = Uint8Array.from(atob(blob.base64), (ch) =>
          ch.charCodeAt(0),
        );
        bytes += decoded.length;
        if (decoded.includes(0)) continue;
        text = new TextDecoder("utf-8", { fatal: true }).decode(decoded);
      } catch {
        partial = true;
        continue;
      }
      let matched = false;
      const lines = text.split("\n");
      for (const [line, raw] of lines.entries()) {
        const value = raw.replace(/\r$/, "");
        pattern.lastIndex = 0;
        const found = pattern.exec(value);
        if (!found) continue;
        matched = true;
        total++;
        if (matches.length < 500) {
          const from = Math.max(0, found.index - 60);
          const to = Math.min(
            value.length,
            Math.max(from + 220, found.index + found[0].length),
          );
          matches.push({
            path: entry.path,
            side: "new",
            source: "unchanged",
            ...(scope.provider ? { query, matchCase } : {}),
            line: line + 1,
            column: found.index + 1,
            text: `${from > 0 ? "…" : ""}${value.slice(from, to)}${to < value.length ? "…" : ""}`,
          });
        }
      }
      if (matched) files++;
    }
    offset += batch.length;
  }
  return result(offset < unchanged.length ? offset : null);
}
