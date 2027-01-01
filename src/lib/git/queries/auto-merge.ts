import { useQuery } from "@tanstack/react-query";
import { invoke } from "@/lib/tauri/invoke";
import type {
  AutoMergeChange,
  AutoMergeState,
  AutoMergeTarget,
} from "../types/auto-merge";
import { useRepoMutation } from "./internal";
import { prWriteKey } from "./pr-writes";

export function usePrAutoMergeState(repo: string, target?: AutoMergeTarget) {
  return useQuery({
    queryKey: [
      "repo",
      repo,
      "pr",
      target?.lens,
      target?.number,
      "auto-merge",
      target?.provider,
      target?.url,
      target?.viewer,
    ],
    enabled: !!target,
    queryFn: () =>
      invoke<AutoMergeState>("forge_pr_auto_merge_state", {
        repoPath: repo,
        target,
      }),
    staleTime: 5_000,
    retry: false,
    refetchInterval: (query) => (query.state.data?.enabled ? 8_000 : 30_000),
    refetchIntervalInBackground: false,
  });
}

export function useSetPrAutoMerge(repo: string, enable: boolean) {
  return useRepoMutation(
    repo,
    (args: {
      number: number;
      lens: AutoMergeTarget["lens"];
      change: AutoMergeChange;
    }) =>
      invoke<AutoMergeState>("forge_pr_set_auto_merge", {
        repoPath: repo,
        change: args.change,
      }),
    {
      identity: prWriteKey(
        enable ? "gl-arm-auto-merge" : "gl-cancel-auto-merge",
        repo,
      ),
    },
  );
}
