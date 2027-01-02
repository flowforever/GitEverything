import { useEffect, useState } from "react";
import { useCommitAssociationMainHandoff } from "./CommitAssociationLinks";
import {
  DIFF_HISTORY_EVENT,
  type DiffHistoryRequest,
  validatedHistoryRequest,
} from "./diff-history-request";
import { FileHistoryDialog } from "./FileHistoryDialog";

/** One host per main or detached document; local-only exact request. */
export function DiffHistoryHost() {
  useCommitAssociationMainHandoff();
  const [request, setRequest] = useState<DiffHistoryRequest | null>(null);
  useEffect(() => {
    function receive(event: Event) {
      if (!(event instanceof CustomEvent)) return;
      const next = validatedHistoryRequest(event.detail);
      if (next) setRequest(next);
    }
    window.addEventListener(DIFF_HISTORY_EVENT, receive);
    return () => window.removeEventListener(DIFF_HISTORY_EVENT, receive);
  }, []);
  return request ? (
    <FileHistoryDialog
      {...request}
      open
      onOpenChange={(open) => {
        if (!open) setRequest(null);
      }}
    />
  ) : null;
}
