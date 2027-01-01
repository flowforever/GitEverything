import type {
  AutoMergeChange,
  AutoMergeState,
  AutoMergeTarget,
} from "@/lib/git/types/auto-merge";

/** A target and exact provider snapshot, captured when a user explicitly opens
 * the confirmation, not reconstructed from whatever PR is visible later. */
export function autoMergeChange(
  target: AutoMergeTarget,
  state: AutoMergeState,
  headSha: string | undefined,
  enable: boolean,
  strategy = "",
  deleteBranch = false,
): AutoMergeChange | undefined {
  if (
    target.url !== state.url ||
    target.viewer.toLowerCase() !== state.viewer.toLowerCase() ||
    state.state !== "OPEN" ||
    !headSha ||
    !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(headSha) ||
    headSha !== state.headSha ||
    (enable
      ? !state.canEnable || state.enabled
      : !state.canDisable || !state.enabled) ||
    (enable &&
      ![
        "merge",
        "squash",
        ...(target.provider === "github" ? ["rebase"] : []),
      ].includes(strategy))
  ) {
    return undefined;
  }
  return {
    target,
    enable,
    strategy,
    deleteBranch: enable && target.provider === "gitlab" && deleteBranch,
    headSha,
    requestKey: state.requestKey,
  };
}

export function sameAutoMergeTarget(a: AutoMergeTarget, b?: AutoMergeTarget) {
  return (
    !!b &&
    a.provider === b.provider &&
    a.lens === b.lens &&
    a.number === b.number &&
    a.url === b.url &&
    a.viewer === b.viewer
  );
}
