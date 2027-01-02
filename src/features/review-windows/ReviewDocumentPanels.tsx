import { useQueryClient } from "@tanstack/react-query";
import { memo, useEffect, useState } from "react";
import { RemotePrView } from "@/features/pulls/RemotePrView";
import { TabPanel } from "@/features/repository/TabPanel";
import { appDisplayName } from "@/lib/app-display-name";
import { MrDocumentDraftScope } from "@/lib/pulls/mr-document-drafts";
import { useUiStore } from "@/lib/stores/ui";
import { documentId, type MrDocument } from "@/lib/stores/work-documents";
import { ReviewScrollScope } from "./ReviewScrollScope";
import { retainReviewReads } from "./review-read-retention";

const APP_TITLE = import.meta.env.DEV
  ? `${appDisplayName} (Dev)`
  : appDisplayName;

export function ReviewDocumentPanels({
  focused,
  moving,
  titlebarHost,
  reviewChatHost,
}: {
  titlebarHost?: HTMLElement | null;
  reviewChatHost?: HTMLElement | null;
  focused: string | null;
  moving: string | null;
}) {
  const documents = useUiStore((s) => s.workDocuments.documents);
  return documents.map((doc) => {
    const id = documentId(doc);
    return (
      <ReviewDocumentPanel
        key={JSON.stringify([id, doc.repoPath])}
        doc={doc}
        id={id}
        active={focused === id}
        moving={moving === id}
        titlebarHost={focused === id && moving !== id ? titlebarHost : null}
        reviewChatHost={focused === id && moving !== id ? reviewChatHost : null}
      />
    );
  });
}

const ReviewDocumentPanel = memo(function ReviewDocumentPanel({
  active,
  moving,
  titlebarHost,
  reviewChatHost,
  id,
  doc,
}: {
  active: boolean;
  moving: boolean;
  titlebarHost?: HTMLElement | null;
  reviewChatHost?: HTMLElement | null;
  id: string;
  doc: MrDocument;
}) {
  const [visited, setVisited] = useState(active);
  if (!visited && active) setVisited(true);
  useRetainReviewReads(doc.repoPath, doc.number, visited || active);
  if (!visited && !active) return null;

  return (
    <TabPanel active={active}>
      <div
        id={active ? "work-mr-panel" : undefined}
        role="tabpanel"
        aria-labelledby={`work-tab-${encodeURIComponent(id)}`}
        inert={moving}
        className="flex min-h-0 min-w-0 flex-1 flex-col"
      >
        <ReviewScrollScope id={id}>
          <MrDocumentDraftScope id={id}>
            <RemotePrView
              repoPath={doc.repoPath}
              number={doc.number}
              windowTitleSuffix={APP_TITLE}
              retainedDocument
              retainedAttachmentHost={JSON.stringify([id, doc.repoPath])}
              titlebarHost={titlebarHost}
              reviewChatHost={reviewChatHost}
            />
          </MrDocumentDraftScope>
        </ReviewScrollScope>
      </div>
    </TabPanel>
  );
});

// A hidden Activity disconnects the active query observers; without this lease
// its core reads would expire while the tab was open. Disabled observers keep
// the successful data only, without polling or starting any request.
function useRetainReviewReads(
  repoPath: string,
  number: number,
  visited: boolean,
) {
  const client = useQueryClient();
  useEffect(() => {
    if (!visited) return;
    return retainReviewReads(client, repoPath, number);
  }, [client, number, repoPath, visited]);
}
