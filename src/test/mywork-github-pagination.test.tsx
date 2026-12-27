import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MyWorkScreen } from "@/features/mywork/MyWorkScreen";
import { useWorkRepoPages } from "@/features/mywork/use-work-repo-pages";
import type {
  WorkRepoPage,
  WorkRepoPageRequest,
} from "@/lib/git/api/work-paging";
import type { MyWorkItem } from "@/lib/git/types";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { useUiStore } from "@/lib/stores/ui";
import { installTransport } from "@/lib/transport";

let settings = { ...DEFAULT_SETTINGS };
let requests: WorkRepoPageRequest[];
let githubReads: string[];
let load: (r: WorkRepoPageRequest) => Promise<WorkRepoPage>;
vi.mock("@/lib/settings/queries", async (original) => ({
  ...(await original<typeof import("@/lib/settings/queries")>()),
  useSettings: () => ({ data: settings, isPending: false }),
}));
const item = (
  number: number,
  provider: "github" | "gitlab" = "github",
  repoFullName = "team/repo",
): MyWorkItem => {
  const host = provider === "github" ? "github.com" : "git.example.test";
  return {
    provider,
    host,
    repoFullName,
    repoOwner: "team",
    repoName: repoFullName.split("/").at(-1) ?? "repo",
    number,
    title: `${provider} change ${number}`,
    isPullRequest: true,
    isDraft: false,
    updatedAt: new Date(Date.UTC(2026, 10, 25) - number * 60_000).toISOString(),
    authorLogin: "viewer",
    labels: [],
    url: `https://${host}/${repoFullName}/${provider === "github" ? "pull" : "-/merge_requests"}/${number}`,
    targetBranch: "main",
  };
};
const request: Omit<WorkRepoPageRequest, "cursor"> = {
  provider: "github",
  host: "github.com",
  repoFullName: "team/repo",
  login: "viewer",
  section: "mine",
  status: "open",
  labels: [],
  watchedUrls: [],
  query: "",
  author: null,
  label: null,
  knownUrls: [],
};
beforeEach(() => {
  settings = { ...DEFAULT_SETTINGS, recentRepos: [] };
  requests = [];
  githubReads = [];
  useUiStore.setState(useUiStore.getInitialState(), true);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    bottom: 1000,
    right: 1000,
    width: 1000,
    height: 1000,
    toJSON: () => ({}),
  });
  load = async () => ({ items: [], nextCursor: null });
  installTransport({
    async invoke<T>(
      command: string,
      args?: Record<string, unknown>,
    ): Promise<T> {
      if (command === "github_work_accounts") {
        githubReads.push(command);
        return [{ host: "github.com", login: "viewer" }] as T;
      }
      if (command === "github_work_items") {
        githubReads.push(String(args?.status));
        return { items: [item(1)], truncated: true } as T;
      }
      if (command === "gitlab_work_hosts") return ["git.example.test"] as T;
      if (command === "gitlab_work_accounts")
        return [{ host: "git.example.test", login: "viewer" }] as T;
      if (command === "gitlab_work_items")
        return {
          items:
            args?.section === "mentioned"
              ? [item(7, "gitlab")]
              : [item(1, "gitlab"), item(3, "gitlab", "team/other")],
          truncated: true,
        } as T;
      if (command === "gitlab_work_mr_statuses") return [] as T;
      if (command === "work_repo_page") {
        const req = args?.request as WorkRepoPageRequest;
        requests.push(req);
        return (await load(req)) as T;
      }
      return undefined as T;
    },
  });
});
describe("My Works GitHub aggregation", () => {
  it("separates identical repo paths and opt-out removes GitHub rows and prevents new GitHub requests", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const view = () => (
      <QueryClientProvider client={client}>
        <MyWorkScreen />
      </QueryClientProvider>
    );
    const rendered = render(view());
    await screen.findByText("github change 1");
    await screen.findByText("gitlab change 1");
    expect(
      screen.getByRole("button", { name: /team\/repo on github.com/ }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: /team\/repo on git.example.test/ }),
    ).toBeVisible();
    fireEvent.change(screen.getByRole("combobox", { name: "Work provider" }), {
      target: { value: "github" },
    });
    await waitFor(() =>
      expect(screen.queryByText("gitlab change 1")).toBeNull(),
    );
    fireEvent.change(screen.getByRole("combobox", { name: "Work provider" }), {
      target: { value: "all" },
    });
    await screen.findByText("gitlab change 1");
    let resolve!: (page: WorkRepoPage) => void;
    load = () =>
      new Promise((done) => {
        resolve = done;
      });
    fireEvent.click(
      screen.getAllByRole("button", { name: "Load more · team/repo" })[0],
    );
    await waitFor(() => expect(requests.length).toBe(1));
    // Search and provider changes use independent page generations. A late
    // completion from the old selection must not leak back after opt-out.
    settings = { ...settings, myWorkIncludeGitHub: false };
    rendered.rerender(view());
    await waitFor(() =>
      expect(screen.queryByText("github change 1")).toBeNull(),
    );
    await act(async () => resolve({ items: [item(2)], nextCursor: null }));
    expect(screen.queryByText("github change 2")).toBeNull();
    const before = githubReads.length;
    fireEvent.click(screen.getByText("Merged", { selector: "button" }));
    await waitFor(() =>
      expect(screen.getByText("gitlab change 1")).toBeVisible(),
    );
    expect(githubReads).toHaveLength(before);
  });
  it("keeps mixed account My counts and GitLab-only Team Mentioned Todo counts and statuses exact", async () => {
    settings = { ...settings, myWorkTeamLabels: ["fixture-team"] };
    const gh = item(1);
    const gl = item(1, "gitlab");
    const shadow = {
      ...gl,
      host: "git.shadow.test",
      title: "Shadow fixture",
      url: "https://git.shadow.test/team/repo/-/merge_requests/1",
    };
    const mentioned = { ...gl, title: "Mentioned primary" };
    const mentionedShadow = { ...shadow, title: "Mentioned shadow" };
    const calls: { command: string; args?: Record<string, unknown> }[] = [];
    let todos = [gl, shadow].map((row) => ({
      id: "9007199254740993",
      host: row.host,
      title: "Todo " + row.host,
      action: "mentioned",
      targetType: "MergeRequest",
      url: row.url,
      updatedAt: row.updatedAt,
      item: null,
    }));
    installTransport({
      async invoke<T>(
        command: string,
        args?: Record<string, unknown>,
      ): Promise<T> {
        calls.push({ command, args });
        switch (command) {
          case "github_work_accounts":
            return [{ host: gh.host, login: "gh-viewer" }] as T;
          case "gitlab_work_hosts":
            return [gl.host, shadow.host] as T;
          case "gitlab_work_accounts":
            return [
              { host: gl.host, login: "first" },
              { host: shadow.host, login: "second" },
            ] as T;
          case "github_work_items":
            return { items: [gh], truncated: true } as T;
          case "gitlab_work_items": {
            if (args?.section === "team")
              expect(args.labels).toEqual(["fixture-team"]);
            return {
              items:
                args?.section === "mentioned"
                  ? [mentioned, mentionedShadow]
                  : [gl, shadow],
              truncated: false,
            } as T;
          }
          case "gitlab_work_mr_statuses": {
            const urls = args?.urls;
            expect(Array.isArray(urls)).toBe(true);
            if (
              !Array.isArray(urls) ||
              !urls.every((url) => typeof url === "string")
            )
              throw new Error("Expected exact MR status URL array");
            return urls.map((url) => ({
              url,
              pipelineStatus: url === gl.url ? "failed" : null,
              approved: url === gl.url ? false : null,
              myReview: url === gl.url ? "lgtm" : null,
            })) as T;
          }
          case "gitlab_work_todos":
            return { items: [...todos], truncated: false } as T;
          case "gitlab_work_todo_done":
            expect(args).toEqual({ host: gl.host, id: "9007199254740993" });
            todos = todos.filter(
              (todo) => todo.host !== args?.host || todo.id !== args?.id,
            );
            return undefined as T;
          case "record_diagnostic_event":
            return undefined as T;
          default:
            throw Error("unexpected synthetic command " + command);
        }
      },
    });
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <MyWorkScreen />
      </QueryClientProvider>,
    );
    await screen.findByText(gh.title);
    await screen.findByText(gl.title);
    await screen.findByText(shadow.title);
    const queue = (name: RegExp) => screen.getByRole("tab", { name });
    const row = (url: string) =>
      screen
        .getAllByRole("option")
        .find((el) => el.getAttribute("data-my-work-url") === url)!;
    await waitFor(() =>
      expect(queue(/^My Merge Requests/)).toHaveTextContent("3+"),
    );
    expect(
      new Set([row(gh.url).id, row(gl.url).id, row(shadow.url).id]).size,
    ).toBe(3);
    await waitFor(() =>
      expect(
        row(gl.url).querySelector('[title="Pipeline: Failed"]'),
      ).not.toBeNull(),
    );
    expect(
      row(shadow.url).querySelector('[title="Pipeline: Not available"]'),
    ).not.toBeNull();
    expect(row(gl.url)).toHaveTextContent("Reviewed by me");
    expect(row(shadow.url)).not.toHaveTextContent("Reviewed by me");
    expect(row(gh.url).querySelector('[title^="Pipeline:"]')).toBeNull();
    expect(row(gh.url)).toHaveTextContent("github.com");
    expect(row(shadow.url)).toHaveTextContent("git.shadow.test");
    fireEvent.click(queue(/^Team Merge Requests/));
    await waitFor(() =>
      expect(queue(/^Team Merge Requests/)).toHaveTextContent("2"),
    );
    expect(row(gl.url)).toBeVisible();
    expect(row(shadow.url)).toBeVisible();
    expect(row(gh.url)).toBeUndefined();
    expect(
      screen.queryByRole("combobox", { name: "Work provider" }),
    ).toBeNull();
    fireEvent.click(queue(/^Mentioned Me/));
    await screen.findByText(mentioned.title);
    await screen.findByText(mentionedShadow.title);
    await waitFor(() => expect(queue(/^Mentioned Me/)).toHaveTextContent("2"));
    expect(row(gh.url)).toBeUndefined();
    fireEvent.click(queue(/^Todos/));
    await screen.findByText("Todo " + gl.host);
    await screen.findByText("Todo " + shadow.host);
    await waitFor(() => expect(queue(/^Todos/)).toHaveTextContent("2"));
    expect(calls.filter((c) => c.command === "gitlab_work_todo_done")).toEqual(
      [],
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Mark complete: Todo " + gl.host }),
    );
    await waitFor(() =>
      expect(screen.queryByText("Todo " + gl.host)).toBeNull(),
    );
    expect(screen.getByText("Todo " + shadow.host)).toBeVisible();
    await waitFor(() => expect(queue(/^Todos/)).toHaveTextContent("1"));
    expect(
      calls
        .filter((c) => c.command === "gitlab_work_todo_done")
        .map((c) => c.args),
    ).toEqual([{ host: gl.host, id: "9007199254740993" }]);
    expect(
      calls
        .filter((c) => c.command === "github_work_items")
        .every((c) => c.args?.section === "mine"),
    ).toBe(true);
    fireEvent.click(queue(/^My Merge Requests/));
    await screen.findByText(gh.title);
    await screen.findByText(gl.title);
    await screen.findByText(shadow.title);
    expect(queue(/^My Merge Requests/)).toHaveTextContent("3+");
  });
  it("keeps the Mentioned Me MR table and pipeline columns when every repository is collapsed", async () => {
    settings = { ...settings, myWorkIncludeGitHub: false };
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { container } = render(
      <QueryClientProvider client={client}>
        <MyWorkScreen />
      </QueryClientProvider>,
    );
    await screen.findByText("gitlab change 1");
    const header = () =>
      container.querySelector(".work-list > div:first-child");
    const mineHeader = header()?.className;
    const mineRow = screen
      .getAllByRole("option")
      .find((row) => row.textContent?.includes("gitlab change 1"))?.className;
    fireEvent.click(screen.getByRole("tab", { name: /^Mentioned Me/ }));
    await screen.findByText("gitlab change 7");
    expect(screen.queryByText("gitlab change 1")).toBeNull();
    expect(header()).toHaveTextContent("Merge request");
    expect(header()).toHaveTextContent("Pipeline");
    expect(header()?.className).toBe(mineHeader);
    expect(screen.getByRole("option").className).toBe(mineRow);
    const group = screen.getByRole("button", {
      name: /team\/repo on git.example.test/,
    });
    fireEvent.click(group);
    expect(group).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("gitlab change 7")).toBeNull();
    expect(header()).toHaveTextContent("Merge request");
    expect(header()).toHaveTextContent("Pipeline");
    expect(header()?.className).toBe(mineHeader);
    expect(header()).not.toHaveTextContent("Issue");
    fireEvent.click(group);
    expect(await screen.findByText("gitlab change 7")).toBeVisible();
    load = async () => ({
      items: [item(8, "gitlab")],
      nextCursor: null,
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Load more · team/repo" }),
    );
    await screen.findByText("gitlab change 8");
    expect(requests[0]).toMatchObject({
      section: "mentioned",
      provider: "gitlab",
      repoFullName: "team/repo",
      status: "open",
      limit: 200,
    });
    expect(header()?.className).toBe(mineHeader);
    fireEvent.click(screen.getByText("Merged", { selector: "button" }));
    await waitFor(() =>
      expect(
        screen.getByText("Merged", { selector: '[aria-pressed="true"]' }),
      ).toBeVisible(),
    );
    expect(header()).toHaveTextContent("Pipeline");
    await waitFor(() =>
      expect(screen.getByRole("option")).toHaveTextContent("Merged"),
    );
    fireEvent.click(screen.getByText("Closed", { selector: "button" }));
    await waitFor(() =>
      expect(screen.getByRole("option")).toHaveTextContent("Closed"),
    );
    expect(header()?.className).toBe(mineHeader);
    expect(githubReads).toHaveLength(0);
  });
  it("uses independent cursors and appends 200 + 60 unique rows without consuming another repo", async () => {
    const { result, rerender } = renderHook(
      ({ scope }) => useWorkRepoPages(scope),
      { initialProps: { scope: "github-on" } },
    );
    let attempt = 0;
    load = async (r) => {
      if (r.repoFullName === "team/other")
        return { items: [item(1, "github", "team/other")], nextCursor: null };
      ++attempt;
      if (attempt === 1)
        return {
          items: Array.from({ length: 200 }, (_, i) => item(i + 1)),
          nextCursor: "next",
        };
      if (attempt === 2) throw Error("temporary");
      return {
        items: [
          item(200),
          ...Array.from({ length: 60 }, (_, i) => item(i + 201)),
        ],
        nextCursor: null,
      };
    };
    await act(async () => result.current.load("repo", request));
    expect(result.current.groups.repo.items).toHaveLength(200);
    await act(async () =>
      result.current.load("other", { ...request, repoFullName: "team/other" }),
    );
    expect(result.current.groups.other.items).toHaveLength(1);
    await act(async () =>
      result.current.load("repo", {
        ...request,
        knownUrls: result.current.groups.repo.items.map((i) => i.url),
      }),
    );
    expect(result.current.groups.repo.failed).toBe(true);
    expect(result.current.groups.repo.cursor).toBe("next");
    await act(async () =>
      result.current.load("repo", {
        ...request,
        knownUrls: result.current.groups.repo.items.map((i) => i.url),
      }),
    );
    expect(result.current.groups.repo.items).toHaveLength(260);
    expect(result.current.groups.other.items).toHaveLength(1);
    expect(result.current.groups.repo.cursor).toBeNull();
    const count = requests.length;
    await act(async () => result.current.load("repo", request));
    expect(requests.length).toBe(count);
    rerender({ scope: "github-off" });
    expect(result.current.items).toHaveLength(0);
  });
  it("continues short native pages until one click appends 200 rows", async () => {
    const { result } = renderHook(() => useWorkRepoPages("github-on"));
    load = async (r) => {
      const start = r.cursor === "next" ? 101 : 1;
      return {
        items: Array.from({ length: 100 }, (_, i) => item(i + start)),
        nextCursor: start === 1 ? "next" : "later",
      };
    };
    await act(async () => result.current.load("repo", request));
    expect(result.current.groups.repo.items).toHaveLength(200);
    expect(requests.map((r) => r.limit)).toEqual([200, 100]);
    expect(result.current.groups.repo.cursor).toBe("later");
  });
  it("does not restore a late page if the selection switches away and back", async () => {
    const { result, rerender } = renderHook(
      ({ scope }) => useWorkRepoPages(scope),
      { initialProps: { scope: "github-on" } },
    );
    let resolve!: (page: WorkRepoPage) => void;
    load = () =>
      new Promise((done) => {
        resolve = done;
      });
    act(() => {
      void result.current.load("repo", request);
    });
    await waitFor(() => expect(result.current.groups.repo.pending).toBe(true));
    rerender({ scope: "github-off" });
    rerender({ scope: "github-on" });
    await act(async () => resolve({ items: [item(1)], nextCursor: null }));
    expect(result.current.items).toEqual([]);
  });
});
