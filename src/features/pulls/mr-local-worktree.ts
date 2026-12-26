import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { workRepoOriginMatches } from "@/features/mywork/work-repo-checkout";
import { recordDiagnostic } from "@/lib/diagnostics";
import { gitStatus, repoOriginPath, validateRepo } from "@/lib/git/api";
import { FULL_OID_RE } from "@/lib/git/oid";
import { repoKeys } from "@/lib/git/queries/core";
import type { ForgeProvider, PrDetails, RepoStatus } from "@/lib/git/types";
import { listUserWorktrees, type UserWorktree } from "@/lib/git/worktree";
import { isBareMainRow, sameCheckout } from "@/lib/git/worktree-default-path";
import { repositoryDocumentId } from "@/lib/stores/work-documents";

export interface MrSourceIdentity {
  provider: ForgeProvider;
  host: string;
  repoFullName: string;
  url: string;
  branch: string;
}

export function mrSourceIdentity(
  provider: ForgeProvider | null | undefined,
  pr: Pick<PrDetails, "url" | "headRepositoryPath" | "headRefName"> | undefined,
): MrSourceIdentity | null {
  if (!provider || !pr?.headRepositoryPath || !pr.headRefName) return null;
  const segments = pr.headRepositoryPath.split("/");
  if (
    segments.length < 2 ||
    segments.some(
      (segment) =>
        !segment ||
        segment === "." ||
        segment === ".." ||
        /[\\\0]/.test(segment),
    )
  )
    return null;
  try {
    const url = new URL(pr.url);
    if (!["http:", "https:"].includes(url.protocol) || !url.hostname)
      return null;
    return {
      provider,
      host: url.hostname,
      repoFullName: pr.headRepositoryPath,
      // Origin matching checks the authority, including nonstandard web ports.
      url: url.origin,
      branch: pr.headRefName,
    };
  } catch {
    return null;
  }
}

export type MrLocalAssociation =
  | { kind: "matched"; path: string }
  | { kind: "missing" | "ambiguous" | "unavailable" };

export interface MrLocalWorktree {
  path: string;
  branch: string;
  status: RepoStatus;
  source: MrSourceIdentity;
}

export interface MrLocalReads {
  origin: typeof repoOriginPath;
  validate: typeof validateRepo;
  list: (path: string) => Promise<UserWorktree[]>;
  status: typeof gitStatus;
}

const reads: MrLocalReads = {
  origin: repoOriginPath,
  validate: validateRepo,
  list: (path) => listUserWorktrees(path, { prune: false }),
  status: gitStatus,
};

function uniquePaths(paths: readonly string[]) {
  return paths.filter(
    (path, index) =>
      path && paths.findIndex((other) => sameCheckout(path, other)) === index,
  );
}

/** Read the exact checkout, re-proving its remote identity and branch before a
 * local status may be displayed. Deleted directories and branch switches never
 * retain a stale match. This is read-only; no prune, fetch or checkout. */
export async function readMrLocalStatus(
  source: MrSourceIdentity,
  path: string,
  api = reads,
): Promise<RepoStatus | null> {
  const info = await api.validate(path);
  if (
    repositoryDocumentId({ repoPath: info.root }) !==
    repositoryDocumentId({ repoPath: path })
  )
    return null;
  if (!workRepoOriginMatches(source, await api.origin(path))) return null;
  const listed = await api.list(path);
  if (
    !listed.some(
      (row) =>
        sameCheckout(row.path, path) &&
        !row.isMain &&
        !row.isDetached &&
        row.branch === source.branch,
    )
  )
    return null;
  const status = await api.status(path);
  if (
    status.branch.detached ||
    status.branch.name !== source.branch ||
    !status.branch.oid ||
    !FULL_OID_RE.test(status.branch.oid) ||
    // An explicitly different tracking route is not the source branch. Do not
    // guess from a same-name branch created for a fork on another remote.
    (status.branch.upstreamRemote &&
      status.branch.upstreamRemote !== "origin") ||
    (status.branch.upstreamBranch &&
      status.branch.upstreamBranch !== source.branch)
  )
    return null;
  return status;
}

/** Only inspect the supplied known checkouts. Bound concurrent live reads and
 * deduplicate worktree paths across aliases; a branch checked out in two clones
 * is ambiguous and never picked by sort order. Main checkouts are not linked
 * worktrees, even when their current branch happens to match. */
export async function findMrLocalWorktree(
  source: MrSourceIdentity,
  paths: readonly string[],
  signal?: AbortSignal,
  api = reads,
): Promise<MrLocalAssociation> {
  const roots = uniquePaths(paths);
  const rows: string[] = [];
  let listFailed = false;
  for (let offset = 0; offset < roots.length; offset += 3) {
    signal?.throwIfAborted();
    await Promise.all(
      roots.slice(offset, offset + 3).map(async (root) => {
        let origin: Awaited<ReturnType<typeof repoOriginPath>>;
        try {
          origin = await api.origin(root);
        } catch {
          return;
        }
        if (!workRepoOriginMatches(source, origin)) return;
        try {
          const listed = await api.list(root);
          if (signal?.aborted) return;
          for (const row of listed)
            if (
              !row.isMain &&
              !isBareMainRow(row) &&
              !row.isDetached &&
              row.branch === source.branch
            )
              rows.push(row.path);
        } catch {
          listFailed = true;
        }
      }),
    );
  }
  signal?.throwIfAborted();
  const matches: string[] = [];
  for (const path of uniquePaths(rows)) {
    signal?.throwIfAborted();
    try {
      if (await readMrLocalStatus(source, path, api)) matches.push(path);
    } catch {
      listFailed = true;
    }
    if (matches.length > 1) return { kind: "ambiguous" };
  }
  signal?.throwIfAborted();
  if (listFailed) return { kind: "unavailable" };
  return matches[0]
    ? { kind: "matched", path: matches[0] }
    : { kind: "missing" };
}

function useAssociationDiagnostic(
  scope: string,
  enabled: boolean,
  outcome?: MrLocalAssociation["kind"],
) {
  const last = useRef({ scope: "", outcome: "" });
  useEffect(() => {
    if (!enabled) return;
    if (last.current.scope !== scope) {
      last.current = { scope, outcome: "" };
      recordDiagnostic("mr_local_association_started");
    }
    if (!outcome || outcome === last.current.outcome) return;
    last.current.outcome = outcome;
    recordDiagnostic(
      outcome === "matched"
        ? "mr_local_association_matched"
        : outcome === "ambiguous"
          ? "mr_local_association_ambiguous"
          : outcome === "missing"
            ? "mr_local_association_missing"
            : "mr_local_association_unavailable",
    );
  }, [scope, enabled, outcome]);
}

/** Discovery is scoped to the live MR's exact source and known registered
 * checkouts. Local status refreshes while the MR is visible, even without a
 * network connection. No stale data from another source/revision is retained. */
export function useMrLocalWorktree({
  provider,
  pr,
  paths,
  enabled,
  scope,
}: {
  provider: ForgeProvider | null | undefined;
  pr: PrDetails | undefined;
  paths: readonly string[];
  enabled: boolean;
  scope: string;
}): MrLocalWorktree | null {
  const source = mrSourceIdentity(provider, pr);
  const roots = uniquePaths(paths);
  const key = JSON.stringify([scope, source, roots]);
  const active = enabled && source !== null;
  const association = useQuery({
    queryKey: ["mr-local-worktree", key],
    queryFn: ({ signal }) =>
      source
        ? findMrLocalWorktree(source, roots, signal)
        : Promise.resolve({ kind: "missing" } as const),
    enabled: active,
    networkMode: "always",
    retry: false,
    refetchInterval: active ? 30_000 : false,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: "always",
    refetchOnMount: "always",
  });
  const path =
    active && !association.isError && association.data?.kind === "matched"
      ? association.data.path
      : null;
  const local = useQuery({
    queryKey: [...repoKeys.status(path ?? ""), "mr-local", key],
    queryFn: () =>
      source && path ? readMrLocalStatus(source, path) : Promise.resolve(null),
    enabled: active && path !== null,
    networkMode: "always",
    retry: false,
    refetchInterval: active && path !== null ? 5_000 : false,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: "always",
    refetchOnMount: "always",
  });
  const status = path && !local.isError && local.data ? local.data : null;
  const outcome = !active
    ? undefined
    : association.isError
      ? "unavailable"
      : association.data?.kind === "matched"
        ? local.isError
          ? "unavailable"
          : local.isSuccess
            ? status
              ? "matched"
              : "missing"
            : undefined
        : association.data?.kind;
  useAssociationDiagnostic(key, active, outcome);
  return path && source && status
    ? { path, branch: source.branch, status, source }
    : null;
}
