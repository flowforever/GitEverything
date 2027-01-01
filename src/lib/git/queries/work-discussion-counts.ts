import { type QueryClient, useQueries, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { invoke } from "@/lib/tauri/invoke";
import { COLD_START_NO_GH } from "@/lib/test-mode";
import {
  type BitbucketDiscussionState,
  useBitbucketDiscussionState,
} from "../bitbucket-discussion-state";
import type {
  BitbucketDiscussionSource,
  ForgeProvider,
  MyWorkItem,
} from "../types";
import { GITHUB_WORK_KEY, useGitHubWorkAccounts } from "./github-work";
import { GITLAB_WORK_KEY, useGitLabWorkAccounts } from "./gitlab-work";

export const WORK_DISCUSSION_COUNT_KEYS = {
  github: [...GITHUB_WORK_KEY, "discussion-counts"],
  gitlab: [...GITLAB_WORK_KEY, "discussion-counts"],
} as const;
type Supported = keyof typeof WORK_DISCUSSION_COUNT_KEYS;
type Row = Pick<MyWorkItem, "isPullRequest" | "provider" | "url"> & {
  updatedAt?: string | null;
  bitbucketDiscussionSource?: BitbucketDiscussionSource | null;
};
type Account = {
  host: string;
  login: string | null;
  accountId?: string | null;
};
type Count = { url: string; count: number };

const BATCH_SIZE = 8;

function supported(provider: ForgeProvider): provider is Supported {
  return provider === "github" || provider === "gitlab";
}

/** Stable, provider/host/viewer-specific batches; one batch is enabled only
 * when at least one of its rows is displayed. Updating a row's provider
 * timestamp retires its old summary immediately (not stale placeholder data).
 * Unknown accounts and Bitbucket (no exact cheap thread summary) stay unknown. */
export function workDiscussionBatches(
  rows: readonly Row[],
  visible: ReadonlySet<string>,
  accounts: Record<Supported, readonly Account[]>,
) {
  const groups = new Map<
    string,
    {
      provider: Supported;
      host: string;
      login: string;
      accountId: string | null;
      rows: Map<string, string>;
    }
  >();
  for (const row of rows) {
    if (!row.isPullRequest || !supported(row.provider)) continue;
    let host: string;
    try {
      const parsed = new URL(row.url);
      if (
        !["http:", "https:"].includes(parsed.protocol) ||
        parsed.username ||
        parsed.password ||
        parsed.search ||
        parsed.hash
      )
        continue;
      host = parsed.host.toLowerCase();
    } catch {
      continue;
    }
    const account = accounts[row.provider].find(
      (a) => a.host.toLowerCase() === host && a.login,
    );
    if (!account?.login || (row.provider === "gitlab" && !account.accountId))
      continue;
    const accountId = account.accountId ?? null;
    const key = JSON.stringify([row.provider, host, account.login, accountId]);
    let group = groups.get(key);
    if (!group) {
      group = {
        provider: row.provider,
        host,
        login: account.login,
        accountId,
        rows: new Map(),
      };
      groups.set(key, group);
    }
    group.rows.set(row.url, row.updatedAt ?? "");
  }
  return [...groups.values()].flatMap(({ rows, ...scope }) => {
    const entries = [...rows].sort(([a], [b]) => a.localeCompare(b));
    return Array.from(
      { length: Math.ceil(entries.length / BATCH_SIZE) },
      (_, i) => {
        const batch = entries.slice(i * BATCH_SIZE, (i + 1) * BATCH_SIZE);
        const urls = batch.map(([url]) => url);
        return {
          ...scope,
          batch,
          urls,
          enabled: urls.some((url) => visible.has(url)),
        };
      },
    );
  });
}

const BB_COUNT_KEY = ["bb", "discussion-counts"] as const;
const UUID =
  /^\{[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\}$/i;
type CloudCountBatch = {
  viewerUuid: string;
  generation: string;
  revision: string;
  rows: { url: string; updatedOn: string }[];
};

/** Only the source's exact native account envelope and raw revision are
 * eligible. The normalized updatedAt sort field is deliberately ignored. */
export function bitbucketDiscussionBatch(
  rows: readonly Row[],
  visible: ReadonlySet<string>,
  state: BitbucketDiscussionState | null,
): CloudCountBatch | null {
  if (!state || state.busy) return null;
  let viewer: string | null = null;
  const byUrl = new Map<string, string | null>();
  for (const row of rows) {
    const source = row.bitbucketDiscussionSource;
    if (
      row.provider !== "bitbucket" ||
      !row.isPullRequest ||
      !visible.has(row.url) ||
      !source ||
      source.generation !== state.generation ||
      typeof source.viewerUuid !== "string" ||
      !UUID.test(source.viewerUuid) ||
      typeof source.updatedOn !== "string" ||
      source.updatedOn.length > 128 ||
      !Number.isFinite(Date.parse(source.updatedOn))
    )
      continue;
    try {
      const url = new URL(row.url);
      if (
        url.protocol !== "https:" ||
        url.host !== "bitbucket.org" ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        !/^\/[\w.-]+\/[\w.-]+\/pull-requests\/[1-9]\d*$/.test(url.pathname)
      )
        continue;
    } catch {
      continue;
    }
    if (viewer !== null && source.viewerUuid !== viewer) return null;
    viewer = source.viewerUuid;
    const old = byUrl.get(row.url);
    if (old === undefined) byUrl.set(row.url, source.updatedOn);
    else if (old !== source.updatedOn) byUrl.set(row.url, null);
  }
  const entries = [...byUrl]
    .filter((entry): entry is [string, string] => entry[1] !== null)
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(0, 200);
  if (!viewer || entries.length === 0) return null;
  return {
    viewerUuid: viewer,
    generation: state.generation,
    revision: state.revision,
    rows: entries.map(([url, updatedOn]) => ({ url, updatedOn })),
  };
}

type CloudCount = Count & { validForMs: number };
type TimedCloudCount = Count & { expiresAt: number };

export function qualifyBitbucketCounts(
  batch: CloudCountBatch,
  values: readonly CloudCount[],
  started: number,
): TimedCloudCount[] {
  const expected = new Set(batch.rows.map(({ url }) => url));
  const counts = new Map<string, TimedCloudCount | null>();
  for (const { url, count, validForMs } of values) {
    if (
      !expected.has(url) ||
      !Number.isSafeInteger(count) ||
      count < 0 ||
      !Number.isSafeInteger(validForMs) ||
      validForMs <= 0 ||
      validForMs > 30_000
    )
      continue;
    if (counts.has(url)) counts.set(url, null);
    else counts.set(url, { url, count, expiresAt: started + validForMs });
  }
  return [...counts.values()].filter(
    (value): value is TimedCloudCount => value !== null,
  );
}

function useBitbucketCounts(
  rows: readonly Row[],
  visible: ReadonlySet<string>,
) {
  const state = useBitbucketDiscussionState(
    !COLD_START_NO_GH && rows.some((row) => !!row.bitbucketDiscussionSource),
  );
  const batch = bitbucketDiscussionBatch(rows, visible, state);
  const result = useQuery({
    queryKey: [...BB_COUNT_KEY, batch] as const,
    queryFn: async () => {
      if (!batch) return [];
      const started = performance.now();
      const values = await invoke<CloudCount[]>(
        "forge_bb_cached_discussion_counts",
        batch,
      );
      return qualifyBitbucketCounts(batch, values, started);
    },
    enabled: batch !== null,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const [, tick] = useState(0);
  const now = performance.now();
  const valid =
    batch && !result.isError && !result.isPlaceholderData && !result.isFetching
      ? (result.data ?? []).filter((count) => count.expiresAt > now)
      : [];
  const expires = valid.reduce(
    (end, count) => Math.min(end, count.expiresAt),
    Infinity,
  );
  useEffect(() => {
    if (!Number.isFinite(expires)) return;
    const timer = setTimeout(
      () => tick((value) => value + 1),
      Math.max(0, expires - performance.now()) + 1,
    );
    return () => clearTimeout(timer);
  }, [expires]);
  return valid.map(({ url, count }) => [url, count] as const);
}

export function useWorkDiscussionCounts(
  rows: readonly Row[],
  visible: ReadonlySet<string>,
) {
  const cloud = useBitbucketCounts(rows, visible);
  const github = useGitHubWorkAccounts(
    !COLD_START_NO_GH &&
      rows.some((row) => row.isPullRequest && row.provider === "github"),
  );
  const gitlab = useGitLabWorkAccounts(
    !COLD_START_NO_GH &&
      rows.some((row) => row.isPullRequest && row.provider === "gitlab"),
  );
  const batches = workDiscussionBatches(rows, visible, {
    github: github.isError ? [] : (github.data ?? []),
    gitlab: gitlab.isError ? [] : (gitlab.data ?? []),
  });
  const queries = useQueries({
    queries: batches.map(
      ({ provider, host, login, accountId, batch, urls, enabled }) => ({
        queryKey: [
          ...WORK_DISCUSSION_COUNT_KEYS[provider],
          host,
          login,
          accountId,
          batch,
        ],
        queryFn: () =>
          invoke<Count[]>("forge_work_discussion_counts", {
            provider,
            host,
            login,
            accountId,
            urls,
          }),
        staleTime: 60_000,
        retry: false,
        enabled: enabled && !COLD_START_NO_GH,
      }),
    ),
  });
  return new Map([
    ...cloud,
    ...queries.flatMap((query, i) =>
      query.isError || query.isPlaceholderData || !Array.isArray(query.data)
        ? []
        : query.data
            .filter(
              ({ url, count }) =>
                batches[i].urls.includes(url) &&
                Number.isSafeInteger(count) &&
                count >= 0,
            )
            .map(({ url, count }) => [url, count] as const),
    ),
  ]);
}

export function refreshWorkDiscussionCounts(
  client: QueryClient,
  urls: ReadonlySet<string>,
) {
  // State events also invalidate receipts on Detail publication/mutation; a
  // deliberate list refresh must not keep a previous verification in flight.
  if ([...urls].some((url) => url.startsWith("https://bitbucket.org/"))) {
    void client
      .cancelQueries({ queryKey: BB_COUNT_KEY })
      .then(() => client.invalidateQueries({ queryKey: BB_COUNT_KEY }))
      .catch(() => undefined);
  }
  for (const prefix of Object.values(WORK_DISCUSSION_COUNT_KEYS)) {
    const matches = {
      queryKey: prefix,
      predicate: ({ queryKey }: { queryKey: readonly unknown[] }) => {
        const batch = queryKey[prefix.length + 3];
        return (
          Array.isArray(batch) &&
          batch.some((entry) => Array.isArray(entry) && urls.has(entry[0]))
        );
      },
    };
    // A prior read could otherwise land and stamp its pre-refresh result fresh.
    void client
      .cancelQueries(matches)
      .then(() => client.invalidateQueries(matches))
      .catch(() => undefined);
  }
}
