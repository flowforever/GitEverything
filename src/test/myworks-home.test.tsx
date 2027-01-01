import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type ExtensionState,
  type ExtensionSummary,
  extensionKey,
} from "@/features/extensions/api";
import { MyWorkScreen } from "@/features/mywork/MyWorkScreen";
import { WorkDocumentBar } from "@/features/mywork/WorkDocumentBar";
import { TabPanel } from "@/features/repository/TabPanel";
import { CloneRepoDialog } from "@/features/welcome/CloneRepoDialog";
import { useInvalidateAfterReconnect } from "@/lib/git/queries/accounts";
import { useGitLabWorkAccounts } from "@/lib/git/queries/gitlab-work";
import type { WorkTodo } from "@/lib/git/types/gitlab-work";
import { type AppSettings, DEFAULT_SETTINGS } from "@/lib/settings/api";
import { useUiStore } from "@/lib/stores/ui";
import { installTransport } from "@/lib/transport";
import { structuredPlugin } from "./structured-view-fixture";

let settings: AppSettings;
let calls: { command: string; args: Record<string, unknown> | undefined }[];
let todos: WorkTodo[];
let failCompletion = false;
let cloneWait: Promise<string> | null = null;
let viewer = "first-user";
let extensions: ExtensionState;
let extensionRead: Promise<ExtensionState> | null;
vi.mock("@/lib/settings/queries", async (original) => ({
  ...(await original<typeof import("@/lib/settings/queries")>()),
  useSettings: () => ({ data: settings, isPending: false }),
  useSaveSettingsPatch: () => ({
    isPending: false,
    mutateAsync: async (patch: Partial<AppSettings>) => {
      settings = { ...settings, ...patch };
      return settings;
    },
  }),
}));

beforeEach(() => {
  settings = { ...DEFAULT_SETTINGS, recentRepos: [], myWorkTeamLabels: [] };
  calls = [];
  failCompletion = false;
  cloneWait = null;
  viewer = "first-user";
  extensions = { developerMode: false, plugins: [] };
  extensionRead = null;
  todos = ["git.one.test", "git.two.test"].map((host) => ({
    id: "9007199254740993",
    host,
    title: `Review ${host}`,
    action: "mentioned",
    targetType: "MergeRequest",
    url: `https://${host}/team/repo/-/merge_requests/7`,
    updatedAt: "2026-11-17T01:00:00Z",
    item: null,
  }));
  useUiStore.setState(useUiStore.getInitialState(), true);
  onlineManager.setOnline(true);
  installTransport({
    invoke: async <T,>(
      command: string,
      args?: Record<string, unknown>,
    ): Promise<T> => {
      calls.push({ command, args });
      if (command === "extension_list")
        return (extensionRead ? await extensionRead : extensions) as T;
      if (command === "github_work_accounts") return [] as T;
      if (command === "gitlab_work_hosts")
        return ["git.one.test", "git.two.test"] as T;
      if (command === "gitlab_work_accounts")
        return [{ host: "git.one.test", login: viewer }] as T;
      if (command === "forge_clone")
        return (cloneWait ? await cloneWait : "/repos/repo") as T;
      if (command === "validate_repo")
        return { root: "/repos/repo", name: "repo" } as T;
      if (command === "gitlab_work_items")
        return { items: [], truncated: false } as T;
      if (command === "gitlab_work_todos")
        return { items: [...todos], truncated: false } as T;
      if (command === "gitlab_work_todo_done") {
        if (failCompletion) throw new Error("Connection lost");
        todos = todos.filter(
          (todo) => todo.host !== args?.host || todo.id !== args?.id,
        );
        return undefined as T;
      }
      throw new Error(`Unexpected command: ${command}`);
    },
  });
});

function show(verticalTabs = false) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MyWorkScreen verticalTabs={verticalTabs} />
    </QueryClientProvider>,
  );
}

function WorkTabsHost() {
  const active = useUiStore((state) => state.view === "mywork");
  return (
    <>
      <WorkDocumentBar />
      <TabPanel active={active}>
        <MyWorkScreen active={active} />
      </TabPanel>
    </>
  );
}

describe("GitLab work home", () => {
  it("opens directly to all personal work without duplicate category tabs and preserves the top work controls", async () => {
    settings.hideAi = false;
    settings.recentRepos = [
      {
        path: "/Demo/Atlas",
        name: "Atlas",
        lastOpenedAt: "2026-12-26T01:00:00Z",
      },
    ];
    const { container } = show(true);
    await screen.findByText("No open items in this category.");

    expect(
      screen.queryByRole("group", { name: "Personal merge request scope" }),
    ).toBeNull();
    const body = container.querySelector("[data-workspace-toolbar-align]");
    expect(body).toHaveClass("flex-1");
    expect(body?.parentElement).toHaveClass("flex-col");
    expect(container.querySelector(".ge-work-overview")).toBeNull();
    expect(container.querySelector(".ge-overview-grid")).toBeNull();
    expect(container.querySelector(".ge-overview-card")).toBeNull();
    for (const name of [
      "Review requests",
      "Your merge requests",
      "Recently active",
      "Worktrees",
    ]) {
      expect(screen.queryByRole("heading", { name })).toBeNull();
    }
    for (const name of [
      "All my work",
      "Assigned to me",
      "Reviewing",
      "My MRs",
      "Team",
    ]) {
      expect(screen.queryByRole("button", { name, exact: true })).toBeNull();
    }
    expect(
      screen.getByRole("group", { name: "My Work controls" }),
    ).toBeVisible();
    expect(
      screen.getByRole("combobox", { name: "Filter your work" }),
    ).toBeVisible();
    const fetchedScopes = () =>
      calls
        .filter(({ command }) => command === "gitlab_work_items")
        .map(({ args }) => args?.section);
    expect(fetchedScopes()).toContain("mine");
    expect(fetchedScopes()).not.toContain("reviewing");
    expect(fetchedScopes()).not.toContain("authored");
    expect(calls.map(({ command }) => command)).not.toContain(
      "agent_progress_recent_repositories",
    );
    expect(calls.map(({ command }) => command)).not.toContain(
      "agent_progress_active",
    );
    expect(calls.map(({ command }) => command)).not.toContain(
      "git_worktree_list_user",
    );

    const header = screen.getByRole("group", { name: "My Work controls" });
    const queues = within(header).getByRole("combobox", {
      name: "Work queues",
    });
    expect(queues).toHaveValue("mine");
    expect(
      within(header).getByRole("combobox", { name: "Filter by author" }),
    ).toBeVisible();
    expect(
      within(header).getByRole("combobox", { name: "Filter by label" }),
    ).toBeVisible();
    expect(
      within(header).getByRole("button", { name: "Add filter" }),
    ).toBeVisible();
    expect(
      within(header).getByRole("button", { name: "Watch MR" }),
    ).toBeVisible();
    for (const name of ["Open", "Merged", "Closed"]) {
      expect(within(header).getByRole("button", { name })).toBeVisible();
    }
    fireEvent.click(within(header).getByRole("button", { name: "Merged" }));
    await waitFor(() =>
      expect(
        calls.some(
          ({ command, args }) =>
            command === "gitlab_work_items" &&
            args?.section === "mine" &&
            args?.status === "merged",
        ),
      ).toBe(true),
    );
    fireEvent.change(queues, { target: { value: "team" } });
    expect(queues).toHaveValue("team");
    expect(
      within(header).getByRole("button", { name: /Configure labels/ }),
    ).toBeVisible();
    fireEvent.change(queues, { target: { value: "mentioned" } });
    await waitFor(() => expect(fetchedScopes()).toContain("mentioned"));
    fireEvent.change(queues, { target: { value: "mine" } });
    await waitFor(() => expect(queues).toHaveValue("mine"));
    expect(fetchedScopes()).not.toContain("assigned");
    expect(fetchedScopes()).not.toContain("reviewing");
    expect(fetchedScopes()).not.toContain("authored");
    fireEvent.change(queues, { target: { value: "watched" } });
    expect(
      screen.queryByRole("group", { name: "Personal merge request scope" }),
    ).toBeNull();
    expect(screen.getByRole("button", { name: "Add Watch" })).toBeVisible();
  });

  it("renders Todos with the shared work-list panel and real todo metadata in both layouts", async () => {
    for (const verticalTabs of [false, true]) {
      useUiStore.setState({ view: "mywork", workCategory: "todos" });
      const view = show(verticalTabs);
      await screen.findByText("Review git.one.test");
      const table = view.container.querySelector("[data-work-todo-table]")!;
      expect(table).toHaveClass("work-list", "overflow-hidden");
      const heading = table.firstElementChild as HTMLElement;
      for (const label of ["To-dos", "Updated", "Actions"]) {
        expect(within(heading).getByText(label)).toBeVisible();
      }
      expect(table).not.toHaveTextContent("Pipeline");
      const row = screen
        .getByText("Review git.one.test")
        .closest("[data-work-todo-row]")!;
      expect(row).toHaveClass("min-h-[52px]", "border-b");
      expect(
        within(row as HTMLElement).getByText("git.one.test"),
      ).toBeVisible();
      expect(
        within(row as HTMLElement).getByText("MergeRequest"),
      ).toBeVisible();
      expect(
        within(row as HTMLElement).getByRole("button", {
          name: "Mark complete: Review git.one.test",
        }),
      ).toBeEnabled();
      expect(
        within(row as HTMLElement).getByRole("button", {
          name: /^Review git.one.test/,
        }),
      ).toBeVisible();
      expect(screen.getByRole("list", { name: "GitLab to-dos" })).toBeVisible();
      view.unmount();
    }
  });

  it("creates, edits, and removes a custom queue without changing Team labels", async () => {
    settings.myWorkTeamLabels = ["team::platform"];
    show();
    await screen.findByText("No open items in this category.");
    fireEvent.click(screen.getByRole("button", { name: "Add filter" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Filter name" }), {
      target: { value: "Frontend" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Labels" }), {
      target: { value: "team::frontend\nneeds-review" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save filter" }));
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: /^Frontend/ })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      expect(
        calls.some(
          ({ command, args }) =>
            command === "gitlab_work_items" &&
            args?.section === "team" &&
            JSON.stringify(args.labels) ===
              JSON.stringify(["needs-review", "team::frontend"]),
        ),
      ).toBe(true);
    });
    expect(settings.myWorkTeamLabels).toEqual(["team::platform"]);

    fireEvent.click(screen.getByRole("button", { name: "Edit filter" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Filter name" }), {
      target: { value: "Frontend review" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save filter" }));
    await screen.findByRole("tab", { name: /^Frontend review/ });
    fireEvent.click(screen.getByRole("button", { name: "Edit filter" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove filter" }));
    await waitFor(() => {
      expect(
        screen.queryByRole("tab", { name: /^Frontend review/ }),
      ).toBeNull();
      expect(
        screen.getByRole("tab", { name: /^Team Merge Requests/ }),
      ).toHaveAttribute("aria-selected", "true");
    });
    expect(settings.myWorkCustomFilters).toEqual([]);
    expect(settings.myWorkTeamLabels).toEqual(["team::platform"]);
  });

  it("loads connected GitLab queues without showing a connection footer", async () => {
    show();
    await screen.findByText("No open items in this category.");
    expect(calls.map(({ command }) => command)).toContain("gitlab_work_hosts");
    expect(screen.queryByText("GitLab connected")).not.toBeInTheDocument();
    expect(screen.queryByText("2 hosts")).not.toBeInTheDocument();
  });

  it("keeps the work category and filter when the Repositories tab is opened", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <WorkTabsHost />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("tab", { name: "Team Merge Requests" }));
    await screen.findByText(
      "Configure your team labels to find matching merge requests.",
    );
    fireEvent.change(
      screen.getByRole("combobox", { name: "Filter your work" }),
      {
        target: { value: "review this" },
      },
    );
    expect(screen.queryByRole("button", { name: "Repositories" })).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: "Repositories" }));

    expect(useUiStore.getState().view).toBe("welcome");
    expect(
      screen.queryByRole("combobox", { name: "Filter your work" }),
    ).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: "My works" }));

    expect(
      screen.getByRole("tab", { name: "Team Merge Requests" }),
    ).toHaveAttribute("aria-selected", "true");
    expect(
      screen.getByRole("combobox", { name: "Filter your work" }),
    ).toHaveValue("review this");
  });

  it("clears fresh home pages when reconnecting without any repository status query", async () => {
    const client = new QueryClient();
    client.setQueryData(["gitlab-work", "mine", []], {
      items: [{ title: "Previous user's MR" }],
      truncated: false,
    });
    const hook = renderHook(() => useInvalidateAfterReconnect(), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    await act(async () => hook.result.current());
    expect(client.getQueryData(["gitlab-work", "mine", []])).toBeUndefined();
  });

  it("detects a CLI account change independently and clears inactive personal pages", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const hook = renderHook(() => useGitLabWorkAccounts(true), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    await waitFor(() =>
      expect(hook.result.current.data?.[0]?.login).toBe("first-user"),
    );
    client.setQueryData(["gitlab-work", "authored", []], {
      items: [{ title: "Old account" }],
      truncated: false,
    });
    viewer = "second-user";
    await act(async () => {
      await hook.result.current.refetch();
    });
    await waitFor(() =>
      expect(
        client.getQueryData(["gitlab-work", "authored", []]),
      ).toBeUndefined(),
    );
  });
  it("does not reopen a canceled MR when an unmounted clone finishes later", async () => {
    let finish!: (path: string) => void;
    cloneWait = new Promise((resolve) => {
      finish = resolve;
    });
    const client = new QueryClient();
    const connected = vi.fn(async () => undefined);
    const shown = render(
      <QueryClientProvider client={client}>
        <CloneRepoDialog
          open
          onOpenChange={() => undefined}
          target={{
            provider: "gitlab",
            cloneUrl: "https://git.one.test/team/repo.git",
            name: "repo",
          }}
          onCloned={connected}
        />
      </QueryClientProvider>,
    );
    fireEvent.change(
      await screen.findByRole("textbox", { name: "Local path" }),
      { target: { value: "/repos" } },
    );
    fireEvent.click(screen.getByRole("button", { name: /^Clone$/ }));
    await waitFor(() =>
      expect(calls.some((call) => call.command === "forge_clone")).toBe(true),
    );
    shown.unmount();
    await act(async () => {
      finish("/repos/repo");
    });
    await waitFor(() =>
      expect(calls.some((call) => call.command === "validate_repo")).toBe(true),
    );
    expect(connected).not.toHaveBeenCalled();
  });
  it("seeds an MR clone and uses GitLab authentication before continuing to detail", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const connected = vi.fn(async () => undefined);
    render(
      <QueryClientProvider client={client}>
        <CloneRepoDialog
          open
          onOpenChange={() => undefined}
          target={{
            provider: "gitlab",
            cloneUrl: "https://git.one.test/team/repo.git",
            name: "repo",
          }}
          onCloned={connected}
        />
      </QueryClientProvider>,
    );
    expect(
      await screen.findByRole("textbox", {
        name: "Repository URL or owner/name",
      }),
    ).toHaveValue("https://git.one.test/team/repo.git");
    fireEvent.change(screen.getByRole("textbox", { name: "Local path" }), {
      target: { value: "/repos" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Clone$/ }));
    await waitFor(() =>
      expect(connected).toHaveBeenCalledWith(
        {
          root: "/repos/repo",
          name: "repo",
        },
        expect.any(Function),
      ),
    );
    expect(
      calls.find((call) => call.command === "forge_clone")?.args?.provider,
    ).toBe("gitlab");
    expect(calls.some((call) => call.command === "clone_repo")).toBe(false);
  });
  it("loads only the selected category and leaves the team query disabled until labels are configured", async () => {
    show();
    expect(
      screen.getByRole("tab", { name: /^My Merge Requests/ }),
    ).toHaveAttribute("aria-selected", "true");
    await screen.findByText("No open items in this category.");
    expect(
      calls
        .filter((call) => call.command === "gitlab_work_items")
        .map((call) => call.args?.section),
    ).toEqual(["mine"]);
    fireEvent.click(screen.getByRole("tab", { name: "Team Merge Requests" }));
    expect(
      await screen.findByText(
        "Configure your team labels to find matching merge requests.",
      ),
    ).toBeVisible();
    expect(
      calls.filter((call) => call.command === "gitlab_work_items"),
    ).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Configure labels" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Labels" }), {
      target: { value: "team-a\nteam-b" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save labels" }));
    await waitFor(() =>
      expect(calls.some((call) => call.args?.section === "team")).toBe(true),
    );
    expect(
      calls.find((call) => call.args?.section === "team")?.args?.labels,
    ).toEqual(["team-a", "team-b"]);
  });

  it("completes one host's Todo without removing another host's identically numbered Todo", async () => {
    show();
    fireEvent.click(screen.getByRole("tab", { name: "Todos" }));
    await screen.findByText("Review git.one.test");
    fireEvent.click(
      screen.getByRole("button", {
        name: "Mark complete: Review git.one.test",
      }),
    );
    await waitFor(() =>
      expect(screen.queryByText("Review git.one.test")).not.toBeInTheDocument(),
    );
    expect(screen.getByText("Review git.two.test")).toBeVisible();
    expect(
      calls.find((call) => call.command === "gitlab_work_todo_done")?.args,
    ).toEqual({ host: "git.one.test", id: "9007199254740993" });
  });

  it("retains a Todo after completion fails", async () => {
    failCompletion = true;
    show();
    fireEvent.click(screen.getByRole("tab", { name: "Todos" }));
    await screen.findByText("Review git.one.test");
    fireEvent.click(
      screen.getByRole("button", {
        name: "Mark complete: Review git.one.test",
      }),
    );
    await waitFor(() =>
      expect(
        calls.some((call) => call.command === "gitlab_work_todo_done"),
      ).toBe(true),
    );
    expect(screen.getByText("Review git.one.test")).toBeVisible();
  });
});

const staticDashboard: ExtensionSummary = {
  id: "fixture.work",
  displayName: "Fixture Work",
  version: "1.0.0",
  publisher: "fixture",
  source: "local-directory",
  runtimeKind: "declarative",
  digest: "a".repeat(64),
  enabled: true,
  builtIn: false,
  permissions: [],
  contributes: {
    views: [
      {
        id: "work",
        title: "Fixture work guide",
        location: "myWork.queue",
        kind: "dashboard",
        sections: [
          {
            title: "Static",
            items: [{ label: "Guide", value: "<img src=x onerror=alert(1)>" }],
          },
        ],
      },
      {
        id: "repo",
        title: "Repository-only guide",
        location: "repo.tab",
        kind: "dashboard",
        sections: [
          {
            title: "Static",
            items: [{ label: "Guide", value: "Repository-only information" }],
          },
        ],
      },
    ],
  },
};
function showExtensionWork(verticalTabs = false, active = true) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const renderView = (active: boolean) => (
    <QueryClientProvider client={client}>
      <MyWorkScreen active={active} verticalTabs={verticalTabs} />
    </QueryClientProvider>
  );
  const view = render(renderView(active));
  return {
    ...view,
    client,
    setActive: (active: boolean) => view.rerender(renderView(active)),
  };
}
describe("declarative My Work static dashboard host", () => {
  it.each([false, true])(
    "opens a static guide alongside unchanged work queues and filters (vertical=%s)",
    async (vertical) => {
      extensions = { developerMode: true, plugins: [staticDashboard] };
      const { container } = showExtensionWork(vertical);
      await screen.findByText("No open items in this category.");
      const toggle = await screen.findByRole("button", {
        name: "Extension dashboards",
      });
      expect(toggle).toHaveAttribute("aria-expanded", "false");
      expect(screen.queryByText("<img src=x onerror=alert(1)>")).toBeNull();
      const category = useUiStore.getState().workCategory;
      const filter = screen.getByRole("combobox", { name: "Filter your work" });
      fireEvent.change(filter, { target: { value: "search unchanged" } });
      fireEvent.click(toggle);
      await screen.findByRole("article", { name: "Fixture work guide" });
      expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeVisible();
      expect(container.querySelector("img")).toBeNull();
      expect(screen.queryByText("Repository-only information")).toBeNull();
      expect(useUiStore.getState().workCategory).toBe(category);
      expect(filter).toHaveValue("search unchanged");
      expect(
        calls
          .filter(({ command }) => command === "extension_list")
          .every(({ args }) => args === undefined),
      ).toBe(true);
      fireEvent.click(
        screen.getByRole("button", { name: "Hide extension dashboards" }),
      );
      expect(
        screen.queryByRole("article", { name: "Fixture work guide" }),
      ).toBeNull();
      expect(filter).toHaveValue("search unchanged");
    },
  );

  it("hides static content during native verification, removes it on revocation and requires a new explicit open", async () => {
    extensions = { developerMode: true, plugins: [staticDashboard] };
    const { client } = showExtensionWork();
    fireEvent.click(
      await screen.findByRole("button", { name: "Extension dashboards" }),
    );
    await screen.findByRole("article", { name: "Fixture work guide" });
    let finish!: (state: ExtensionState) => void;
    extensionRead = new Promise((resolve) => {
      finish = resolve;
    });
    act(() => {
      void client.invalidateQueries({ queryKey: extensionKey, exact: true });
    });
    await screen.findByText("Checking extension registry…");
    expect(
      screen.queryByRole("article", { name: "Fixture work guide" }),
    ).toBeNull();
    extensions = {
      developerMode: true,
      plugins: [{ ...staticDashboard, enabled: false }],
    };
    await act(async () => finish(extensions));
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Extension dashboards" }),
      ).toBeNull(),
    );
    expect(
      screen.queryByRole("button", { name: "Hide extension dashboards" }),
    ).toBeNull();
    expect(
      screen.queryByRole("article", { name: "Fixture work guide" }),
    ).toBeNull();
    extensionRead = null;
    extensions = { developerMode: true, plugins: [staticDashboard] };
    await act(async () => {
      await client.invalidateQueries({ queryKey: extensionKey, exact: true });
    });
    expect(
      await screen.findByRole("button", { name: "Extension dashboards" }),
    ).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.queryByRole("article", { name: "Fixture work guide" }),
    ).toBeNull();
  });

  it("does not mount repo-only, ungranted, disabled, or inactive contributions in My Work", async () => {
    const repoOnly = {
      ...staticDashboard,
      id: "fixture.repo",
      contributes: { views: [staticDashboard.contributes.views![1]!] },
    };
    const denied = {
      ...staticDashboard,
      id: "fixture.denied",
      permissions: [{ capability: "forge.read", scope: "activeAccount" }],
    };
    const disabled = {
      ...staticDashboard,
      id: "fixture.disabled",
      enabled: false,
    };
    extensions = { developerMode: true, plugins: [repoOnly, denied, disabled] };
    const { client, setActive } = showExtensionWork();
    await waitFor(() =>
      expect(calls.some(({ command }) => command === "extension_list")).toBe(
        true,
      ),
    );
    expect(
      screen.queryByRole("button", { name: "Extension dashboards" }),
    ).toBeNull();
    extensions = { developerMode: true, plugins: [staticDashboard] };
    await act(async () => {
      await client.invalidateQueries({ queryKey: extensionKey, exact: true });
    });
    fireEvent.click(
      await screen.findByRole("button", { name: "Extension dashboards" }),
    );
    await screen.findByRole("article", { name: "Fixture work guide" });
    setActive(false);
    expect(
      screen.queryByRole("article", { name: "Fixture work guide" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Extension dashboards" }),
    ).toBeNull();
    setActive(true);
    expect(
      await screen.findByRole("button", { name: "Extension dashboards" }),
    ).toHaveAttribute("aria-expanded", "false");
  });
});

it("opens the exact existing My Work queue only through an explicit structured button and a fresh native declaration", async () => {
  extensions = {
    developerMode: true,
    plugins: [structuredPlugin("myWork.queue")],
  };
  showExtensionWork();
  fireEvent.click(
    await screen.findByRole("button", { name: "Extension dashboards" }),
  );
  await screen.findByRole("article", { name: "Fixture structured view" });
  expect(screen.getByRole("table", { name: "Fixture records" })).toBeVisible();
  expect(useUiStore.getState().workCategory).toBe("mine");
  const reads = calls.filter(
    ({ command }) => command === "extension_list",
  ).length;
  fireEvent.click(
    screen.getByRole("button", { name: "Open fixture Mentioned" }),
  );
  await waitFor(() =>
    expect(useUiStore.getState().workCategory).toBe("mentioned"),
  );
  expect(
    screen.queryByRole("article", { name: "Fixture structured view" }),
  ).toBeNull();
  expect(
    calls.filter(({ command }) => command === "extension_list"),
  ).toHaveLength(reads + 1);
  expect(
    calls
      .filter(({ command }) => command === "extension_list")
      .every(({ args }) => args === undefined),
  ).toBe(true);
});

it("rejects a late structured My Work click after the user selected a different queue", async () => {
  const plugin = structuredPlugin("myWork.queue");
  extensions = { developerMode: true, plugins: [plugin] };
  showExtensionWork();
  fireEvent.click(
    await screen.findByRole("button", { name: "Extension dashboards" }),
  );
  await screen.findByRole("article", { name: "Fixture structured view" });
  let finish!: (state: ExtensionState) => void;
  extensionRead = new Promise((resolve) => {
    finish = resolve;
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Open fixture Mentioned" }),
  );
  expect(
    screen.getByRole("button", { name: "Open fixture Mentioned" }),
  ).toBeDisabled();
  act(() => useUiStore.getState().setWorkCategory("watched"));
  await act(async () => finish(extensions));
  await screen.findByText(
    "Extension action is no longer available. Refresh and try again.",
  );
  expect(useUiStore.getState().workCategory).toBe("watched");
});

it("retiring a pending structured action is irreversible when the work queue changes away and back", async () => {
  const plugin = structuredPlugin("myWork.queue");
  extensions = { developerMode: true, plugins: [plugin] };
  showExtensionWork();
  fireEvent.click(
    await screen.findByRole("button", { name: "Extension dashboards" }),
  );
  await screen.findByRole("article", { name: "Fixture structured view" });
  let finish!: (state: ExtensionState) => void;
  extensionRead = new Promise((resolve) => {
    finish = resolve;
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Open fixture Mentioned" }),
  );
  expect(
    screen.getByRole("button", { name: "Open fixture Mentioned" }),
  ).toBeDisabled();
  act(() => {
    useUiStore.getState().setWorkCategory("watched");
    useUiStore.getState().setWorkCategory("mine");
  });
  await act(async () => finish(extensions));
  await screen.findByText(
    "Extension action is no longer available. Refresh and try again.",
  );
  expect(useUiStore.getState().workCategory).toBe("mine");
});
