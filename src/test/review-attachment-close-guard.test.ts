import { afterEach, expect, it, vi } from "vitest";
import { confirmReviewAttachmentClose } from "@/features/mywork/review-tab-close-guard";
import { attachmentDiscard, attachmentStage } from "@/lib/attachments/api";
import {
  draftEntry,
  draftKeyFor,
  endDraftAttachments,
  stageAttachment,
} from "@/lib/attachments/store";

vi.mock("@/lib/attachments/api", () => ({
  attachmentStage: vi.fn(),
  attachmentDiscard: vi.fn(async () => undefined),
}));
vi.mock("@/lib/error-summary", () => ({ appErrorDetail: String }));
vi.mock("@/lib/hosted-images/queries", () => ({ seedHostedImage: vi.fn() }));
vi.mock("@/lib/tauri/invoke", () => ({
  isAppError: () => false,
  errorMessage: String,
}));

const doc = { repoPath: "/synthetic/close-attachment", number: 803 };
const other = { ...doc, number: 804 };
const key = draftKeyFor("pr-comment", `${doc.repoPath}#upstream#${doc.number}`);
const image = {
  session: "a".repeat(32),
  name: "image-1.png",
  mime: "image/png",
  size: 2,
  width: 1,
  height: 1,
};
const stage = () =>
  stageAttachment({
    draftKey: key,
    owner: {},
    file: new File([new Uint8Array([1, 2])], "x.png", { type: "image/png" }),
    source: "paste",
    blockedReason: null,
  });

afterEach(() => {
  endDraftAttachments(key);
  vi.restoreAllMocks();
});

it("refuses a close while an exact review image is staging or retained, without blocking peer or ordinary tabs", async () => {
  const create = URL.createObjectURL;
  const revoke = URL.revokeObjectURL;
  URL.createObjectURL = vi.fn(() => "blob:close-guard");
  URL.revokeObjectURL = vi.fn();
  let finish: (value: typeof image) => void = () => undefined;
  const staged = new Promise<typeof image>((resolve) => {
    finish = resolve;
  });
  vi.mocked(attachmentStage).mockReturnValueOnce(staged);
  let pending: ReturnType<typeof stage> | undefined;
  vi.mocked(attachmentDiscard).mockClear();
  const blocked = vi.fn();
  const confirm = vi.fn(async () => true);
  try {
    expect(confirmReviewAttachmentClose(doc, blocked)).toBe(true);
    pending = stage();
    await vi.waitFor(() => expect(attachmentStage).toHaveBeenCalled());
    expect(confirmReviewAttachmentClose(doc, blocked, confirm)).toBe(false);
    expect(confirmReviewAttachmentClose(other, blocked)).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    finish(image);
    expect(await pending).not.toBeNull();
    expect(confirmReviewAttachmentClose(doc, blocked, confirm)).toBe(false);
    expect(blocked).toHaveBeenCalledTimes(2);
    expect(draftEntry(key)?.images).toHaveLength(1);
    expect(attachmentDiscard).not.toHaveBeenCalled();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    // Existing explicit remove path makes normal close immediately available.
    endDraftAttachments(key);
    expect(confirmReviewAttachmentClose(doc, blocked)).toBe(true);
    expect(await confirmReviewAttachmentClose(doc, blocked, confirm)).toBe(
      true,
    );
    expect(confirm).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(attachmentDiscard).toHaveBeenCalledOnce());
  } finally {
    finish(image);
    await pending;
    endDraftAttachments(key);
    URL.createObjectURL = create;
    URL.revokeObjectURL = revoke;
  }
});

it("rechecks staged images after the existing draft-confirmation dialog without weakening cancel", async () => {
  const create = URL.createObjectURL;
  const revoke = URL.revokeObjectURL;
  URL.createObjectURL = vi.fn(() => "blob:close-confirm");
  URL.revokeObjectURL = vi.fn();
  vi.mocked(attachmentStage).mockResolvedValueOnce(image);
  vi.mocked(attachmentDiscard).mockClear();
  const blocked = vi.fn();
  const cancel = vi.fn(async () => false);
  try {
    expect(await confirmReviewAttachmentClose(doc, blocked, cancel)).toBe(
      false,
    );
    expect(blocked).not.toHaveBeenCalled();
    let allow: (value: boolean) => void = () => undefined;
    const decision = confirmReviewAttachmentClose(
      doc,
      blocked,
      () =>
        new Promise((resolve) => {
          allow = resolve;
        }),
    );
    expect(await stage()).not.toBeNull();
    allow(true);
    expect(await decision).toBe(false);
    expect(blocked).toHaveBeenCalledOnce();
    expect(draftEntry(key)?.images).toHaveLength(1);
    expect(attachmentDiscard).not.toHaveBeenCalled();
  } finally {
    endDraftAttachments(key);
    URL.createObjectURL = create;
    URL.revokeObjectURL = revoke;
  }
});
