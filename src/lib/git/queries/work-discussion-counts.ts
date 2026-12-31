import { type QueryClient, useQueries } from "@tanstack/react-query";
import { invoke } from "@/lib/tauri/invoke";
import { COLD_START_NO_GH } from "@/lib/test-mode";
import type { ForgeProvider, MyWorkItem } from "../types";
import { GITHUB_WORK_KEY, useGitHubWorkAccounts } from "./github-work";
import { GITLAB_WORK_KEY, useGitLabWorkAccounts } from "./gitlab-work";

export const WORK_DISCUSSION_COUNT_KEYS = {
  github: [...GITHUB_WORK_KEY, "discussion-counts"],
  gitlab: [...GITLAB_WORK_KEY, "discussion-counts"],
} as const;
type Supported = keyof typeof WORK_DISCUSSION_COUNT_KEYS;
type Row = Pick<MyWorkItem, "isPullRequest" | "provider" | "url"> & {
  updatedAt?: string | null;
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

export function useWorkDiscussionCounts(
  rows: readonly Row[],
  visible: ReadonlySet<string>,
) {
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
  return new Map(
    queries.flatMap((query, i) =>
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
  );
}

export function refreshWorkDiscussionCounts(
  client: QueryClient,
  urls: ReadonlySet<string>,
) {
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
