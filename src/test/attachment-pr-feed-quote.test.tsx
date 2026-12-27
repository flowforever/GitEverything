import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { MentionSource } from "@/features/conversations/useMentionCandidates";
import {
  PrActivityFeed,
  usePrThreadClaims,
} from "@/features/pulls/PrActivityFeed";
import { ReviewThreadCard } from "@/features/pulls/ReviewThreads";
import {
  GitLabReviewUrl,
  gitLabReviewCommentLink,
} from "@/features/pulls/review-comment-link";
import type {
  ForgeProvider,
  PrDetails,
  PrThreadOut,
  ReviewThreadOut,
} from "@/lib/git/types";
import { glabHostedImage } from "@/lib/hosted-images/api";
import { MrDocumentDraftScope } from "@/lib/pulls/mr-document-drafts";
import { conversationReads } from "../../test/apple-review-browser/conversation-fixture-data";
import { unmockedCommands } from "./setup";

vi.mock("@/lib/hosted-images/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hosted-images/api")>()),
  glabHostedImage: vi.fn(),
}));

// The rows' host lookup; it never answers here.
vi.mock("@/lib/git/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/git/api")>()),
  forgeStatus: vi.fn(() => new Promise(() => undefined)),
}));

afterAll(() => expect(unmockedCommands).toEqual([]));

const row = (over: Partial<PrThreadOut>): PrThreadOut => ({
  author: "someone",
  authorAvatarUrl: "",
  state: "",
  body: "",
  date: "2026-01-01T00:00:00Z",
  id: "",
  url: "",
  viewerDidAuthor: false,
  isMinimized: false,
  minimizedReason: "",
  reviewId: "",
  ...over,
});

const PR = {
  number: 3,
  comments: [
    row({ id: "C_1", body: "hosted words" }),
    row({
      id: "optimistic:1",
      body: "![shot](image-1.png)",
      date: "2026-01-02T00:00:00Z",
      postToken: "0".repeat(32),
    }),
  ],
  reviews: [],
  commits: [],
  commitsUnknown: false,
} as unknown as PrDetails;

function Feed({
  onQuote,
  pr = PR,
  provider = "github",
  threads = [],
  fileDiffLookup = () => undefined,
  mentions,
}: {
  onQuote: (body: string) => void;
  pr?: PrDetails;
  provider?: ForgeProvider;
  threads?: ReviewThreadOut[];
  fileDiffLookup?: (path: string) => string | undefined;
  mentions?: MentionSource;
}) {
  const claims = usePrThreadClaims(pr, threads);
  return (
    <PrActivityFeed
      pr={pr}
      timeline={{
        data: [],
        isError: false,
        isPaused: false,
        isFetching: false,
        refetch: vi.fn(),
      }}
      stale={false}
      reactions={undefined}
      claims={claims}
      providerKey={provider}
      mentions={mentions}
      suggestionApply={{} as never}
      fileDiffLookup={fileDiffLookup}
      disabledReason={undefined}
      revealThreadId={null}
      setRevealThreadId={() => undefined}
      setSection={() => undefined}
      onSelectCommit={() => undefined}
      canWrite
      canThreadReply={false}
      canThreadResolve={false}
      canEditOwnThreadComments={false}
      canEditOwnComments={false}
      canReact={false}
      onQuote={onQuote}
      onThreadReply={async () => undefined}
      onThreadResolve={async () => undefined}
      onHideComment={() => undefined}
      onUnhideComment={() => undefined}
      onToggleReaction={() => undefined}
    />
  );
}

describe("the PR feed offers no Quote reply on a just-posted row", () => {
  it("filters Conversation to discussions without losing comments and restores all activity with focus", async () => {
    const data = conversationReads({
      host: "git.example.test",
      repoFullName: "team/repo",
      number: 7,
      source: "feat/example",
      url: "https://git.example.test/team/repo/-/merge_requests/7",
      headSha: "a".repeat(40),
      files: [{ path: "src/main.ts", additions: 1, deletions: 1 }],
      diff: "",
      inlineDiscussion: true,
    });
    const pr = data.get("forge_pr_view") as PrDetails;
    const threads = (
      data.get("forge_pr_review_threads") as { threads: ReviewThreadOut[] }
    ).threads;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Feed pr={pr} provider="gitlab" threads={threads} onQuote={vi.fn()} />
      </QueryClientProvider>,
    );
    const discussion = screen.getByRole("region", { name: "Discussion" });
    const by = within(discussion);
    expect(by.getAllByText(/pushed [12] commit/).length).toBeGreaterThan(0);
    const comment = by.getByText(
      /Added the fallback check and a regression test/,
    );
    expect(comment).toBeVisible();
    const thread = by.getByText(
      "Keep this lookup on the selected workspace snapshot.",
    );
    expect(thread).toBeVisible();
    const only = by.getByRole("button", { name: "Discussion only" });
    const all = by.getByRole("button", { name: "All activity" });
    await userEvent.click(only);
    expect(only).toHaveAttribute("aria-pressed", "true");
    expect(only).toHaveFocus();
    expect(by.queryByText(/pushed [12] commit/)).toBeNull();
    expect(comment).toBeVisible();
    expect(thread).toBeVisible();
    await userEvent.click(all);
    expect(all).toHaveAttribute("aria-pressed", "true");
    expect(all).toHaveFocus();
    expect(by.getAllByText(/pushed [12] commit/).length).toBeGreaterThan(0);
    expect(comment).toBeVisible();
    expect(thread).toBeVisible();
  });
  it("withholds Quote on the row carrying a post token, keeps it on a hosted row", async () => {
    const onQuote = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Feed onQuote={onQuote} />
      </QueryClientProvider>,
    );
    const menus = screen.getAllByRole("button", { name: "Comment actions" });
    expect(menus).toHaveLength(2);
    const [hosted, optimistic] = menus;
    fireEvent.click(optimistic);
    expect(
      await screen.findByRole("menuitem", { name: "Copy markdown" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Quote reply" })).toBeNull();
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: "Escape",
    });
    await waitFor(() =>
      expect(
        screen.queryByRole("menuitem", { name: "Copy markdown" }),
      ).toBeNull(),
    );
    fireEvent.click(hosted);
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Quote reply" }),
    );
    expect(onQuote).toHaveBeenCalledWith("hosted words");
  });
});

describe("Discussion timeline", () => {
  const diff =
    "@@ -48,2 +48,2 @@\n const subtotal = sumItems(items);\n-return subtotal;\n+return withDiscount(subtotal);";
  const inline: ReviewThreadOut = {
    id: "discussion-7",
    reviewId: "",
    path: "src/checkout.ts",
    line: 49,
    startLine: 0,
    side: "new",
    isResolved: false,
    isOutdated: false,
    diffHunk: diff,
    comments: [
      row({
        id: "first",
        date: "2025-12-31T23:00:00Z",
        body: "Please test the discount.",
      }),
    ],
  };

  it("puts a GitLab-style line thread and its diff above later events, and hides only system rows", () => {
    const pr = {
      ...PR,
      commits: [
        {
          oid: "abc1234",
          author: "maya",
          headline: "Add a test",
          date: "2026-01-01T12:00:00Z",
        },
      ],
    } as PrDetails;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Feed
          pr={pr}
          threads={[inline]}
          fileDiffLookup={() => diff}
          onQuote={() => undefined}
        />
      </QueryClientProvider>,
    );
    const timeline = screen.getByRole("list", { name: "Discussion timeline" });
    const before = within(timeline).getAllByRole("listitem");
    expect(before).toHaveLength(4);
    expect(before[0]).toHaveTextContent("Please test the discount.");
    expect(before[0]).toHaveTextContent("Unresolved");
    expect(screen.getByText("1 unresolved")).toBeVisible();
    const rootRow = before[0].querySelector('[data-discussion-row="root"]');
    expect(rootRow).toBeVisible();
    expect(rootRow?.querySelector("[data-discussion-header]")).toBeVisible();
    expect(
      rootRow?.querySelector("[data-discussion-file-header]"),
    ).toBeVisible();
    expect(
      rootRow?.querySelector("[data-conversation-image-preview]"),
    ).toBeVisible();
    // A highlighted line splits into tokens; check its complete visible text.
    expect(before[0]).toHaveTextContent("return subtotal;");
    expect(before[0]).toHaveTextContent("sumItems(items);");
    const excerpt = within(before[0]).getByText(
      (_, node) =>
        node?.classList.contains("gd-code") === true &&
        node.textContent === "return withDiscount(subtotal);",
    );
    const body = within(before[0]).getByText("Please test the discount.");
    expect(
      excerpt.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(before[1]).toHaveTextContent("hosted words");
    expect(before[2]).toHaveTextContent("pushed 1 commit");
    const toggle = screen.getByRole("button", { name: "Discussion only" });
    const all = screen.getByRole("button", { name: "All activity" });
    expect(all).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(all).toHaveAttribute("aria-pressed", "false");
    expect(within(timeline).getAllByRole("listitem")).toHaveLength(3);
    expect(
      screen.queryByRole("button", { name: "pushed 1 commit" }),
    ).toBeNull();
    expect(excerpt).toBeVisible();
    fireEvent.click(all);
    expect(all).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByRole("button", { name: "pushed 1 commit" }),
    ).toBeVisible();
  });

  it("copies the specific posted GitLab Conversation comment, not the MR", async () => {
    const user = userEvent.setup();
    const url =
      "https://gitlab.example.test/group/subgroup/project/-/merge_requests/7";
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Feed
          provider="gitlab"
          pr={{
            ...PR,
            url,
            comments: [row({ id: "12345", body: "Hosted comment" })],
          }}
          onQuote={vi.fn()}
        />
      </QueryClientProvider>,
    );
    await user.click(screen.getByRole("button", { name: "Comment actions" }));
    await user.click(
      await screen.findByRole("menuitem", { name: "Copy link" }),
    );
    await waitFor(async () =>
      expect(await navigator.clipboard.readText()).toBe(`${url}#note_12345`),
    );
  });

  it("copies the reply's own GitLab anchor in a diff discussion", async () => {
    const user = userEvent.setup();
    const url = "https://gitlab.example.test/group/project/-/merge_requests/7";
    render(
      <QueryClientProvider client={new QueryClient()}>
        <GitLabReviewUrl value={url}>
          <ReviewThreadCard
            thread={{
              ...inline,
              comments: [
                row({ id: "992", body: "Root comment" }),
                row({ id: "993", body: "Reply comment" }),
              ],
            }}
            provider="gitlab"
            compact
            expanded
            onToggleExpand={vi.fn()}
          />
        </GitLabReviewUrl>
      </QueryClientProvider>,
    );
    await user.click(
      screen.getAllByRole("button", { name: "Comment actions" })[1],
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Copy link" }),
    );
    await waitFor(async () =>
      expect(await navigator.clipboard.readText()).toBe(`${url}#note_993`),
    );
  });

  it("declines to invent a link for an unposted comment or unverified MR URL", () => {
    const url =
      "https://gitlab.example.test/group/project/-/merge_requests/7?tab=changes#old";
    expect(gitLabReviewCommentLink(url, { id: "5" })).toBe(
      "https://gitlab.example.test/group/project/-/merge_requests/7#note_5",
    );
    expect(
      gitLabReviewCommentLink(url, { id: "optimistic:1" }),
    ).toBeUndefined();
    expect(gitLabReviewCommentLink(url, { id: "0" })).toBeUndefined();
    expect(
      gitLabReviewCommentLink(url, { id: "5", postToken: "pending" }),
    ).toBeUndefined();
    expect(
      gitLabReviewCommentLink("https://example.test/pull/1", { id: "5" }),
    ).toBeUndefined();
  });

  it("shows deduplicated participants for a collapsed Conversation discussion", () => {
    const thread = {
      ...inline,
      comments: [
        row({ id: "first", author: "maya", body: "First comment" }),
        row({ id: "second", author: "maya", body: "Follow-up" }),
        row({ id: "third", author: "alex", body: "Reply" }),
      ],
    };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ReviewThreadCard
          thread={thread}
          timeline
          expanded={false}
          onToggleExpand={vi.fn()}
        />
      </QueryClientProvider>,
    );
    const toggle = screen.getByRole("button", {
      name: "Expand discussion by @maya, @alex",
    });
    expect(toggle).toHaveTextContent("MA");
    expect(screen.queryByText("Follow-up")).toBeNull();
  });

  it("restores the same reply draft when the inline renderer remounts", async () => {
    const client = new QueryClient();
    function view(mode: string) {
      return (
        <QueryClientProvider client={client}>
          <MrDocumentDraftScope id="draft-across-inline-views">
            <ReviewThreadCard
              key={mode}
              thread={inline}
              compact
              expanded
              onReply={vi.fn()}
              onToggleExpand={vi.fn()}
            />
          </MrDocumentDraftScope>
        </QueryClientProvider>
      );
    }
    const result = render(view("diff"));
    fireEvent.click(screen.getByRole("button", { name: "Reply…" }));
    const field = await screen.findByLabelText("Reply to review thread");
    fireEvent.change(field, { target: { value: "Retain this draft" } });
    expect(field).toHaveValue("Retain this draft");
    result.rerender(view("full"));
    expect(await screen.findByLabelText("Reply to review thread")).toHaveValue(
      "Retain this draft",
    );
  });

  it("does not synthesize a diff for an outdated anchor", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Feed
          threads={[{ ...inline, isOutdated: true, diffHunk: "" }]}
          fileDiffLookup={() => diff}
          onQuote={() => undefined}
        />
      </QueryClientProvider>,
    );
    expect(screen.getByText("Please test the discount.")).toBeVisible();
    expect(screen.getByText("Outdated")).toBeVisible();
    expect(
      screen.getByRole("list", { name: "Discussion timeline" }),
    ).not.toHaveTextContent("return withDiscount");
  });
});

describe("GitLab MR discussion upload images", () => {
  const path = "/uploads/0123456789abcdef0123456789abcdef/shot.png";
  const mentions: MentionSource = {
    refs: { provider: "gitlab", repoPath: "/repos/example", lens: "origin" },
    triggers: [],
    ghHost: null,
    prNoun: "merge request",
    onActive: vi.fn(),
    query: () => ({ items: [], loading: false, isError: false }),
  };
  const pr = {
    ...PR,
    comments: [row({ id: "shot", body: `![Screenshot](${path})` })],
  };
  it("renders the authenticated attachment bytes inline in a conversation", async () => {
    vi.mocked(glabHostedImage).mockResolvedValue({
      bytes: { base64: "AAAA", mime: "image/png", size: 3, tooLarge: false },
      unavailable: null,
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Feed onQuote={vi.fn()} pr={pr} provider="gitlab" mentions={mentions} />
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(screen.getByAltText("Screenshot")).toHaveAttribute(
        "src",
        "data:image/png;base64,AAAA",
      ),
    );
    expect(glabHostedImage).toHaveBeenCalledWith(
      "/repos/example",
      path,
      expect.any(AbortSignal),
    );
  });
  it("shows a GitLab-specific failure when the attachment can't be read", async () => {
    vi.mocked(glabHostedImage).mockResolvedValue({
      bytes: null,
      unavailable: "failed",
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Feed onQuote={vi.fn()} pr={pr} provider="gitlab" mentions={mentions} />
      </QueryClientProvider>,
    );
    expect(
      await screen.findByText(/Couldn't load from GitLab/),
    ).toBeInTheDocument();
  });
});
