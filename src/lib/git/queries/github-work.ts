import { queryOptions, useQueries, useQuery } from "@tanstack/react-query";
import { COLD_START_NO_GH } from "@/lib/test-mode";
import {
  githubWorkAccounts,
  githubWorkItems,
  type PersonalWorkScope,
  type WorkAccount,
} from "../api/work-paging";
import type { MrListStatus } from "../types/gitlab-work";

export const GITHUB_WORK_KEY = ["github-work"] as const;
export function useGitHubWorkAccounts(enabled: boolean) {
  return useQuery({
    queryKey: [...GITHUB_WORK_KEY, "accounts"],
    queryFn: COLD_START_NO_GH
      ? () => Promise.resolve([] as WorkAccount[])
      : githubWorkAccounts,
    enabled,
    staleTime: 60_000,
    retry: false,
  });
}

export function githubWorkItemsOptions(
  accounts: readonly WorkAccount[],
  scope: PersonalWorkScope,
  status: MrListStatus,
) {
  const identities = [...accounts].sort((a, b) => a.host.localeCompare(b.host));
  return queryOptions({
    queryKey: [...GITHUB_WORK_KEY, "items", identities, scope, status],
    queryFn: () => githubWorkItems(identities, scope, status),
    staleTime: 60_000,
    retry: false,
  });
}
export function useGitHubWorkItems(
  accounts: readonly WorkAccount[],
  scope: PersonalWorkScope,
  status: MrListStatus,
  enabled: boolean,
) {
  return useQuery({
    ...githubWorkItemsOptions(accounts, scope, status),
    enabled: enabled && accounts.length > 0,
  });
}
export function useGitHubWorkBackground(enabled: boolean) {
  const accounts = useGitHubWorkAccounts(enabled);
  useQueries({
    queries: (["open", "merged"] as const).map((status) => ({
      ...githubWorkItemsOptions(accounts.data ?? [], "mine", status),
      enabled: enabled && (accounts.data?.length ?? 0) > 0,
    })),
  });
}
