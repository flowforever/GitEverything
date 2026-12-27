import { gitLocalReviewDiff } from "@/lib/git/api";
import type { LocalReviewComparison } from "@/lib/git/types";
import type { ReviewContext } from "@/lib/stores/reviews";

const fullOid = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
export const validLocalReviewComparison = (
  value: LocalReviewComparison | undefined,
): value is LocalReviewComparison =>
  !!value &&
  fullOid.test(value.baseSha) &&
  fullOid.test(value.headSha) &&
  Array.isArray(value.ahead);

/** Both immutable branch tips are relevant even if the head did not move.
 * A base update invalidates a draft just as much as a new head. */
export function localReviewComparisonKey(pins: LocalReviewComparison): string {
  return JSON.stringify(["local", pins.baseSha, pins.headSha]);
}

export function localReviewContext({
  repoPath,
  base,
  head,
  title,
  body,
  pins,
  isCurrent,
}: {
  repoPath: string;
  base: string;
  head: string;
  title: string;
  body: string;
  pins: LocalReviewComparison | undefined;
  isCurrent: (pins: LocalReviewComparison) => boolean;
}): ReviewContext {
  const exact = validLocalReviewComparison(pins) ? pins : undefined;
  const changed = () =>
    new Error(
      "Local review comparison changed; refresh and choose the prompt again.",
    );
  return {
    title,
    body,
    repoPath,
    lens: "origin",
    commitSubjects: exact?.ahead.map((c) => c.subject) ?? [],
    headSha: exact?.headSha,
    comparisonKey: exact && localReviewComparisonKey(exact),
    loadDiff: async () => {
      if (!exact || !isCurrent(exact)) throw changed();
      const result = await gitLocalReviewDiff(
        repoPath,
        base,
        head,
        exact.baseSha,
        exact.headSha,
        200000,
      );
      // A late result for another selected local PR/repository or refreshed
      // branch pair may not proceed to the existing host provider.
      if (!isCurrent(exact)) throw changed();
      return {
        text: result.text,
        truncated: result.truncated,
        files: result.files,
      };
    },
  };
}
