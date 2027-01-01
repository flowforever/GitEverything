import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { WorkDiscussionCount } from "@/features/mywork/WorkItemMetadata";
import type { BitbucketDiscussionState } from "@/lib/git/bitbucket-discussion-state";
import {
  bitbucketDiscussionBatch,
  qualifyBitbucketCounts,
  useWorkDiscussionCounts,
} from "@/lib/git/queries/work-discussion-counts";
import { invoke } from "@/lib/tauri/invoke";

const bridge = vi.hoisted(() => ({
  state: null as BitbucketDiscussionState | null,
}));
vi.mock("@/lib/git/bitbucket-discussion-state", () => ({
  useBitbucketDiscussionState: () => bridge.state,
}));
vi.mock("@/lib/git/queries/github-work", () => ({
  GITHUB_WORK_KEY: ["github-work"],
  useGitHubWorkAccounts: () => ({ data: [] }),
}));
vi.mock("@/lib/git/queries/gitlab-work", () => ({
  GITLAB_WORK_KEY: ["gitlab-work"],
  useGitLabWorkAccounts: () => ({ data: [] }),
}));
vi.mock("@/lib/tauri/invoke", () => ({ invoke: vi.fn() }));

const url = "https://bitbucket.org/team/project/pull-requests/42";
const viewer = "{12345678-1234-1234-1234-123456789abc}";
const nextViewer = "{22345678-1234-1234-1234-123456789abc}";
const updatedOn = "2026-01-01T12:00:00.123456+00:00";
function row(generation = "7", viewerUuid = viewer) {
  return {
    provider: "bitbucket" as const,
    isPullRequest: true,
    url,
    updatedAt: "2026-01-01T12:00:00.123Z",
    bitbucketDiscussionSource: { generation, viewerUuid, updatedOn },
  };
}
function Badge({ source }: { source: ReturnType<typeof row> }) {
  const counts = useWorkDiscussionCounts([source], new Set([source.url]));
  return <WorkDiscussionCount count={counts.get(url)} />;
}
function withClient(client: QueryClient, source: ReturnType<typeof row>) {
  return (
    <QueryClientProvider client={client}>
      <Badge source={source} />
    </QueryClientProvider>
  );
}

describe("Bitbucket Detail-proved badge", () => {
  it("latest generation only, preserves raw revision and does not guess missing counts", () => {
    const state = { generation: "7", revision: "2", busy: false };
    const batch = bitbucketDiscussionBatch([row()], new Set([url]), state);
    expect(batch).toEqual({
      viewerUuid: viewer,
      generation: "7",
      revision: "2",
      rows: [{ url, updatedOn }],
    });
    expect(
      bitbucketDiscussionBatch([row()], new Set([url]), {
        ...state,
        generation: "8",
      }),
    ).toBeNull();
    expect(
      bitbucketDiscussionBatch(
        [row(), row("7", nextViewer)],
        new Set([url]),
        state,
      ),
    ).toBeNull();
    expect(bitbucketDiscussionBatch([row()], new Set(), state)).toBeNull();
    expect(
      bitbucketDiscussionBatch([row()], new Set([url]), {
        ...state,
        busy: true,
      }),
    ).toBeNull();
    expect(
      qualifyBitbucketCounts(
        batch!,
        [
          { url, count: 1, validForMs: 100 },
          { url: "https://evil.test", count: 2, validForMs: 100 },
        ],
        500,
      ),
    ).toEqual([{ url, count: 1, expiresAt: 600 }]);
    expect(
      qualifyBitbucketCounts(
        batch!,
        [
          { url, count: 1, validForMs: 100 },
          { url, count: 2, validForMs: 100 },
        ],
        500,
      ),
    ).toEqual([]);
  });

  it("shows one discussion, immediately hides it during account replacement, ignores an old in-flight result", async () => {
    bridge.state = { generation: "7", revision: "1", busy: false };
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const pending: ((value: unknown) => void)[] = [];
    vi.mocked(invoke).mockImplementation(
      () => new Promise((resolve) => pending.push(resolve)) as never,
    );
    const { rerender, unmount } = render(withClient(client, row()));
    await waitFor(() => expect(pending).toHaveLength(1));
    expect(
      screen.getByRole("img", { name: "Discussion threads: Not available" }),
    ).toBeVisible();
    await act(async () => pending[0]([{ url, count: 1, validForMs: 30_000 }]));
    expect(
      await screen.findByRole("img", { name: "1 discussion thread" }),
    ).toBeVisible();

    // Receipt invalidation refetches, then a different account (including same
    // display name) retires both the result and its already in-flight query.
    bridge.state = { generation: "7", revision: "2", busy: false };
    rerender(withClient(client, row()));
    await waitFor(() => expect(pending).toHaveLength(2));
    bridge.state = { generation: "7", revision: "3", busy: true };
    rerender(withClient(client, row()));
    expect(
      screen.getByRole("img", { name: "Discussion threads: Not available" }),
    ).toBeVisible();
    await act(async () => pending[1]([{ url, count: 99, validForMs: 30_000 }]));
    expect(
      screen.getByRole("img", { name: "Discussion threads: Not available" }),
    ).toBeVisible();

    bridge.state = { generation: "8", revision: "4", busy: false };
    rerender(withClient(client, row()));
    expect(
      screen.getByRole("img", { name: "Discussion threads: Not available" }),
    ).toBeVisible();
    expect(invoke).toHaveBeenCalledTimes(2);
    rerender(withClient(client, row("8", nextViewer)));
    await waitFor(() => expect(pending).toHaveLength(3));
    expect(invoke).toHaveBeenLastCalledWith(
      "forge_bb_cached_discussion_counts",
      expect.objectContaining({
        generation: "8",
        viewerUuid: nextViewer,
        revision: "4",
        rows: [{ url, updatedOn }],
      }),
    );
    await act(async () => pending[2]([{ url, count: 0, validForMs: 30_000 }]));
    expect(
      await screen.findByRole("img", { name: "0 discussion threads" }),
    ).toBeVisible();
    unmount();
    client.clear();
    vi.clearAllMocks();
  });

  it("retires an expired receipt without polling or guessing zero", async () => {
    bridge.state = { generation: "7", revision: "9", busy: false };
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    vi.mocked(invoke).mockResolvedValue([
      { url, count: 1, validForMs: 300 },
    ] as never);
    const { unmount } = render(withClient(client, row()));
    expect(
      await screen.findByRole("img", { name: "1 discussion thread" }),
    ).toBeVisible();
    expect(
      await screen.findByRole(
        "img",
        { name: "Discussion threads: Not available" },
        { timeout: 1000 },
      ),
    ).toBeVisible();
    expect(invoke).toHaveBeenCalledTimes(1);
    unmount();
    client.clear();
    vi.clearAllMocks();
  });
});
