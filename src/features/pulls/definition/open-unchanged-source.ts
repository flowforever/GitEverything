import { createContext, useCallback, useState } from "react";
import { FULL_OID_RE } from "@/lib/git/oid";
import { useUiStore } from "@/lib/stores/ui";
import type { ReviewDefinitionTarget } from "./review-definition-types";

export type DefinitionSourceTarget = ReviewDefinitionTarget & {
  repoPath: string;
  sha: string;
  text: string;
};

export type DefinitionLanding = DefinitionSourceTarget & { epoch: number };
export const DefinitionSourceOpenContext = createContext<{
  open: (target: DefinitionSourceTarget) => boolean;
  landing?: DefinitionLanding | null;
  consume?: (target: DefinitionLanding) => void;
} | null>(null);

// Only route to a persisted source file when the browser can show that exact
// snapshot. Index, parent and other incompatible snapshots stay in Peek.
export function canOpenDefinitionSource(
  side: "old" | "new",
  sha: string,
  revision: string | undefined,
) {
  return (
    side === "new" &&
    sha === revision &&
    (sha === "worktree" || FULL_OID_RE.test(sha))
  );
}

export function useDefinitionSourceOpening(
  select: (target: DefinitionSourceTarget) => boolean,
) {
  const [landing, setLanding] = useState<DefinitionLanding | null>(null);
  const consume = useCallback((target: DefinitionLanding) => {
    setLanding((previous) => (previous === target ? null : previous));
  }, []);
  return {
    landing,
    open(target: DefinitionSourceTarget) {
      if (!select(target)) return false;
      setLanding({
        ...target,
        epoch: useUiStore.getState().interactionEpoch,
      });
      return true;
    },
    consume,
  };
}
