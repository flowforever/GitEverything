import { create } from "zustand";
import type { PrDiffSearchMatch } from "@/features/pulls/pr-diff-search";
import {
  type RepoSearchSnapshot,
  repoSearchKey,
} from "@/features/repository/repo-keyword-search";
import { useUiStore } from "@/lib/stores/ui";

type Request = { key: string; match: PrDiffSearchMatch; epoch: number };
export const useGlobalDiffLanding = create<{ pending: Request | null }>(() => ({
  pending: null,
}));
export function consumeGlobalDiffLanding(request: Request) {
  if (useGlobalDiffLanding.getState().pending === request)
    useGlobalDiffLanding.setState({ pending: null });
}
export function requestGlobalDiffLanding(
  snapshot: RepoSearchSnapshot,
  match: PrDiffSearchMatch,
) {
  const request = {
    key: repoSearchKey(snapshot),
    match,
    epoch: useUiStore.getState().interactionEpoch,
  };
  useGlobalDiffLanding.setState({ pending: request });
  window.setTimeout(() => consumeGlobalDiffLanding(request), 5000);
}
