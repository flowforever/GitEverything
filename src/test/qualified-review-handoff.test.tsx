import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import {
  setFullFilePreference,
  setWordWrapPreference,
} from "@/features/diff/view-preferences";
import { ViewportQualificationContext } from "@/features/diff/viewport-qualification";
import { findSharedViewport } from "@/features/diff/viewport-shared-bridge";
import {
  InlineReviewThreads,
  useInlineDiscussionExpansion,
} from "@/features/pulls/InlineReviewDiscussions";
import { DraftCommentCard } from "@/features/pulls/PendingReviewBar";
import { createReviewLineWidget } from "@/features/pulls/ReviewComposer";
import type { ReviewThreadOut } from "@/lib/git/types";
import {
  exportMrDrafts,
  importMrDrafts,
  MrDocumentDraftScope,
} from "@/lib/pulls/mr-document-drafts";
import type { ReviewDraft } from "@/lib/pulls/review-drafts";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { stubCanvas } from "./canvas-stub";

let DiffContent: typeof import("@/features/diff/DiffSurface").DiffContent;
const calls = vi.hoisted(() => ({
  native: vi
    .fn()
    .mockRejectedValue(new Error("synthetic native read unavailable")),
  create: vi.fn(async () => undefined),
  add: vi.fn(async () => undefined),
  update: vi.fn(async () => undefined),
  remove: vi.fn(async () => undefined),
  reply: vi.fn(async () => undefined),
}));
vi.mock("@/lib/use-container-width", () => ({
  useContainerWidth: () => [() => undefined, 1200],
}));
vi.mock("@/lib/tauri/invoke", () => ({ invoke: calls.native }));
vi.mock("@/lib/git/queries", async (original) => ({
  ...(await original<typeof import("@/lib/git/queries")>()),
  useCreateReviewThread: () => ({ mutateAsync: calls.create }),
}));
vi.mock("@/lib/pulls/review-drafts", async (original) => ({
  ...(await original<typeof import("@/lib/pulls/review-drafts")>()),
  useAddReviewDraft: () => ({ mutateAsync: calls.add }),
  useUpdateReviewDraft: () => ({ mutateAsync: calls.update, isPending: false }),
  useRemoveReviewDraft: () => ({ mutateAsync: calls.remove, isPending: false }),
}));
const repoPath = "/review-fixture",
  path = "src/owned.txt",
  doc = "qualified-review-fixture-document",
  lens = "origin" as const,
  number = 42;
const oldRev = "a".repeat(40),
  newRev = "b".repeat(40);
const before = Array.from({ length: 1000 }, (_, i) => `line-${i + 1} before\n`),
  after = [...before];
after[199] = "line-200 review target\n";
const text =
  `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -197,7 +197,7 @@\n` +
  before
    .slice(196, 199)
    .map((x) => " " + x)
    .join("") +
  "-" +
  before[199] +
  "+" +
  after[199] +
  before
    .slice(200, 203)
    .map((x) => " " + x)
    .join("");
const content = {
  old: before.join(""),
  new: after.join(""),
  versions: {
    before: { path, revision: oldRev },
    after: { path, revision: newRev },
  },
};
const comparisonKey = JSON.stringify({ baseSha: oldRev, headSha: newRev });
const owner = { repoPath, path, lens, number, comparisonKey };
const qualification = {
  repoPath,
  path,
  oldPath: path,
  oldRevision: oldRev,
  newRevision: newRev,
  generation: 1,
  reviewOwner: owner,
};
let client: QueryClient;
const thread: ReviewThreadOut = {
  id: "synthetic-thread",
  reviewId: "",
  path,
  line: 200,
  startLine: 0,
  side: "new",
  isResolved: false,
  isOutdated: false,
  diffHunk: "",
  comments: [
    {
      id: "synthetic-comment",
      reviewId: "",
      author: "fixture-user",
      authorAvatarUrl: "",
      state: "",
      body: "Existing discussion",
      date: "2026-01-01T00:00:00Z",
      url: "",
      viewerDidAuthor: false,
      isMinimized: false,
      minimizedReason: "",
    },
  ],
};
const pending: ReviewDraft = {
  id: "synthetic-draft",
  path,
  line: 200,
  side: "new",
  body: "Original pending text",
  createdAt: "2026-01-01T00:00:00Z",
};
function RealAnchors() {
  const expansion = useInlineDiscussionExpansion(comparisonKey);
  return (
    <>
      <InlineReviewThreads
        threads={[thread]}
        expansion={expansion}
        onReply={calls.reply}
        provider="github"
      />
      <DraftCommentCard
        repoPath={repoPath}
        lens={lens}
        number={number}
        draft={pending}
      />
    </>
  );
}
function Harness({
  held = false,
  stale = false,
  anchors = false,
  foreign = false,
  generation = 1,
  disableQualification = false,
}: {
  held?: boolean;
  stale?: boolean;
  anchors?: boolean;
  foreign?: boolean;
  generation?: number;
  disableQualification?: boolean;
}) {
  const widget = createReviewLineWidget(
    {
      repoPath,
      number,
      path,
      provider: "github",
      fileSection: text,
      draftCount: 0,
      canCreateThread: true,
      comparisonHeld: held,
      comparisonKey,
      lens,
    },
    stale,
  );
  return (
    <QueryClientProvider client={client}>
      <MrDocumentDraftScope id={doc}>
        <ViewportQualificationContext.Provider
          value={
            disableQualification
              ? null
              : {
                  ...qualification,
                  generation,
                  reviewOwner: foreign ? { ...owner, number: 99 } : owner,
                }
          }
        >
          <div
            style={{ height: 500, display: "flex", flexDirection: "column" }}
          >
            <DiffContent
              filePath={path}
              data={{
                filePath: path,
                text,
                isBinary: false,
                isTruncated: false,
              }}
              isPending={false}
              isError={false}
              repoPath={repoPath}
              anchorCommit={newRev}
              contentRevs={{ oldRev, newRev }}
              fileContent={content}
              lineWidget={widget}
              lineAnchors={
                anchors
                  ? [{ side: "new", line: 200, render: () => <RealAnchors /> }]
                  : undefined
              }
            />
          </div>
        </ViewportQualificationContext.Provider>
      </MrDocumentDraftScope>
    </QueryClientProvider>
  );
}
beforeAll(async () => {
  stubCanvas();
  ({ DiffContent } = await import("@/features/diff/DiffSurface"));
}, 30000);
beforeEach(() => {
  vi.clearAllMocks();
  stubCanvas();
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  client.setQueryData(settingsKeys.settings, {
    ...DEFAULT_SETTINGS,
    diffViewMode: "unified",
  });
  setFullFilePreference(true);
  HTMLElement.prototype.scrollIntoView = vi.fn();
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      const height = this.matches("tr") ? 20 : 500,
        scroll = this.closest("[data-mr-review-scroller]");
      const top = this.matches("tr")
        ? Number(
            this.style.transform.match(/translateY\(([-\d.]+)px\)/)?.[1] ?? 0,
          ) - (scroll?.scrollTop ?? 0)
        : this.matches(".ge-qualified-pair")
          ? -(scroll?.scrollTop ?? 0)
          : 0;
      return {
        x: 0,
        y: top,
        top,
        left: 0,
        right: 1200,
        bottom: top + height,
        width: 1200,
        height,
        toJSON: () => ({}),
      };
    },
  );
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
    function (this: HTMLElement) {
      return this.matches("tr") ? 20 : 500;
    },
  );
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(1200);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1200);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(500);
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(
    function (this: HTMLElement) {
      return this.matches("[data-mr-review-scroller]")
        ? Number.parseFloat(
            this.querySelector<HTMLElement>(".ge-qualified-pair table")?.style
              .height ?? "20000",
          )
        : 500;
    },
  );
  HTMLElement.prototype.scrollTo = function (options) {
    if (typeof options === "object" && options.top !== undefined) {
      this.scrollTop = options.top;
      this.dispatchEvent(new Event("scroll"));
    }
  };
});
afterEach(() => {
  client.clear();
  importMrDrafts(doc, {});
  vi.restoreAllMocks();
  stubCanvas();
  setFullFilePreference(false);
  setWordWrapPreference(false);
});
async function openedVirtual(container: HTMLElement) {
  return await waitFor(() => {
    const host = container.querySelector<HTMLElement>(
      "[data-qualified-pair-viewport]",
    );
    expect(host?.querySelector("tr[data-line]")).toBeTruthy();
    return host!;
  });
}
async function openRange(container: HTMLElement) {
  const host = await openedVirtual(container);
  const viewport = findSharedViewport(host)!;
  await act(async () => {
    viewport.reveal(viewport.model.resolve("new", 200)!, false);
  });
  const plus = await screen.findByRole("button", {
    name: "Add comment on after line 200",
  });
  await waitFor(() =>
    expect(host.querySelector('[data-line-new-num="199"]')).toBeTruthy(),
  );
  fireEvent.click(host.querySelector('[data-line-new-num="199"]')!);
  fireEvent.click(host.querySelector('[data-line-new-num="201"]')!, {
    shiftKey: true,
  });
  fireEvent.click(plus);
  const editor = await screen.findByRole("textbox", {
    name: `Comment on Lines 199–201 · ${path}`,
  });
  expect(container.querySelector("[data-qualified-pair-viewport]")).toBeNull();
  expect(container.querySelector(".diff-multiselect-wrapper")).toBeTruthy();
  return editor;
}
it("hands off an exact own-MR range before mounting the real composer; retains scoped text through scroll, held state, Cancel and explicit reopen", async () => {
  const ui = render(<Harness />);
  const editor = await openRange(ui.container);
  fireEvent.change(editor, {
    target: { value: "Unsent exact review range draft" },
  });
  expect(editor).toHaveValue("Unsent exact review range draft");
  const scoped = () =>
    Object.entries(exportMrDrafts(doc)).filter(
      ([key, value]) =>
        key.includes("|review|" + path + "|new|201|199|") &&
        key.includes(newRev) &&
        value === "Unsent exact review range draft",
    );
  expect(scoped()).toHaveLength(1);
  const scroll = ui.container.querySelector<HTMLElement>(
    "[data-mr-review-scroller]",
  )!;
  scroll.scrollTop = 18000;
  fireEvent.scroll(scroll);
  expect(
    screen.getByRole("textbox", { name: `Comment on Lines 199–201 · ${path}` }),
  ).toBe(editor);
  ui.rerender(<Harness held />);
  await waitFor(() => expect(editor).toBeDisabled());
  expect(editor).toHaveValue("Unsent exact review range draft");
  expect(
    screen.getByRole("button", { name: "Add single comment" }),
  ).toBeDisabled();
  expect(screen.getByRole("button", { name: "Start a review" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Add single comment" }));
  fireEvent.keyDown(editor, { key: "Enter", ctrlKey: true });
  expect(calls.create).not.toHaveBeenCalled();
  expect(calls.add).not.toHaveBeenCalled();
  ui.rerender(<Harness />);
  await waitFor(() => expect(editor).not.toBeDisabled());
  expect(
    screen.getByRole("textbox", { name: `Comment on Lines 199–201 · ${path}` }),
  ).toBe(editor);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(editor).not.toBeInTheDocument());
  expect(
    ui.container.querySelector("[data-qualified-pair-viewport]"),
  ).toBeNull();
  expect(scoped()).toHaveLength(1);
  ui.unmount();
  const reopened = render(<Harness generation={2} />);
  const next = await openRange(reopened.container);
  expect(next).toHaveValue("Unsent exact review range draft");
  expect(calls.create).not.toHaveBeenCalled();
  expect(calls.add).not.toHaveBeenCalled();
}, 15000);
it("cancels a queued handoff on comparison hold or generation replacement and keeps a vendor without opening a stale editor", async () => {
  const ui = render(<Harness />);
  const host = await openedVirtual(ui.container);
  const viewport = findSharedViewport(host)!;
  await act(async () => {
    viewport.reveal(viewport.model.resolve("new", 200)!, false);
  });
  const plus = await screen.findByRole("button", {
    name: "Add comment on after line 200",
  });
  await act(async () => {
    fireEvent.click(plus);
    ui.rerender(<Harness held generation={2} />);
  });
  await act(async () => {
    await new Promise((resolve) =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => resolve(undefined)),
      ),
    );
  });
  expect(
    screen.queryByRole("textbox", { name: /Comment on Line 200/ }),
  ).toBeNull();
  expect(
    ui.container.querySelector("[data-qualified-pair-viewport]"),
  ).toBeNull();
  ui.rerender(<Harness generation={2} />);
  await waitFor(() =>
    expect(
      ui.container.querySelector(".diff-multiselect-wrapper"),
    ).toBeTruthy(),
  );
  expect(
    screen.queryByRole("textbox", { name: /Comment on Line 200/ }),
  ).toBeNull();
  expect(calls.create).not.toHaveBeenCalled();
});
it("falls back before opening actual discussion/reply/draft edit owners and retains them while scrolling", async () => {
  const ui = render(<Harness />);
  await openedVirtual(ui.container);
  ui.rerender(<Harness anchors />);
  await screen.findByText("Existing discussion");
  expect(
    ui.container.querySelector("[data-qualified-pair-viewport]"),
  ).toBeNull();
  const discussion = ui.container.querySelector<HTMLElement>(
    "[data-review-inline-discussion]",
  )!;
  fireEvent.click(within(discussion).getByRole("button", { name: "Reply…" }));
  const reply = await screen.findByRole("textbox", {
    name: "Reply to review thread",
  });
  fireEvent.change(reply, { target: { value: "Unsent reply" } });
  const scroller = ui.container.querySelector<HTMLElement>(
    "[data-mr-review-scroller]",
  )!;
  scroller.scrollTop = 16000;
  fireEvent.scroll(scroller);
  expect(screen.getByRole("textbox", { name: "Reply to review thread" })).toBe(
    reply,
  );
  expect(reply).toHaveValue("Unsent reply");
  fireEvent.click(within(discussion).getByRole("button", { name: "Cancel" }));
  expect(reply).not.toBeInTheDocument();
  expect(calls.reply).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  const edit = screen.getByRole("textbox", { name: "Edit pending comment" });
  fireEvent.change(edit, { target: { value: "Edited draft, not submitted" } });
  scroller.scrollTop = 0;
  fireEvent.scroll(scroller);
  expect(screen.getByRole("textbox", { name: "Edit pending comment" })).toBe(
    edit,
  );
  expect(edit).toHaveValue("Edited draft, not submitted");
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(edit).not.toBeInTheDocument();
  expect(screen.getByText("Original pending text")).toBeVisible();
  expect(calls.update).not.toHaveBeenCalled();
  ui.rerender(<Harness />);
  expect(
    ui.container.querySelector("[data-qualified-pair-viewport]"),
  ).toBeNull();
  expect(calls.create).not.toHaveBeenCalled();
}, 15000);
it("keeps unmatched own MR qualification and absent review permission on the existing vendor path", async () => {
  const ui = render(<Harness foreign />);
  await waitFor(() =>
    expect(
      ui.container.querySelector(".diff-multiselect-wrapper"),
    ).toBeTruthy(),
  );
  expect(
    ui.container.querySelector("[data-qualified-pair-viewport]"),
  ).toBeNull();
  expect(calls.create).not.toHaveBeenCalled();
});
