import type { ExpectedGitLabComparison, RemoteLens } from "@/lib/git/types";
import { documentId, type MrDocument } from "@/lib/stores/work-documents";

type RevisionStamp = string;

/** Only a complete, self-consistent immutable GitLab comparison can carry a
 * selection across an affirmative close. Never interpret a head-only response
 * or an unverified path as a restore authority. */
export function closedReviewRevisionStamp(
  lens: RemoteLens,
  comparison: ExpectedGitLabComparison | undefined,
): RevisionStamp | null {
  const refs = comparison?.refs;
  const fullOid = (oid: string) => /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(oid);
  if (
    !comparison ||
    !refs ||
    !comparison.targetBranch ||
    !fullOid(comparison.headSha) ||
    !fullOid(refs.baseSha) ||
    !fullOid(refs.startSha) ||
    !fullOid(refs.headSha) ||
    comparison.headSha !== refs.headSha
  )
    return null;
  return JSON.stringify([
    lens,
    comparison.targetBranch,
    refs.baseSha,
    refs.startSha,
    refs.headSha,
  ]);
}

const selectionKey = (doc: MrDocument) =>
  JSON.stringify([documentId(doc), doc.repoPath]);

type PendingClosedSelection = Readonly<{
  key: string;
  path: string;
  revision: RevisionStamp;
}>;
const closedSelections = new Map<string, PendingClosedSelection>();
// Read-only pending state, scoped to the exact review and checkout. Expiry
// consumes only this exact object, never a later close of the same document.
export function peekClosedReviewSelection(doc: MrDocument) {
  return closedSelections.get(selectionKey(doc)) ?? null;
}
export function expireClosedReviewSelection(saved: PendingClosedSelection) {
  if (closedSelections.get(saved.key) !== saved) return false;
  closedSelections.delete(saved.key);
  return true;
}

/** Session-local only. Closing never creates or selects a main-window tab. */
export function rememberClosedReviewSelection(doc: MrDocument) {
  const key = selectionKey(doc);
  closedSelections.delete(key);
  if (doc.selectedPath && doc.selectedRevisionStamp)
    closedSelections.set(key, {
      key,
      path: doc.selectedPath,
      revision: doc.selectedRevisionStamp,
    });
}

export function forgetClosedReviewSelection(doc: MrDocument) {
  closedSelections.delete(selectionKey(doc));
}

/** Consume only after the explicitly reopened review has settled its own
 * comparison. A changed revision or missing path retires the old selection. */
export function takeClosedReviewSelection(
  doc: MrDocument,
  revision: RevisionStamp,
  changedPaths: ReadonlyArray<string>,
): string | null {
  const key = selectionKey(doc);
  const saved = closedSelections.get(key);
  closedSelections.delete(key);
  return saved?.revision === revision && changedPaths.includes(saved.path)
    ? saved.path
    : null;
}
