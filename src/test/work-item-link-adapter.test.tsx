import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Markdown } from "@/components/markdown/markdown";
import { BranchJiraBadge } from "@/features/actions/BranchJiraBadge";
import { JiraRefRow } from "@/features/issues/JiraRefRow";
import { ReviewJiraText } from "@/features/issues/ReviewJiraLinks";
import {
  hostWorkItemLinks,
  JIRA_LINK_PROVIDER_ID,
} from "@/lib/extensions/work-item-link-adapter";
import { useRepoStatus } from "@/lib/git/queries";
import { extractJiraKeys } from "@/lib/jira/keys";
import { useJiraIssues, useJiraLink } from "@/lib/jira/queries";
import {
  jiraPlainTextSegments,
  linkifyReviewJiraHtml,
  ReviewJiraLinks,
} from "@/lib/jira/review-links";
import { __resetNavHistoryForTests } from "@/lib/stores/nav-history";
import { useUiStore } from "@/lib/stores/ui";

vi.mock("@/lib/jira/queries", async (original) => ({
  ...(await original<typeof import("@/lib/jira/queries")>()),
  useJiraLink: vi.fn(),
  useJiraIssues: vi.fn(),
}));

vi.mock("@/lib/git/queries", async (original) => ({
  ...(await original<typeof import("@/lib/git/queries")>()),
  useRepoStatus: vi.fn(),
}));

const site = "https://jira.fixture.test:8443/context";
const repo = "/synthetic/repo";
const sources = [
  { label: "title", text: "Fix WEB-2 and web-1; XWEB-5 WEB-6a WEB-7.0" },
  { label: "description", text: "WEB-1, WEB-3; OPS-3" },
  { label: "branch name", text: "feature_WEB-2_WEB-4" },
];
const client = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false } } });
function link(projectKey: string) {
  return { siteHost: site, projectKey, projectName: projectKey };
}
beforeEach(() => {
  vi.clearAllMocks();
  useUiStore.setState(useUiStore.getInitialState(), true);
  __resetNavHistoryForTests();
  vi.mocked(useJiraIssues).mockReturnValue({
    data: [],
  } as unknown as ReturnType<typeof useJiraIssues>);
});
afterEach(cleanup);

describe("host Jira work-item link contribution", () => {
  it("preserves the legacy exact linked project grammar and first-source order", () => {
    const text = sources.map((row) => row.text).join(" ");
    expect(extractJiraKeys(text, "WEB")).toEqual([
      "WEB-2",
      "WEB-1",
      "WEB-3",
      "WEB-4",
    ]);
    const references = hostWorkItemLinks.projectReferences(
      JIRA_LINK_PROVIDER_ID,
      "WEB",
      sources,
    );
    expect(references).toEqual([
      {
        providerId: "ge.jira",
        kind: "jira",
        key: "WEB-2",
        sourceLabel: "title",
      },
      {
        providerId: "ge.jira",
        kind: "jira",
        key: "WEB-1",
        sourceLabel: "title",
      },
      {
        providerId: "ge.jira",
        kind: "jira",
        key: "WEB-3",
        sourceLabel: "description",
      },
      {
        providerId: "ge.jira",
        kind: "jira",
        key: "WEB-4",
        sourceLabel: "branch name",
      },
    ]);
    expect(
      hostWorkItemLinks.projectReferences(JIRA_LINK_PROVIDER_ID, null, sources),
    ).toEqual([]);
    expect(
      hostWorkItemLinks.projectReferences("fixture.ge.jira", "WEB", sources),
    ).toEqual([]);
    expect(hostWorkItemLinks.projectKeys("ge.jira.evil", text, "WEB")).toEqual(
      [],
    );
    const untrustedResolver = vi.fn(() => site);
    expect(
      hostWorkItemLinks.reviewText(
        "fixture.ge.jira",
        "WEB-2",
        untrustedResolver,
        "plain",
      ),
    ).toEqual([{ text: "WEB-2" }]);
    expect(untrustedResolver).not.toHaveBeenCalled();
  });

  it("uses the actual Jira reference row with unchanged cached title, attribution, exact repo query and navigation", () => {
    const current = link("WEB");
    vi.mocked(useJiraLink).mockReturnValue({ data: current } as ReturnType<
      typeof useJiraLink
    >);
    vi.mocked(useJiraIssues).mockReturnValue({
      data: [
        { key: "WEB-3", summary: "Fixture issue" },
        { key: "OPS-3", summary: "Wrong project" },
      ],
    } as unknown as ReturnType<typeof useJiraIssues>);
    useUiStore.getState().openRepo({ root: repo, name: "Synthetic" });
    useUiStore.getState().setRepoTab("issues");
    useUiStore.getState().selectIssue({ kind: "jira", id: "WEB-1" });
    const before = useUiStore.getState().navHistory.entries.length;
    render(<JiraRefRow repoPath={repo} sources={sources} />);
    expect(vi.mocked(useJiraIssues)).toHaveBeenLastCalledWith(
      repo,
      current,
      "all",
    );
    const rows = screen.getAllByRole("button");
    expect(rows.map((row) => row.textContent)).toEqual([
      "WEB-2",
      "WEB-1",
      "WEB-3Fixture issue",
      "WEB-4",
    ]);
    expect(rows[0]).toHaveAttribute("title", "WEB-2 — referenced in the title");
    expect(rows[2]).toHaveAttribute(
      "title",
      "WEB-3 Fixture issue — referenced in the description",
    );
    expect(screen.queryByText("Wrong project")).toBeNull();
    fireEvent.click(rows[2]!);
    expect(useUiStore.getState().selectedIssue).toEqual({
      kind: "jira",
      id: "WEB-3",
    });
    expect(useUiStore.getState().repoTab).toBe("issues");
    expect(useUiStore.getState().navHistory.entries.length).toBe(before + 1);
  });

  it("no linked project or references: no row and no enabled Jira issue query; changing project does not reuse wrong project references", () => {
    vi.mocked(useJiraLink).mockReturnValue({ data: undefined } as ReturnType<
      typeof useJiraLink
    >);
    const { rerender } = render(
      <JiraRefRow repoPath={repo} sources={sources} />,
    );
    expect(screen.queryByRole("button")).toBeNull();
    expect(useJiraIssues).toHaveBeenLastCalledWith(repo, null, "all");
    const other = link("OTHER");
    vi.mocked(useJiraLink).mockReturnValue({ data: other } as ReturnType<
      typeof useJiraLink
    >);
    rerender(<JiraRefRow repoPath={repo} sources={sources} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(useJiraIssues).toHaveBeenLastCalledWith(repo, null, "all");
    const ops = link("OPS");
    vi.mocked(useJiraLink).mockReturnValue({ data: ops } as ReturnType<
      typeof useJiraLink
    >);
    rerender(<JiraRefRow repoPath={repo} sources={sources} />);
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "OPS-3" })).toBeVisible();
    expect(useJiraIssues).toHaveBeenLastCalledWith(repo, ops, "all");
  });

  it("actual branch badge retains first linked project key, additional count and Issues route; detached branch has no link", () => {
    vi.mocked(useJiraLink).mockReturnValue({ data: link("WEB") } as ReturnType<
      typeof useJiraLink
    >);
    vi.mocked(useRepoStatus).mockReturnValue({
      data: { branch: { name: "feature_web-4_WEB-5_OPS-8" } },
    } as unknown as ReturnType<typeof useRepoStatus>);
    useUiStore.getState().openRepo({ root: repo, name: "Synthetic" });
    const { rerender } = render(<BranchJiraBadge repoPath={repo} />);
    expect(useRepoStatus).toHaveBeenCalledWith(repo);
    const button = screen.getByRole("button");
    expect(button).toHaveAttribute(
      "title",
      "WEB-4, WEB-5 — referenced in the branch name, view in Issues",
    );
    expect(button.textContent).toBe("WEB-4+1");
    fireEvent.click(button);
    expect(useUiStore.getState().selectedIssue).toEqual({
      kind: "jira",
      id: "WEB-4",
    });
    expect(useUiStore.getState().repoTab).toBe("issues");
    vi.mocked(useRepoStatus).mockReturnValue({
      data: { branch: { name: null } },
    } as unknown as ReturnType<typeof useRepoStatus>);
    rerender(<BranchJiraBadge repoPath={repo} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(useJiraIssues).not.toHaveBeenCalled();
  });

  it("actual Review title and sanitized Markdown use only host-resolved exact site; denied/unknown keys stay readable", () => {
    const resolveSite = vi.fn((key: string) =>
      key.startsWith("WEB-") ? site : undefined,
    );
    const openInBrowser = vi.fn();
    const preview = vi.fn();
    const context = { resolveSite, openInBrowser, preview, leave: vi.fn() };
    render(
      <QueryClientProvider client={client()}>
        <ReviewJiraLinks.Provider value={context}>
          <section aria-label="title">
            <ReviewJiraText text="web-2 OPS-3 `WEB-4` https://example.test/WEB-5" />
          </section>
          <section aria-label="body">
            <Markdown>
              {"WEB-6 OPS-7 `WEB-8` [WEB-9](https://example.test/WEB-9)"}
            </Markdown>
          </section>
        </ReviewJiraLinks.Provider>
      </QueryClientProvider>,
    );
    const title = within(screen.getByRole("region", { name: "title" }));
    const body = within(screen.getByRole("region", { name: "body" }));
    expect(title.getByRole("link", { name: "web-2" })).toHaveAttribute(
      "href",
      site + "/browse/WEB-2",
    );
    expect(title.queryByRole("link", { name: "OPS-3" })).toBeNull();
    expect(title.queryByRole("link", { name: "WEB-4" })).toBeNull();
    expect(body.getByRole("link", { name: "WEB-6" })).toHaveAttribute(
      "href",
      site + "/browse/WEB-6",
    );
    expect(body.queryByRole("link", { name: "OPS-7" })).toBeNull();
    expect(body.queryByRole("link", { name: "WEB-8" })).toBeNull();
    expect(body.getByRole("link", { name: "WEB-9" })).toHaveAttribute(
      "href",
      "https://example.test/WEB-9",
    );
    expect(openInBrowser).not.toHaveBeenCalled();
    expect(preview).not.toHaveBeenCalled();
    fireEvent.click(title.getByRole("link", { name: "web-2" }));
    expect(openInBrowser).toHaveBeenCalledExactlyOnceWith(
      site + "/browse/WEB-2",
    );
    expect(useJiraIssues).not.toHaveBeenCalled();
  });

  it("keeps exact legacy plain-text spans and strips injected Jira link marker before host-owned Markdown projection", () => {
    const text =
      "web-1 `WEB-2` https://foo.test/WEB-3 [WEB-4](https://foo.test) OPS-6";
    const expected = ["WEB-1", "OPS-6"];
    const parts = jiraPlainTextSegments(text, "WEB");
    expect(parts.map((x) => x.text).join("")).toBe(text);
    expect(parts.flatMap((x) => (x.key ? [x.key] : []))).toEqual(expected);
    const html =
      '<p><a data-review-jira-key="WEB-9" href="https://example.test">WEB-9</a> <code>WEB-8</code> WEB-1 OPS-2</p>';
    const result = linkifyReviewJiraHtml(html, (key) =>
      key.startsWith("WEB-") ? site : undefined,
    );
    const node = document.createElement("div");
    node.innerHTML = result;
    expect(node.querySelectorAll("[data-review-jira-key]")).toHaveLength(1);
    expect(node.querySelector("[data-review-jira-key]")).toHaveAttribute(
      "href",
      site + "/browse/WEB-1",
    );
    expect(node.querySelector("a")?.getAttribute("href")).toBe(
      "https://example.test",
    );
    expect(node.querySelector("code")?.textContent).toBe("WEB-8");
    expect(node.textContent).toContain("OPS-2");
  });
});
