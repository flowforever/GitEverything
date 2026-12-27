import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SubmitReviewDialog } from "@/features/pulls/SubmitReviewDialog";
import {
  addDraft,
  listDrafts,
  type ReviewDraft,
} from "@/lib/pulls/review-drafts";
import { installTransport } from "@/lib/transport";

const memory = vi.hoisted(() => new Map<string, unknown>());
const calls = vi.hoisted(() => vi.fn());
vi.mock("@/lib/plugin-store", () => ({
  memoizedStoreLoader: () => async () => ({
    get: async (key: string) => structuredClone(memory.get(key)),
    set: async (key: string, value: unknown) => {
      memory.set(key, structuredClone(value));
    },
    save: async () => undefined,
  }),
  reloadToleratingEmptyStore: async () => undefined,
}));
vi.mock("@/lib/app-store-lock", () => ({
  withAppStoreLock: (_file: string, fn: () => Promise<unknown>) => fn(),
}));
vi.mock("@/lib/plugin-store-rollback", () => ({
  writeWithRollback: (_store: unknown, fn: () => Promise<unknown>) => fn(),
}));
vi.mock("@/lib/git/repo-identity", async (original) => ({
  ...(await original<typeof import("@/lib/git/repo-identity")>()),
  repoIdentity: async (path: string) => path,
  foldIdentityKey: async (
    _store: unknown,
    _tag: string,
    _repo: string,
    identity: string,
  ) => identity,
}));
const repo = "/fixture/review-repo";
const head = "a".repeat(40);
const refs = {
  baseSha: "b".repeat(40),
  startSha: "c".repeat(40),
  headSha: head,
};
const comparison = JSON.stringify({
  headSha: head,
  targetBranch: "main",
  refs,
});
const draft: ReviewDraft = {
  id: "draft-1",
  path: "src/example.ts",
  line: 42,
  side: "new",
  body: "**Fixture issue**\n\nSpecific evidence",
  createdAt: "2026-01-01T00:00:00Z",
  aiReviewAnchor: {
    headSha: head,
    comparisonKey: comparison,
    recordId: "review-1",
    findingId: "finding-1",
  },
};
function openDialog(newHead = head, key = comparison) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  function Fixture() {
    const [open, setOpen] = useState(true);
    return (
      <SubmitReviewDialog
        repoPath={repo}
        number={7}
        lens="upstream"
        open={open}
        onOpenChange={setOpen}
        caps={{ canApprove: true, canRequestChanges: true }}
        remoteLabel="GitLab"
        aiReviewComparisonKey={key}
        aiReviewHeadSha={newHead}
      />
    );
  }
  return render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <Fixture />
      </TooltipProvider>
    </QueryClientProvider>,
  );
}
const submit = () => screen.getByRole("button", { name: "Submit review" });
const waitDraft = () =>
  screen.findByText(
    "Submits your verdict and summary with 1 pending comment on GitLab.",
  );
describe("AI finding private review submit contract", () => {
  beforeEach(() => {
    memory.clear();
    calls
      .mockReset()
      .mockResolvedValue({ posted: 1, total: 1, verdictApplied: true });
    installTransport({
      invoke: async <T,>(command: string, args?: Record<string, unknown>) => {
        if (command === "forge_status")
          return {
            provider: "gitlab",
            authenticated: true,
            installed: true,
            repo: "fixture/review-repo",
            host: "git.example.test",
          } as T;
        if (command === "forge_pr_review_submit")
          return (await calls(args)) as T;
        throw Error("Unexpected native command " + command);
      },
    });
  });
  it("refuses offline review submit, preserves exact draft on reconnect and never replays until explicit submit", async () => {
    onlineManager.setOnline(true);
    await addDraft(repo, "upstream", 7, draft);
    openDialog();
    await waitDraft();
    try {
      await act(async () => onlineManager.setOnline(false));
      await waitFor(() =>
        expect(submit()).toHaveAttribute("aria-disabled", "true"),
      );
      expect(submit()).toHaveAccessibleDescription(/offline/i);
      fireEvent.click(submit());
      expect(calls).not.toHaveBeenCalled();
      expect(await listDrafts(repo, "upstream", 7)).toEqual([draft]);
      await act(async () => onlineManager.setOnline(true));
      await waitFor(() =>
        expect(submit()).not.toHaveAttribute("aria-disabled", "true"),
      );
      expect(calls).not.toHaveBeenCalled();
      expect(await listDrafts(repo, "upstream", 7)).toEqual([draft]);
      fireEvent.click(submit());
      await waitFor(() => expect(calls).toHaveBeenCalledTimes(1));
      await waitFor(async () =>
        expect(await listDrafts(repo, "upstream", 7)).toEqual([]),
      );
      expect(calls.mock.calls[0][0]).toMatchObject({
        repoPath: repo,
        number: 7,
        lens: "upstream",
      });
    } finally {
      onlineManager.setOnline(true);
    }
  });
  it("persists private anchored draft across reopen, Cancel writes nothing, explicit submit posts exact MR once after acknowledgement", async () => {
    await addDraft(repo, "upstream", 7, draft);
    await addDraft(repo, "origin", 7, { ...draft, id: "other-lens" });
    await addDraft(repo, "upstream", 8, { ...draft, id: "other-mr" });
    expect(calls).not.toHaveBeenCalled();
    expect(await listDrafts(repo, "upstream", 7)).toEqual([draft]);
    const first = openDialog();
    await waitDraft();
    expect(calls).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await listDrafts(repo, "upstream", 7)).toEqual([draft]);
    expect(calls).not.toHaveBeenCalled();
    first.unmount();
    openDialog();
    await waitDraft();
    let acknowledge!: () => void;
    calls.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          acknowledge = () =>
            resolve({ posted: 1, total: 1, verdictApplied: true });
        }),
    );
    fireEvent.click(submit());
    await waitFor(() =>
      expect(calls).toHaveBeenCalledExactlyOnceWith({
        repoPath: repo,
        number: 7,
        lens: "upstream",
        verdict: "comment",
        summary: null,
        comments: [
          {
            path: draft.path,
            line: 42,
            side: "new",
            body: draft.body,
            aiReviewExpectedRefs: refs,
          },
        ],
      }),
    );
    expect(await listDrafts(repo, "upstream", 7)).toEqual([draft]);
    await waitFor(() =>
      expect(submit()).toHaveAttribute("aria-disabled", "true"),
    );
    fireEvent.click(submit());
    expect(calls).toHaveBeenCalledTimes(1);
    await act(async () => acknowledge());
    await waitFor(async () =>
      expect(await listDrafts(repo, "upstream", 7)).toEqual([]),
    );
    expect(await listDrafts(repo, "origin", 7)).toMatchObject([
      { id: "other-lens" },
    ]);
    expect(await listDrafts(repo, "upstream", 8)).toMatchObject([
      { id: "other-mr" },
    ]);
    expect(calls).toHaveBeenCalledTimes(1);
  });
  it("refuses an older AI anchor before any Forge call and retains the private draft", async () => {
    await addDraft(repo, "upstream", 7, draft);
    const newHead = "d".repeat(40);
    openDialog(
      newHead,
      JSON.stringify({
        headSha: newHead,
        targetBranch: "main",
        refs: { ...refs, headSha: newHead },
      }),
    );
    await waitDraft();
    expect(
      screen.getByText(
        "An AI finding draft belongs to an older comparison. Discard or recreate it before submitting.",
        { selector: "p" },
      ),
    ).toBeVisible();
    expect(submit()).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(submit());
    expect(calls).not.toHaveBeenCalled();
    expect(await listDrafts(repo, "upstream", 7)).toEqual([draft]);
  });
  it("a refused submit preserves exact draft and reports failure rather than success", async () => {
    await addDraft(repo, "upstream", 7, draft);
    calls.mockRejectedValueOnce(new Error("Fixture Forge rejected stale refs"));
    openDialog();
    await waitDraft();
    fireEvent.click(submit());
    expect(
      await screen.findByText("Fixture Forge rejected stale refs"),
    ).toBeVisible();
    expect(calls).toHaveBeenCalledTimes(1);
    expect(await listDrafts(repo, "upstream", 7)).toEqual([draft]);
    expect(screen.getByRole("dialog")).toBeVisible();
  });
});
