import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import {
  ReviewJiraProvider,
  ReviewJiraText,
} from "@/features/issues/ReviewJiraLinks";
import { hostJiraReads } from "@/lib/extensions/jira-read-adapter";
import {
  changeJiraCredential,
  jiraCredentialScope,
} from "@/lib/jira/credential-scope";
import { useJiraIssue, useJiraIssues } from "@/lib/jira/queries";
import type { JiraIssueDetails } from "@/lib/jira/types";
import { installTransport } from "@/lib/transport";

const site = "https://adapter-fixture.example.test:8443/jira";
const link = { siteHost: site, projectKey: "APP", projectName: "App" };
const repo = "/fixture/JiraCheckout";
const stored = vi.hoisted(() => new Map<string, unknown>());
vi.mock("@/lib/jira/store", async (load) => ({
  ...(await load<typeof import("@/lib/jira/store")>()),
  getJiraCatalog: async () => ({
    connections: [
      {
        site: "https://adapter-fixture.example.test:8443/jira",
        kind: "data-center",
        name: "Fixture",
        accountId: "A",
        revision: "fixture",
      },
    ],
    defaultSite: null,
  }),
  getJiraProjects: async (host: string) => stored.get(host),
  storeJiraProjects: async (connection: { site: string }, value: unknown) => {
    stored.set(connection.site, value);
  },
}));

function issue(
  key: string,
  summary = "Exact synthetic ticket",
): JiraIssueDetails {
  return {
    key,
    summary,
    statusName: "In Review",
    statusCategory: "indeterminate",
    issueTypeName: "Story",
    issueTypeIconUrl: "",
    priorityName: "High",
    assignee: null,
    labels: ["regression"],
    createdAt: "",
    updatedAt: "",
    url: `${site}/browse/${key}`,
    storyPoints: 2.5,
    sprintName: "Sprint 7",
    sprintState: "active",
    parent: key === "APP-42" ? { key: "APP-11", summary: "Parent" } : null,
    components: ["UI"],
    fixVersions: ["1.0"],
    reporter: null,
    dueDate: null,
    resolutionName: null,
    descriptionMd: "Read-only synthetic description",
    comments: [],
    viewerAccountId: "A",
    timeTracking: null,
    worklogs: [],
    worklogsTotal: 0,
  };
}
const calls: Array<[string, Record<string, unknown> | undefined]> = [];
let response: (
  command: string,
  args: Record<string, unknown> | undefined,
) => unknown;
beforeEach(() => {
  calls.length = 0;
  stored.clear();
  response = (command, args) => {
    switch (command) {
      case "jira_issue_list":
        return [issue("APP-42")];
      case "jira_issue_view":
        return issue(
          String(args?.key),
          args?.key === "APP-11" ? "Exact parent ticket" : undefined,
        );
      case "jira_project_catalog":
        return {
          accountId: "A",
          projects: [{ id: "1", key: "APP", name: "App", avatarUrl: "" }],
        };
      default:
        throw new Error(`Unexpected fixture IPC: ${command}`);
    }
  };
  installTransport({
    async invoke<T>(command: string, args?: Record<string, unknown>) {
      calls.push([command, args]);
      return (await response(command, args)) as T;
    },
  });
});

function setup() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper };
}

it("routes the real Jira queue and shared detail query through fixed reads with exact cache keys and untouched field DTOs", async () => {
  const { client, wrapper } = setup();
  const { result, rerender } = renderHook(
    ({ state }: { state: "open" | "closed" }) => ({
      list: useJiraIssues(repo, link, state),
      detail: useJiraIssue(repo, link, "APP-42"),
    }),
    { initialProps: { state: "open" }, wrapper },
  );
  await waitFor(() =>
    expect(result.current.detail.data).toEqual(issue("APP-42")),
  );
  await waitFor(() =>
    expect(result.current.list.data).toEqual([issue("APP-42")]),
  );
  expect(
    client.getQueryData(["repo", repo, "jira-issues", site, "APP", "open"]),
  ).toEqual([issue("APP-42")]);
  expect(
    client.getQueryData(["repo", repo, "jira-issue", site, "APP-42"]),
  ).toEqual(issue("APP-42"));
  rerender({ state: "closed" });
  await waitFor(() =>
    expect(result.current.list.data).toEqual([issue("APP-42")]),
  );
  expect(calls).toEqual([
    ["jira_issue_list", { site, projectKey: "APP", state: "open" }],
    ["jira_issue_view", { site, key: "APP-42" }],
    ["jira_issue_list", { site, projectKey: "APP", state: "closed" }],
  ]);
  expect(Object.keys(hostJiraReads)).toEqual([
    "id",
    "authority",
    "contributes",
    "issueQueue",
    "issueDetail",
    "projectCatalog",
  ]);
  expect(Object.isFrozen(hostJiraReads)).toBe(true);
});

it("uses actual Review hover and parent UI with exact native project catalog and lazy issue reads", async () => {
  const { wrapper: Wrapper } = setup();
  render(
    <Wrapper>
      <ReviewJiraProvider repoPath={repo} requestIdentity="mr:42">
        <ReviewJiraText text="Inspect APP-42" />
      </ReviewJiraProvider>
    </Wrapper>,
  );
  const user = userEvent.setup();
  const anchor = await screen.findByRole("link", { name: "APP-42" });
  expect(anchor).toHaveAttribute("href", `${site}/browse/APP-42`);
  expect(calls).toEqual([["jira_project_catalog", { site }]]);
  expect(stored.get(site)).toMatchObject({
    accountId: "A",
    revision: "fixture",
    projects: [{ key: "APP", name: "App" }],
  });
  await user.hover(anchor);
  expect(
    await screen.findByRole("heading", { name: "Exact synthetic ticket" }),
  ).toBeVisible();
  expect(screen.getByText("Read-only synthetic description")).toBeVisible();
  await user.click(
    screen.getByRole("button", { name: "Parent ticket: APP-11" }),
  );
  expect(
    await screen.findByRole("heading", { name: "Exact parent ticket" }),
  ).toBeVisible();
  expect(calls).toEqual([
    ["jira_project_catalog", { site }],
    ["jira_issue_view", { site, key: "APP-42" }],
    ["jira_issue_view", { site, key: "APP-11" }],
  ]);
});

it("rejects late old-account data, preserves typed errors, and sends no credential or write IPC", async () => {
  const other = "late-jira-read-fixture.atlassian.net";
  const old = jiraCredentialScope(other);
  let finish: (value: JiraIssueDetails) => void = () => undefined;
  response = () =>
    new Promise<JiraIssueDetails>((resolve) => {
      finish = resolve;
    });
  const pending = hostJiraReads.issueDetail(other, old, "APP-42");
  const refusal = expect(pending).rejects.toThrow(
    "The Jira connection changed",
  );
  await act(async () => {
    await changeJiraCredential(other, "active", async () => undefined);
  });
  finish(issue("APP-42"));
  await refusal;
  await expect(
    hostJiraReads.issueQueue(other, old, "APP", "all"),
  ).rejects.toThrow("The Jira connection changed");
  expect(calls).toEqual([["jira_issue_view", { site: other, key: "APP-42" }]]);
  const fresh = jiraCredentialScope(other);
  response = () => {
    throw { kind: "jira", message: "403 fixture denied" };
  };
  await expect(
    hostJiraReads.issueQueue(other, fresh, "APP", "all"),
  ).rejects.toEqual({ kind: "jira", message: "403 fixture denied" });
  expect(calls).toEqual([
    ["jira_issue_view", { site: other, key: "APP-42" }],
    ["jira_issue_list", { site: other, projectKey: "APP", state: "all" }],
  ]);
});
