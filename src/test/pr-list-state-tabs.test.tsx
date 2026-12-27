import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ComponentProps, type ReactElement, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConversationListPanel } from "@/features/conversations/ConversationListPanel";
import { IssuesPanel } from "@/features/issues/IssuesPanel";
import { PullRequestsPanel } from "@/features/pulls/PullRequestsPanel";
import {
  forgeIssueList,
  forgePrListPage,
  forgeStatus,
  type PrStateFilter,
} from "@/lib/git/api";
import { gitlabWorkMrStatuses } from "@/lib/git/api/gitlab-work";
import type {
  ForgeImplemented,
  ForgeStatus,
  IssueInfo,
  PrInfo,
} from "@/lib/git/types";
import { type LocalPr, listLocalPrs } from "@/lib/pulls/local";
import { loadSettings } from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { useUiStore } from "@/lib/stores/ui";

vi.mock("@/lib/settings/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/settings/api")>()),
  loadSettings: vi.fn(),
}));
// The forge probe never answers, so the panel stays in its pending window.
vi.mock("@/lib/git/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/git/api")>()),
  forgeStatus: vi.fn(() => new Promise(() => undefined)),
  forgePrListPage: vi.fn(),
  forgeIssueList: vi.fn(),
}));
vi.mock("@/lib/git/api/gitlab-work", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/git/api/gitlab-work")>()),
  gitlabWorkMrStatuses: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/pulls/local", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pulls/local")>()),
  listLocalPrs: vi.fn(),
}));

type Local = { id: string; title: string };
type Remote = { number: number; title: string };
type PanelProps = ComponentProps<
  typeof ConversationListPanel<Local, Remote, string>
>;

const PR_TABS: readonly PrStateFilter[] = ["open", "merged", "unmerged"];
const PR_LABELS: Record<PrStateFilter, string> = {
  open: "Open",
  merged: "Merged",
  unmerged: "Closed",
  closed: "Closed",
};

const noop = () => undefined;

/** A settled, ready, empty list: both sections draw their empty copy. The
 *  state props stay out, so each harness's S infers from its own state. */
function baseProps(): Omit<
  PanelProps,
  "stateFilter" | "onStateFilter" | "stateOptions"
> {
  return {
    repoPath: "C:/repo",
    feature: "pull requests",
    newMenu: {
      ghLabel: "Pull request…",
      ghDisabled: false,
      onGh: noop,
      localLabel: "Local pull request…",
      onLocal: noop,
    },
    filterSlot: null,
    filterRef: { current: null },
    filterText: "",
    onFilterText: noop,
    onListKeyDown: noop,
    stateLocal: [],
    visibleLocal: [],
    localKey: (l) => l.id,
    isLocalActive: () => false,
    onSelectLocal: noop,
    renderLocalRow: (l) => l.title,
    archivedLocalCount: 0,
    showArchived: false,
    onToggleArchived: noop,
    localCollapsed: false,
    remoteCollapsed: false,
    onToggleLocal: noop,
    onToggleRemote: noop,
    ghPending: false,
    ghProbeFailed: false,
    ghReady: true,
    listPending: false,
    stateRemote: [],
    visibleRemote: [],
    remoteKey: (r) => String(r.number),
    isRemoteActive: () => false,
    onSelectRemote: noop,
    onRemoteHover: noop,
    renderRemoteRow: (r) => r.title,
    remoteSkeletonRows: 2,
    remoteFetching: false,
    localNoun: "pull requests",
    remoteNoun: "pull requests",
  };
}

/** The PR panel's shape, with the tab held in real state so aria-pressed
 *  follows a click; `picks` records every onStateFilter call. */
function PrHarness({
  picks,
  fullWidth,
}: {
  picks: PrStateFilter[];
  fullWidth?: boolean;
}) {
  const [state, setState] = useState<PrStateFilter>("open");
  return (
    <ConversationListPanel
      {...baseProps()}
      fullWidth={fullWidth}
      remoteLabel="GitLab"
      stateFilter={state}
      onStateFilter={(s) => {
        picks.push(s);
        setState(s);
      }}
      stateOptions={{
        values: PR_TABS,
        labels: PR_LABELS,
        groupLabel: "Pull request state",
      }}
    />
  );
}

function IssueHarness() {
  const [state, setState] = useState<"open" | "closed">("open");
  return (
    <ConversationListPanel
      {...baseProps()}
      feature="issues"
      localNoun="issues"
      remoteNoun="issues"
      stateFilter={state}
      onStateFilter={setState}
    />
  );
}

afterEach(cleanup);

/** Renders, then flushes the update Base UI's ScrollArea schedules after mount,
 *  so it lands inside act() rather than warning. */
async function renderSettled(ui: ReactElement) {
  const result = render(ui);
  await act(async () => undefined);
  return result;
}

describe("PR list state tabs", () => {
  it("puts controls first in the full-width repository list", async () => {
    await renderSettled(<PrHarness picks={[]} fullWidth />);
    expect(screen.queryByText("Repository / GitLab")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
    expect(
      screen.getByRole("group", { name: "Pull request state" }),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "New" })).toBeVisible();
  });

  it("moves the visible selection check when the full-width filter is changed", async () => {
    const user = userEvent.setup();
    await renderSettled(<PrHarness picks={[]} fullWidth />);
    const group = screen.getByRole("group", { name: "Pull request state" });
    const open = within(group).getByRole("button", { name: "Open" });
    const merged = within(group).getByRole("button", { name: "Merged" });
    const closed = within(group).getByRole("button", { name: "Closed" });
    const check = (button: HTMLElement) =>
      button.querySelector('svg[aria-hidden="true"]');

    expect(check(open)).toBeInTheDocument();
    expect(check(open)).not.toHaveClass("invisible");
    expect(check(merged)).toHaveClass("invisible");
    expect(check(closed)).toHaveClass("invisible");

    merged.focus();
    await user.keyboard("{Enter}");
    expect(merged).toHaveAttribute("aria-pressed", "true");
    expect(check(merged)).not.toHaveClass("invisible");
    expect(check(open)).toHaveClass("invisible");
    expect(check(closed)).toHaveClass("invisible");

    await user.click(closed);
    expect(closed).toHaveAttribute("aria-pressed", "true");
    expect(check(closed)).not.toHaveClass("invisible");
    expect(check(merged)).toHaveClass("invisible");
  });

  it("renders Open | Merged | Closed in a named group, Open pressed", async () => {
    await renderSettled(<PrHarness picks={[]} />);
    const group = screen.getByRole("group", { name: "Pull request state" });
    const tabs = within(group).getAllByRole("button");
    expect(tabs.map((b) => b.textContent)).toEqual([
      "Open",
      "Merged",
      "Closed",
    ]);
    expect(tabs.map((b) => b.getAttribute("aria-pressed"))).toEqual([
      "true",
      "false",
      "false",
    ]);
  });

  it("sends the wire value on click and moves aria-pressed with the tab", async () => {
    const user = userEvent.setup();
    const picks: PrStateFilter[] = [];
    render(<PrHarness picks={picks} />);
    const group = screen.getByRole("group", { name: "Pull request state" });

    await user.click(within(group).getByRole("button", { name: "Merged" }));
    expect(picks).toEqual(["merged"]);
    expect(
      within(group).getByRole("button", { name: "Merged" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(within(group).getByRole("button", { name: "Open" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    await user.click(within(group).getByRole("button", { name: "Closed" }));
    expect(picks).toEqual(["merged", "unmerged"]);
    expect(
      within(group).getByRole("button", { name: "Closed" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("names the tab's label in the empty copy, never the wire value", async () => {
    const user = userEvent.setup();
    render(<PrHarness picks={[]} />);
    const group = screen.getByRole("group", { name: "Pull request state" });
    expect(screen.getByText("No open pull requests.")).toBeInTheDocument();
    expect(
      screen.getByText("No open local pull requests."),
    ).toBeInTheDocument();

    await user.click(within(group).getByRole("button", { name: "Merged" }));
    expect(screen.getByText("No merged pull requests.")).toBeInTheDocument();
    expect(
      screen.getByText("No merged local pull requests."),
    ).toBeInTheDocument();

    await user.click(within(group).getByRole("button", { name: "Closed" }));
    expect(screen.getByText("No closed pull requests.")).toBeInTheDocument();
    expect(
      screen.getByText("No closed local pull requests."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/unmerged/i)).toBeNull();
  });

  it("compacts New on a narrow header, keeping its accessible name", async () => {
    const { container } = await renderSettled(<PrHarness picks={[]} />);
    const newButton = screen.getByRole("button", { name: "New" });
    expect(newButton).toHaveAttribute("aria-label", "New");
    expect(newButton).toHaveAttribute("title", "New");
    expect(newButton).toHaveClass(
      "@max-[277px]/gd-prhead:*:data-[slot=new-label]:hidden",
    );
    const label = newButton.querySelector('[data-slot="new-label"]');
    expect(label?.textContent).toBe("New");
    // The container query reads the header box, never the row it styles.
    expect(
      container.querySelector(".\\@container\\/gd-prhead"),
    ).toContainElement(newButton);
  });
});

describe("issue list state tabs (no stateOptions)", () => {
  it("keeps the Open | Closed pair in an Issue state group", async () => {
    await renderSettled(<IssueHarness />);
    const group = screen.getByRole("group", { name: "Issue state" });
    const tabs = within(group).getAllByRole("button");
    expect(tabs.map((b) => b.textContent)).toEqual(["Open", "Closed"]);
    expect(screen.getByText("No open issues.")).toBeInTheDocument();
    expect(screen.getByText("No open local issues.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Local" })).toBeVisible();
    expect(screen.getByRole("button", { name: "GitHub" })).toBeVisible();
  });

  it("renders New unchanged, with no compact markup", async () => {
    const { container } = await renderSettled(<IssueHarness />);
    const newButton = screen.getByRole("button", { name: "New" });
    expect(newButton).not.toHaveAttribute("aria-label");
    expect(newButton).not.toHaveAttribute("title");
    expect(newButton.querySelector("[data-slot=new-label]")).toBeNull();
    expect(newButton.className).not.toContain("gd-prhead");
    expect(container.querySelector(".\\@container\\/gd-prhead")).toBeNull();
  });

  it("switches to Closed and says so in the empty copy", async () => {
    const user = userEvent.setup();
    render(<IssueHarness />);
    const group = screen.getByRole("group", { name: "Issue state" });
    await user.click(within(group).getByRole("button", { name: "Closed" }));
    expect(
      within(group).getByRole("button", { name: "Closed" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("No closed issues.")).toBeInTheDocument();
  });
});

const READY_GITHUB: ForgeStatus = {
  provider: "github",
  installed: true,
  authenticated: true,
  repo: "owner/repo",
  host: "github.com",
  login: "me",
  capabilities: {
    pullRequests: true,
    draftPrs: true,
    issues: true,
    labels: true,
    milestones: true,
    reactions: true,
    discussions: true,
    stars: true,
    ci: true,
    webhooks: true,
    approvals: true,
    securityFindings: true,
  },
  // Only the list read is built: every side read (CI, mergeability, review
  // state, scope filters) stays gated off, so the list call is the one to watch.
  implemented: { pullRequests: true } as ForgeImplemented,
};

function localPr(id: string, title: string, status: LocalPr["status"]) {
  return {
    id,
    title,
    body: "",
    base: "main",
    head: id,
    status,
    approved: false,
    labels: [],
    comments: [],
    createdAt: "2026-01-01T00:00:00Z",
  } satisfies LocalPr;
}

function renderPanel(listOnly = false) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <PullRequestsPanel repoPath="C:/repo" listOnly={listOnly} />
    </QueryClientProvider>,
  );
}

describe("PullRequestsPanel (real panel)", () => {
  afterEach(() => {
    vi.mocked(forgeStatus).mockImplementation(
      () => new Promise(() => undefined),
    );
  });

  it("opens the exact Repo MR row as one host-repository-iid document and deduplicates a repeated selection", async () => {
    const before = useUiStore.getState();
    const url = "https://git.test/group/sub/repo/-/merge_requests/42";
    const repo = "C:/repo";
    vi.mocked(loadSettings).mockResolvedValue(DEFAULT_SETTINGS);
    vi.mocked(forgeStatus).mockResolvedValue({
      ...READY_GITHUB,
      provider: "gitlab",
      host: "git.test",
    });
    vi.mocked(listLocalPrs).mockResolvedValue([]);
    vi.mocked(forgePrListPage).mockResolvedValue({
      capped: false,
      rows: [
        {
          number: 42,
          url,
          title: "Exact MR selection",
          baseRefName: "main",
          headRefName: "feature/source",
          isDraft: false,
          state: "OPEN",
          author: { login: "alice" },
          labels: [],
          createdAt: "",
          updatedAt: "2026-12-21T00:00:00Z",
          headSha: "",
        },
      ],
    });
    try {
      useUiStore.setState({
        repoPath: repo,
        repoName: "repo",
        workDocuments: { documents: [], activeId: null },
      });
      renderPanel(true);
      const clickRow = () =>
        userEvent.click(screen.getByText("Exact MR selection"));
      await screen.findByText("Exact MR selection");
      await clickRow();
      const assertExact = () => {
        const s = useUiStore.getState();
        expect(s.workDocuments.documents).toHaveLength(1);
        expect(s.workDocuments.activeId).toBe(
          JSON.stringify(["git.test", "group/sub/repo", 42]),
        );
        expect(s.workDocuments.documents[0]).toMatchObject({
          host: "git.test",
          repoFullName: "group/sub/repo",
          number: 42,
          repoPath: repo,
          url,
        });
        expect(s.selectedPr).toEqual({ kind: "remote", id: "42" });
      };
      await waitFor(assertExact);
      act(() =>
        useUiStore
          .getState()
          .openRepo({ root: repo, name: "repo" }, { tab: "pulls" }),
      );
      await waitFor(() =>
        expect(useUiStore.getState().workDocuments.activeId).toBe(
          JSON.stringify(["repository", repo.toLowerCase()]),
        ),
      );
      expect(useUiStore.getState().workDocuments.documents).toHaveLength(1);
      await clickRow();
      await waitFor(assertExact);
    } finally {
      cleanup();
      useUiStore.setState(before);
    }
  });

  it("shows target branch and My Works status semantics in Repo Detail", async () => {
    const url = "https://git.test/group/repo/-/merge_requests/42";
    vi.mocked(loadSettings).mockResolvedValue(DEFAULT_SETTINGS);
    vi.mocked(forgeStatus).mockResolvedValue({
      ...READY_GITHUB,
      provider: "gitlab",
      host: "git.test",
    });
    vi.mocked(listLocalPrs).mockResolvedValue([]);
    vi.mocked(forgePrListPage).mockResolvedValue({
      capped: false,
      rows: [
        {
          number: 42,
          url,
          title: "MR example",
          baseRefName: "release/next",
          headRefName: "feature/source",
          isDraft: false,
          state: "OPEN",
          author: { login: "alice" },
          labels: [{ name: "frontend" }],
          createdAt: "",
          updatedAt: "2026-12-21T00:00:00Z",
          headSha: "",
        },
      ],
    });
    vi.mocked(gitlabWorkMrStatuses).mockResolvedValue([
      { url, pipelineStatus: "success", approved: false, myReview: "lgtm" },
    ]);
    renderPanel(true);
    const branch = await screen.findByTitle("Target branch: release/next");
    expect(branch).toBeVisible();
    expect(
      branch.closest('[data-slot="work-updated"]')?.querySelector("time"),
    ).toBeVisible();
    expect(screen.queryByText("feature/source")).not.toBeInTheDocument();
    expect(await screen.findByText("Reviewed by me")).toBeVisible();
    expect(screen.queryByText("Approval requirements")).not.toBeInTheDocument();
    expect(
      screen.queryByTitle(/^Approval requirements:/),
    ).not.toBeInTheDocument();
    expect(screen.getAllByTitle("Pipeline: Passed").length).toBeGreaterThan(0);
  });

  it("keeps the sole provider list open despite a saved fold, with New Local still available", async () => {
    vi.mocked(loadSettings).mockResolvedValue({
      ...DEFAULT_SETTINGS,
      collapsedConversationSections: ["pulls:remote"],
    });
    vi.mocked(forgeStatus).mockResolvedValue(READY_GITHUB);
    vi.mocked(forgePrListPage).mockResolvedValue({ rows: [], capped: false });
    vi.mocked(listLocalPrs).mockResolvedValue([]);
    const user = userEvent.setup();
    renderPanel();

    expect(await screen.findByText("No open pull requests.")).toBeVisible();
    expect(screen.getByText("GitHub")).toBeVisible();
    expect(screen.queryByRole("button", { name: /^GitHub/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Local/ })).toBeNull();
    expect(screen.queryByText("No open local pull requests.")).toBeNull();
    screen.getByRole("button", { name: "New" }).focus();
    await user.keyboard("{ArrowDown}");
    expect(
      await screen.findByRole("menuitem", { name: "Local pull request…" }),
    ).toBeEnabled();
  });

  it("keeps both disclosures when a local pull request is on another status tab", async () => {
    vi.mocked(loadSettings).mockResolvedValue({
      ...DEFAULT_SETTINGS,
      collapsedConversationSections: ["pulls:remote"],
    });
    vi.mocked(forgeStatus).mockResolvedValue(READY_GITHUB);
    vi.mocked(forgePrListPage).mockResolvedValue({ rows: [], capped: false });
    vi.mocked(listLocalPrs).mockResolvedValue([
      localPr("archived", "Archived merged draft", "merged"),
    ]);
    renderPanel();

    expect(
      await screen.findByText("No open local pull requests."),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Local" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(screen.getByRole("button", { name: /^GitHub/ })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(screen.queryByText("No open pull requests.")).toBeNull();
  });

  it("files local rows per tab and sends unmerged for Closed", async () => {
    vi.mocked(loadSettings).mockResolvedValue(DEFAULT_SETTINGS);
    vi.mocked(forgeStatus).mockResolvedValue(READY_GITHUB);
    vi.mocked(forgePrListPage).mockResolvedValue({ rows: [], capped: false });
    vi.mocked(listLocalPrs).mockResolvedValue([
      localPr("l1", "Local open one", "open"),
      localPr("l2", "Local merged one", "merged"),
      localPr("l3", "Local closed one", "closed"),
    ]);
    const user = userEvent.setup();
    renderPanel();
    const states = () => vi.mocked(forgePrListPage).mock.calls.map((c) => c[1]);
    const shown = () =>
      ["Local open one", "Local merged one", "Local closed one"].filter(
        (t) => screen.queryByText(t) !== null,
      );

    await waitFor(() => expect(states()).toContain("open"));
    await waitFor(() => expect(shown()).toEqual(["Local open one"]));
    const group = screen.getByRole("group", { name: "Pull request state" });

    await user.click(within(group).getByRole("button", { name: "Merged" }));
    await waitFor(() => expect(states()).toContain("merged"));
    await waitFor(() => expect(shown()).toEqual(["Local merged one"]));

    await user.click(within(group).getByRole("button", { name: "Closed" }));
    await waitFor(() => expect(states()).toContain("unmerged"));
    await waitFor(() => expect(shown()).toEqual(["Local closed one"]));
    expect(states()).not.toContain("closed");
    expect([...new Set(states())]).toEqual(["open", "merged", "unmerged"]);
  });

  it("says merge requests for a repo saved as GitLab while the probe is pending", async () => {
    vi.mocked(loadSettings).mockResolvedValue({
      ...DEFAULT_SETTINGS,
      recentRepos: [
        {
          path: "C:/repo",
          name: "repo",
          lastOpenedAt: "2026-01-01T00:00:00Z",
          provider: "gitlab",
        },
      ],
    });
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <PullRequestsPanel repoPath="C:/repo" />
      </QueryClientProvider>,
    );
    expect(
      (await screen.findAllByText(/Loading merge requests/)).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText(/Loading pull requests/)).toBeNull();
  });
});

describe("Repo Forge list navigation contracts", () => {
  // Each actual panel mounts 100+ production rows and uses multiple real user
  // events. On the busy CI shard the default 5s timed out mid-journey, allowing
  // its late cleanup could remove the next test's DOM. Give these two integration
  // journeys a bounded independent budget; never retry a dispatched action.
  const journeyTimeout = 20_000;
  const renderTimeout = { timeout: 4_000 };
  const repo = "C:/repo";
  const host = "git.test";
  const slug = "group/sub/repo";
  const row = (number: number, state: string): IssueInfo => ({
    number,
    title: `${state} Item ${number}`,
    state,
    url: `https://${host}/${slug}/-/issues/${number}`,
    author: { login: "fixture-user" },
    labels: [{ name: "frontend" }],
    createdAt: "",
    updatedAt: "2026-12-21T00:00:00Z",
  });
  const mr = (number: number, state: string): PrInfo => ({
    ...row(number, state),
    url: `https://${host}/${slug}/-/merge_requests/${number}`,
    baseRefName: "main",
    headRefName: "feature/source",
    isDraft: false,
    headSha: "",
  });
  const setup = (kind: "issues" | "pulls") => {
    vi.mocked(loadSettings).mockResolvedValue(DEFAULT_SETTINGS);
    vi.mocked(forgeStatus).mockResolvedValue({
      ...READY_GITHUB,
      host,
      repo: slug,
      provider: "gitlab",
      implemented: { pullRequests: true, issues: true } as ForgeImplemented,
    });
    vi.mocked(listLocalPrs).mockResolvedValue([]);
    useUiStore.setState({
      repoPath: repo,
      repoName: "repo",
      repoTab: kind,
      workDocuments: { documents: [], activeId: null },
      selectedIssue: null,
      selectedPr: null,
    });
  };
  it(
    "paginates real Repo MR rows, filters loaded results, resets limit and opens the exact remote MR",
    async () => {
      const before = useUiStore.getState();
      const user = userEvent.setup();
      setup("pulls");
      vi.mocked(forgePrListPage).mockClear();
      vi.mocked(forgePrListPage).mockImplementation(
        async (_repo, state, limit) => ({
          capped: false,
          rows:
            state === "open"
              ? Array.from({ length: Math.min(limit ?? 100, 101) }, (_, i) =>
                  mr(i + 1, "OPEN"),
                )
              : [mr(301, state === "merged" ? "MERGED" : "CLOSED")],
        }),
      );
      try {
        renderPanel(true);
        await screen.findByText("OPEN Item 100", {}, renderTimeout);
        expect(screen.queryByText("OPEN Item 101")).toBeNull();
        expect(vi.mocked(forgePrListPage)).toHaveBeenCalledWith(
          repo,
          "open",
          100,
          "origin",
          null,
        );
        const loadMore = await screen.findByRole(
          "button",
          { name: /Load 100 more/ },
          renderTimeout,
        );
        expect(loadMore).toBeEnabled();
        await user.click(loadMore);
        await screen.findByText("OPEN Item 101", {}, renderTimeout);
        expect(vi.mocked(forgePrListPage)).toHaveBeenCalledWith(
          repo,
          "open",
          200,
          "origin",
          null,
        );
        expect(screen.getAllByText("OPEN Item 1")).toHaveLength(1);
        expect(
          screen.queryByRole("button", { name: /Load 100 more/ }),
        ).toBeNull();
        const search = screen.getByPlaceholderText(
          "Search by title, #, author, or label",
        );
        await user.type(search, "OPEN Item 101");
        await waitFor(() => {
          expect(search).toHaveValue("OPEN Item 101");
          expect(screen.queryByText("OPEN Item 100")).toBeNull();
          expect(screen.getByText("OPEN Item 101")).toBeVisible();
        }, renderTimeout);
        await user.clear(search);
        await waitFor(() => {
          expect(search).toHaveValue("");
          expect(screen.getByText("OPEN Item 100")).toBeVisible();
          expect(screen.getByText("OPEN Item 101")).toBeVisible();
        }, renderTimeout);
        await user.click(screen.getByRole("button", { name: "Merged" }));
        await screen.findByText("MERGED Item 301", {}, renderTimeout);
        expect(vi.mocked(forgePrListPage)).toHaveBeenCalledWith(
          repo,
          "merged",
          100,
          "origin",
          null,
        );
        expect(screen.queryByText("OPEN Item 101")).toBeNull();
        await user.click(screen.getByText("MERGED Item 301"));
        expect(useUiStore.getState().workDocuments.documents[0]).toMatchObject({
          host,
          repoFullName: slug,
          number: 301,
          repoPath: repo,
          url: mr(301, "MERGED").url,
        });
      } finally {
        cleanup();
        useUiStore.setState(before);
      }
    },
    journeyTimeout,
  );
  it(
    "paginates real Repo Issues, filters loaded results, resets Closed and selects the exact issue",
    async () => {
      const before = useUiStore.getState();
      const user = userEvent.setup();
      setup("issues");
      vi.mocked(forgeIssueList).mockClear();
      vi.mocked(forgeIssueList).mockImplementation(
        async (_repo, state, limit) =>
          state === "open"
            ? Array.from({ length: Math.min(limit ?? 100, 101) }, (_, i) =>
                row(i + 1, "OPEN"),
              )
            : [row(401, "CLOSED")],
      );
      try {
        const client = new QueryClient({
          defaultOptions: { queries: { retry: false } },
        });
        render(
          <QueryClientProvider client={client}>
            <IssuesPanel repoPath={repo} />
          </QueryClientProvider>,
        );
        await screen.findByText("OPEN Item 100", {}, renderTimeout);
        expect(screen.queryByText("OPEN Item 101")).toBeNull();
        expect(vi.mocked(forgeIssueList)).toHaveBeenCalledWith(
          repo,
          "open",
          100,
          "origin",
          null,
        );
        const loadMore = await screen.findByRole(
          "button",
          { name: /Load 100 more/ },
          renderTimeout,
        );
        expect(loadMore).toBeEnabled();
        await user.click(loadMore);
        await screen.findByText("OPEN Item 101", {}, renderTimeout);
        expect(vi.mocked(forgeIssueList)).toHaveBeenCalledWith(
          repo,
          "open",
          200,
          "origin",
          null,
        );
        expect(screen.getAllByText("OPEN Item 1")).toHaveLength(1);
        expect(
          screen.queryByRole("button", { name: /Load 100 more/ }),
        ).toBeNull();
        const search = screen.getByPlaceholderText(
          "Search by title, #, author, or label",
        );
        await user.type(search, "OPEN Item 101");
        await waitFor(() => {
          expect(search).toHaveValue("OPEN Item 101");
          expect(screen.queryByText("OPEN Item 100")).toBeNull();
          expect(screen.getByText("OPEN Item 101")).toBeVisible();
        }, renderTimeout);
        await user.clear(search);
        await waitFor(() => {
          expect(search).toHaveValue("");
          expect(screen.getByText("OPEN Item 100")).toBeVisible();
          expect(screen.getByText("OPEN Item 101")).toBeVisible();
        }, renderTimeout);
        await user.click(screen.getByRole("button", { name: "Closed" }));
        await screen.findByText("CLOSED Item 401", {}, renderTimeout);
        expect(vi.mocked(forgeIssueList)).toHaveBeenCalledWith(
          repo,
          "closed",
          100,
          "origin",
          null,
        );
        expect(screen.queryByText("OPEN Item 101")).toBeNull();
        await user.click(screen.getByText("CLOSED Item 401"));
        expect(useUiStore.getState().selectedIssue).toEqual({
          kind: "remote",
          id: "401",
        });
        expect(useUiStore.getState().repoPath).toBe(repo);
      } finally {
        cleanup();
        useUiStore.setState(before);
      }
    },
    journeyTimeout,
  );
});
