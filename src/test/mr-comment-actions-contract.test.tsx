import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RemotePrView } from "@/features/pulls/RemotePrView";
import type { PrDetails, PrThreadOut, ReviewThreadsOut } from "@/lib/git/types";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { getTransport, installTransport } from "@/lib/transport";
import { conversationReads } from "../../test/apple-review-browser/conversation-fixture-data";

vi.mock("@/lib/settings/api", async (original) => ({
  ...(await original<typeof import("@/lib/settings/api")>()),
  loadSettings: async () => structuredClone(DEFAULT_SETTINGS),
}));
vi.mock("@tauri-apps/api/window", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/window")>()),
  getCurrentWindow: () => ({ setTitle: async () => undefined }),
}));
const repoPath = "/fixture/comment-actions";
const origin = {
  host: "git.example.test",
  repoFullName: "team/comment-actions",
  number: 7,
};
const url = `https://${origin.host}/${origin.repoFullName}/-/merge_requests/7`;
const previous = getTransport();
const receipt = (id: string, body: string): PrThreadOut => ({
  id,
  body,
  author: "alex.lee",
  authorAvatarUrl: "",
  date: "2026-12-26T08:00:00Z",
  state: "",
  url: url + "#note_" + id,
  viewerDidAuthor: true,
  isMinimized: false,
  minimizedReason: "",
  reviewId: "",
});
let client: QueryClient;
let details: PrDetails;
let threads: ReviewThreadsOut;
let writes: { command: string; args?: Record<string, unknown> }[];
let rejected: string[];
let holdComment: (() => void) | null;
let failComment: boolean;
const ref = { repoPath, number: 7 };
const originalScrollIntoView = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "scrollIntoView",
);
beforeEach(() => {
  // Jsdom has no layout/scroll implementation. The real browser owns that gesture.
  if (!originalScrollIntoView)
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: vi.fn(),
    });
  useUiStore.setState(useUiStore.getInitialState(), true);
  useUiStore.setState({ repoPath });
  const reads = conversationReads({
    ...origin,
    source: "feat/notes",
    url,
    headSha: "a".repeat(40),
    files: [{ path: "src/main.ts", additions: 1, deletions: 1 }],
    diff: "",
    reviewCenter: true,
    inlineDiscussion: true,
  });
  details = reads.get("forge_pr_view") as PrDetails;
  threads = reads.get("forge_pr_review_threads") as ReviewThreadsOut;
  writes = [];
  rejected = [];
  holdComment = null;
  failComment = false;
  installTransport({
    async invoke<T>(
      command: string,
      args?: Record<string, unknown>,
    ): Promise<T> {
      switch (command) {
        case "validate_repo":
          return { root: repoPath, name: "comment-actions" } as T;
        case "repo_origin_path":
          return {
            host: origin.host,
            path: origin.repoFullName,
            authority: origin.host,
            provider: "gitlab",
          } as T;
        case "git_repo_identity":
          return (repoPath + "/.git") as T;
        case "record_diagnostic_event":
          return undefined as T;
        case "forge_pr_view":
          expect(args).toEqual({ ...ref, lens: "origin" });
          return structuredClone(details) as T;
        case "forge_pr_review_threads":
          expect(args).toEqual({ ...ref, lens: "origin" });
          return structuredClone(threads) as T;
        case "forge_pr_comment":
          writes.push({ command, args });
          expect(args).toEqual({
            ...ref,
            lens: "origin",
            body: "Private normal comment",
            asBot: null,
            attachments: null,
          });
          if (failComment) throw Error("Synthetic comment rejected");
          await new Promise<void>((resolve) => {
            holdComment = resolve;
          });
          details.comments.push(receipt("7001", "Private normal comment"));
          return { failedAttachments: [] } as T;
        case "forge_pr_thread_reply":
          writes.push({ command, args });
          expect(args).toEqual({
            ...ref,
            threadId: "fixture-inline-discussion",
            body: "Explicit reply",
          });
          threads.threads[0].comments.push(receipt("7002", "Explicit reply"));
          return undefined as T;
        case "forge_pr_edit_review_comment":
          writes.push({ command, args });
          expect(args).toEqual({
            ...ref,
            commentId: "1004",
            body: "Edited own note",
          });
          threads.threads[0].comments[1].body = "Edited own note";
          return undefined as T;
        default:
          if (reads.has(command))
            return structuredClone(reads.get(command)) as T;
          if (
            /^(forge_pr_(comment|.*thread.*|edit.*|review_submit|approve|unapprove|delete.*)|git_(fetch|push|pull|reset|checkout|commit))$/.test(
              command,
            )
          )
            rejected.push(command);
          throw Error("Unexpected synthetic command " + command);
      }
    },
  });
});
afterEach(() => {
  cleanup();
  if (!originalScrollIntoView)
    Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  client?.clear();
  installTransport(previous);
  expect(rejected).toEqual([]);
});
function mount() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(settingsKeys.settings, structuredClone(DEFAULT_SETTINGS));
  return render(
    <QueryClientProvider client={client}>
      <RemotePrView repoPath={repoPath} number={7} />
    </QueryClientProvider>,
  );
}
const button = (name: string) => screen.getByRole("button", { name });
describe("MR Comment write contracts", () => {
  it("keeps a normal comment private until explicit submit and observes one exact acknowledged write", async () => {
    mount();
    const box = await screen.findByLabelText("Leave a comment");
    fireEvent.change(box, { target: { value: "Private normal comment" } });
    expect(writes).toEqual([]);
    expect(
      details.comments.some((c) => c.body === "Private normal comment"),
    ).toBe(false);
    const submit = button("Comment");
    await userEvent.click(submit);
    await waitFor(() =>
      expect(writes).toEqual([
        {
          command: "forge_pr_comment",
          args: {
            ...ref,
            lens: "origin",
            body: "Private normal comment",
            asBot: null,
            attachments: null,
          },
        },
      ]),
    );
    expect(
      details.comments.some((c) => c.body === "Private normal comment"),
    ).toBe(false);
    if (screen.queryByRole("button", { name: "Comment" }))
      fireEvent.click(button("Comment"));
    expect(writes).toHaveLength(1);
    await act(async () => holdComment?.());
    await waitFor(() =>
      expect(details.comments.some((c) => c.id === "7001")).toBe(true),
    );
    await waitFor(() =>
      expect(screen.getByLabelText("Leave a comment")).toHaveValue(""),
    );
    expect(writes).toHaveLength(1);
  });
  it("retains the exact private normal comment after remote refusal", async () => {
    failComment = true;
    mount();
    const box = await screen.findByLabelText("Leave a comment");
    fireEvent.change(box, { target: { value: "Private normal comment" } });
    await userEvent.click(button("Comment"));
    await waitFor(() => expect(writes).toHaveLength(1));
    await waitFor(() =>
      expect(screen.getByLabelText("Leave a comment")).toHaveValue(
        "Private normal comment",
      ),
    );
    expect(
      details.comments.some((c) => c.body === "Private normal comment"),
    ).toBe(false);
  });
  it("cancels a thread reply and an edit privately then posts exact thread and own note IDs once", async () => {
    mount();
    await screen.findByText(
      "Agreed. This also covers unbuilt internal packages.",
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Reply…" }),
    );
    fireEvent.change(await screen.findByLabelText("Reply to review thread"), {
      target: { value: "Cancelled reply" },
    });
    await userEvent.click(button("Cancel"));
    expect(writes).toEqual([]);
    await userEvent.click(
      await screen.findByRole("button", { name: "Reply…" }),
    );
    fireEvent.change(await screen.findByLabelText("Reply to review thread"), {
      target: { value: "Explicit reply" },
    });
    await userEvent.click(button("Reply"));
    await screen.findByText("Explicit reply");
    expect(writes).toEqual([
      {
        command: "forge_pr_thread_reply",
        args: {
          ...ref,
          threadId: "fixture-inline-discussion",
          body: "Explicit reply",
        },
      },
    ]);
    const own = () =>
      screen
        .getByText("Agreed. This also covers unbuilt internal packages.")
        .closest("div.group.space-y-1") as HTMLElement;
    const openEdit = async () => {
      await userEvent.click(
        within(own()).getByRole("button", { name: "Comment actions" }),
      );
      await userEvent.click(
        await screen.findByRole("menuitem", { name: "Edit" }),
      );
    };
    await openEdit();
    fireEvent.change(await screen.findByLabelText("Edit comment"), {
      target: { value: "Cancelled edit" },
    });
    await userEvent.click(button("Cancel"));
    expect(writes).toHaveLength(1);
    await openEdit();
    fireEvent.change(await screen.findByLabelText("Edit comment"), {
      target: { value: "Edited own note" },
    });
    await userEvent.click(button("Save"));
    await screen.findByText("Edited own note");
    expect(screen.getByText("Explicit reply")).toBeVisible();
    expect(writes).toEqual([
      {
        command: "forge_pr_thread_reply",
        args: {
          ...ref,
          threadId: "fixture-inline-discussion",
          body: "Explicit reply",
        },
      },
      {
        command: "forge_pr_edit_review_comment",
        args: { ...ref, commentId: "1004", body: "Edited own note" },
      },
    ]);
    expect(threads.threads[0].comments.map((c) => [c.id, c.body])).toEqual([
      ["1003", "Keep this lookup on the selected workspace snapshot."],
      ["1004", "Edited own note"],
      ["7002", "Explicit reply"],
    ]);
  });
});
