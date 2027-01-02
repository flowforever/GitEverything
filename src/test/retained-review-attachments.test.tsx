import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { TabPanel } from "@/features/repository/TabPanel";
import { ReviewDocumentPanels } from "@/features/review-windows/ReviewDocumentPanels";
import { attachmentDiscard, attachmentStage } from "@/lib/attachments/api";
import {
  draftEntry,
  draftKeyFor,
  endDraftAttachments,
  hasReviewDraftAttachments,
  stageAttachment,
} from "@/lib/attachments/store";
import { useAttachmentOwner } from "@/lib/attachments/use-draft-attachments";
import { documentId, type MrDocument } from "@/lib/stores/work-documents";

const state = vi.hoisted(() => ({
  documents: [701, 702].map(
    (number): MrDocument => ({
      host: "git.example.test",
      repoFullName: "demo/repo",
      number,
      title: `Review ${number}`,
      repoPath: "/synthetic/attachments",
      repoName: "repo",
    }),
  ),
  owners: new Map<string, object>(),
  effects: [] as string[],
}));

vi.mock("@/lib/stores/ui", () => ({
  useUiStore: (
    select: (v: { workDocuments: { documents: MrDocument[] } }) => unknown,
  ) => select({ workDocuments: { documents: state.documents } }),
}));
vi.mock("@/features/review-windows/bridge", () => ({
  getReviewScroll: () => ({}),
  saveReviewScroll: () => undefined,
}));
vi.mock("@/lib/attachments/api", () => ({
  attachmentStage: vi.fn(),
  attachmentDiscard: vi.fn(async () => undefined),
}));
// Only external/error plumbing, not the ownership or attachment transitions.
vi.mock("@/lib/error-summary", () => ({ appErrorDetail: String }));
vi.mock("@/lib/hosted-images/queries", () => ({ seedHostedImage: vi.fn() }));
vi.mock("@/lib/tauri/invoke", () => ({
  isAppError: () => false,
  errorMessage: String,
}));

function OwnerProbe({ number, host }: { number: number; host?: string }) {
  const comment = useAttachmentOwner("pr-comment", true, host);
  const edit = useAttachmentOwner("pr-edit", true, host);
  useEffect(() => {
    state.owners.set(`${number}:pr-comment`, comment);
    state.owners.set(`${number}:pr-edit`, edit);
    state.effects.push(`connect:${number}`);
    return () => {
      state.effects.push(`disconnect:${number}`);
    };
  }, [number, comment, edit]);
  return null;
}

vi.mock("@/features/pulls/RemotePrView", () => ({
  // Exercise the actual shared host prop with the same two owner hooks as the
  // production RemotePrView; only its provider/editor children are substituted.
  RemotePrView: ({
    number,
    retainedAttachmentHost,
  }: {
    number: number;
    retainedAttachmentHost?: string;
  }) => <OwnerProbe number={number} host={retainedAttachmentHost} />,
}));

const surfaces = ["pr-comment", "pr-edit"] as const;
const keyFor = (number: number, surface: (typeof surfaces)[number]) =>
  draftKeyFor(surface, `/synthetic/attachments#origin#${number}`);
const keys: string[] = [];
async function stage(number: number, surface: (typeof surfaces)[number]) {
  const key = keyFor(number, surface);
  const owner = state.owners.get(`${number}:${surface}`);
  if (!owner) throw Error("missing live review owner");
  keys.push(key);
  await act(async () => {
    expect(
      await stageAttachment({
        draftKey: key,
        owner,
        file: new File([new Uint8Array([1, 2])], "x.png", {
          type: "image/png",
        }),
        source: "paste",
        blockedReason: null,
      }),
    ).not.toBeNull();
  });
}

afterEach(() => {
  cleanup();
  for (const key of keys.splice(0)) endDraftAttachments(key);
  state.owners.clear();
  state.effects.length = 0;
  vi.restoreAllMocks();
});

it("keeps both staged review-image owners across retained MR Activity switches, including a legacy unscoped owner", async () => {
  let seq = 0;
  vi.mocked(attachmentStage).mockImplementation(async (session) => ({
    session: session ?? (++seq).toString(16).padStart(32, "0"),
    name: "image-1.png",
    mime: "image/png",
    size: 2,
    width: 1,
    height: 1,
  }));
  vi.mocked(attachmentDiscard).mockClear();
  const create = URL.createObjectURL;
  const revoke = URL.revokeObjectURL;
  URL.createObjectURL = vi.fn(() => `blob:synthetic-${seq}`);
  URL.revokeObjectURL = vi.fn();

  const client = new QueryClient();
  const doc = (number: number) =>
    state.documents.find((d) => d.number === number);
  const ui = (number: number, legacy: boolean) => (
    <QueryClientProvider client={client}>
      <TabPanel active={legacy}>
        <OwnerProbe number={700} />
      </TabPanel>
      <ReviewDocumentPanels
        focused={doc(number) ? documentId(doc(number)!) : null}
        moving={null}
      />
    </QueryClientProvider>
  );
  try {
    const view = render(ui(700, true));
    await stage(700, "pr-comment");
    for (const number of [701, 702]) {
      view.rerender(ui(number, false));
      for (const surface of surfaces) await stage(number, surface);
    }
    const first = state.owners.get("701:pr-comment");
    const second = state.owners.get("702:pr-comment");
    expect(first).not.toBe(second);
    view.rerender(ui(701, false));
    expect(state.owners.get("701:pr-comment")).toBe(first);
    view.rerender(ui(700, true));
    view.rerender(ui(702, false));
    expect(state.owners.get("702:pr-comment")).toBe(second);
    expect(state.effects).toContain("disconnect:701");
    expect(
      state.effects.filter((value) => value === "connect:701"),
    ).toHaveLength(2);
    for (const number of [701, 702])
      for (const surface of surfaces) {
        expect(draftEntry(keyFor(number, surface))?.images).toHaveLength(1);
        expect(
          hasReviewDraftAttachments("/synthetic/attachments", number),
        ).toBe(true);
      }
    expect(draftEntry(keyFor(700, "pr-comment"))?.images).toHaveLength(1);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    expect(attachmentDiscard).not.toHaveBeenCalled();
    // Explicit removal of only one document's images never touches peers.
    for (const surface of surfaces) endDraftAttachments(keyFor(701, surface));
    await waitFor(() => expect(attachmentDiscard).toHaveBeenCalledTimes(2));
    expect(hasReviewDraftAttachments("/synthetic/attachments", 701)).toBe(
      false,
    );
    expect(hasReviewDraftAttachments("/synthetic/attachments", 702)).toBe(true);
    view.unmount();
  } finally {
    client.clear();
    for (const key of keys.splice(0)) endDraftAttachments(key);
    URL.createObjectURL = create;
    URL.revokeObjectURL = revoke;
  }
});
