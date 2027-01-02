import { hasReviewDraftAttachments } from "@/lib/attachments/store";
import type { MrDocument } from "@/lib/stores/work-documents";

/** Closing a retained review remounts its attachment owner on reopen. Do not
 * let that new owner retire an unfinished image draft. Keep ordinary tab closes
 * synchronous and preserve the existing text-draft confirmation unchanged. */
export function confirmReviewAttachmentClose(
  doc: Pick<MrDocument, "repoPath" | "number">,
  blocked: () => void,
  confirm?: () => Promise<boolean>,
): boolean | Promise<boolean> {
  const allowed = () => {
    if (!hasReviewDraftAttachments(doc.repoPath, doc.number)) return true;
    blocked();
    return false;
  };
  if (!allowed()) return false;
  // A stage can land while the user is deciding whether to close a text draft.
  return confirm ? confirm().then((ok) => ok && allowed()) : true;
}
