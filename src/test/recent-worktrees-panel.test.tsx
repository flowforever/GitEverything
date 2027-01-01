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
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AllWorktreesPage } from "@/features/repository/AllWorktreesPage";
import { RepoWorktreesPage } from "@/features/repository/RepoWorktreesPage";
import { RecentWorktreesPanel } from "@/features/welcome/RecentWorktreesPanel";
import { copyText } from "@/lib/clipboard";
import {
  gitBranches,
  gitDefaultBranch,
  gitOpState,
  gitStatus,
  validateRepo,
} from "@/lib/git/api";
import { normPath } from "@/lib/git/path";
import {
  userWorktreesPeekOptions,
  useUserWorktreesPeek,
} from "@/lib/git/queries";
import type { RepoStatus } from "@/lib/git/types";
import {
  listUserWorktrees,
  lockWorktree,
  moveUserWorktree,
  repairWorktrees,
  type UserWorktree,
  unlockWorktree,
} from "@/lib/git/worktree";
import { loadSettings, type RecentRepo } from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";

vi.mock("@/lib/settings/api", async (original) => ({
  ...(await original<typeof import("@/lib/settings/api")>()),
  loadSettings: vi.fn(),
}));
vi.mock("@/lib/git/worktree", async (original) => ({
  ...(await original<typeof import("@/lib/git/worktree")>()),
  listUserWorktrees: vi.fn(),
  lockWorktree: vi.fn(),
  unlockWorktree: vi.fn(),
  moveUserWorktree: vi.fn(),
  repairWorktrees: vi.fn(),
}));
vi.mock("@/lib/clipboard", async (original) => ({
  ...(await original<typeof import("@/lib/clipboard")>()),
  copyText: vi.fn(),
}));
vi.mock("@/lib/git/api", async (original) => ({
  ...(await original<typeof import("@/lib/git/api")>()),
  validateRepo: vi.fn(),
  gitStatus: vi.fn(),
  gitBranches: vi.fn(),
  gitDefaultBranch: vi.fn(),
  gitOpState: vi.fn(),
}));
vi.mock("@/features/repository/repo-shell-prefetch", async (original) => ({
  ...(await original<
    typeof import("@/features/repository/repo-shell-prefetch")
  >()),
  warmRepoShell: async () => undefined,
}));

Element.prototype.scrollIntoView ??= () => undefined;

const REPOS = ["alpha", "bravo", "alpha-alias"].map<RecentRepo>((name) => ({
  path: `/repos/${name}`,
  name,
  lastOpenedAt: "2026-11-17T01:00:00Z",
}));
const ACTIVITY = 1_800_000_000_000;

function worktree(
  branch: string,
  headCommitMs: number | null = ACTIVITY,
  extra: Partial<UserWorktree> = {},
): UserWorktree {
  return {
    path: `/worktrees/${branch}`,
    branch,
    head: "a".repeat(40),
    isMain: false,
    isDetached: false,
    isLocked: false,
    lockReason: "",
    headCommitMs,
    lastActivityMs: ACTIVITY + 100_000,
    ...extra,
  };
}

let pages: Map<string, UserWorktree[] | Error>;
const cleanStatus: RepoStatus = {
  branch: {
    name: "feature",
    detached: false,
    oid: "a".repeat(40),
    upstream: null,
    ahead: 0,
    behind: 0,
    upstreamGone: false,
    upstreamRemote: null,
    upstreamBranch: null,
    pushNameMismatch: false,
    upstreamIsRemoteDefault: null,
    pushRemote: null,
    pushBranch: null,
  },
  entries: [],
};

beforeEach(() => {
  pages = new Map();
  vi.mocked(gitStatus).mockReset();
  vi.mocked(gitStatus).mockResolvedValue(cleanStatus);
  vi.mocked(gitBranches).mockResolvedValue([]);
  vi.mocked(gitDefaultBranch).mockResolvedValue("main");
  vi.mocked(gitOpState).mockResolvedValue({
    merging: false,
    rebasing: false,
    cherryPicking: false,
    reverting: false,
    editPaused: false,
    rebaseStop: null,
  });
  vi.mocked(lockWorktree).mockResolvedValue(undefined);
  vi.mocked(unlockWorktree).mockResolvedValue(undefined);
  vi.mocked(moveUserWorktree).mockResolvedValue(undefined);
  vi.mocked(repairWorktrees).mockResolvedValue(undefined);
  vi.mocked(copyText).mockResolvedValue(true);
  useUiStore.setState(useUiStore.getInitialState(), true);
  useUiStore.setState({ view: "welcome" });
  onlineManager.setOnline(true);
  vi.mocked(listUserWorktrees).mockReset();
  vi.mocked(listUserWorktrees).mockImplementation(async (path) => {
    const result = pages.get(path) ?? [];
    if (result instanceof Error) throw result;
    return result;
  });
  vi.mocked(validateRepo).mockImplementation(async (path) => ({
    root: path,
    name: path.split("/").at(-1) ?? path,
  }));
});

afterEach(() => onlineManager.setOnline(true));

function Peer() {
  useUserWorktreesPeek(REPOS[0].path);
  return null;
}

function show(
  recents = REPOS,
  options?: {
    peer?: boolean;
    cached?: UserWorktree[];
    manage?: boolean;
    repoTable?: boolean;
  },
) {
  const settings = {
    ...structuredClone(DEFAULT_SETTINGS),
    recentRepos: recents,
  };
  vi.mocked(loadSettings).mockResolvedValue(settings);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  client.setQueryData(settingsKeys.settings, settings);
  if (options?.cached) {
    client.setQueryData(
      userWorktreesPeekOptions(REPOS[0].path).queryKey,
      options.cached,
      { updatedAt: 1 },
    );
  }
  render(
    <QueryClientProvider client={client}>
      {options?.peer && <Peer />}
      {options?.repoTable ? (
        <RepoWorktreesPage repoPath={REPOS[0].path} />
      ) : options?.manage ? (
        <AllWorktreesPage />
      ) : (
        <RecentWorktreesPanel />
      )}
    </QueryClientProvider>,
  );
  return client;
}

const rowLabels = () =>
  within(screen.getByRole("listbox", { name: "All worktrees" }))
    .getAllByRole("option")
    .map((row) => row.textContent);

describe("All worktrees panel", () => {
  it("lists all unique local worktrees across repositories by HEAD commit, excluding main checkouts and internal sessions", async () => {
    pages.set(REPOS[0].path, [
      ...Array.from({ length: 23 }, (_, index) =>
        worktree(`branch-${index + 1}`, ACTIVITY + index),
      ),
      worktree("main-workspace", ACTIVITY + 500, {
        isMain: true,
        lastActivityMs: 0,
      }),
      worktree("GD/Session/hidden", ACTIVITY + 600),
    ]);
    pages.set(REPOS[1].path, [
      worktree("", ACTIVITY + 300, {
        path: "/worktrees/detached-checkout",
        isDetached: true,
        lastActivityMs: 0,
      }),
    ]);
    pages.set(REPOS[2].path, [
      worktree("branch-23", ACTIVITY + 22, {
        path: "\\WORKTREES\\BRANCH-23",
      }),
    ]);
    show();

    await screen.findByText("branch-23");
    await waitFor(() => expect(listUserWorktrees).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(rowLabels()).toEqual(
      [
        "detached-checkout",
        ...Array.from({ length: 23 }, (_, index) => `branch-${23 - index}`),
      ].map((branch) => expect.stringContaining(branch)),
    );
    expect(screen.queryByText("main-workspace")).not.toBeInTheDocument();
    expect(screen.getByText("24")).toHaveClass("repositories-count");
    expect(screen.queryByText("GD/Session/hidden")).toBeNull();
  });

  it("shows the empty state when only primary checkouts exist", async () => {
    pages.set(REPOS[0].path, [worktree("trunk", ACTIVITY, { isMain: true })]);
    show([REPOS[0]]);

    expect(await screen.findByText("No worktrees to show.")).toBeVisible();
    expect(screen.queryByRole("listbox", { name: "All worktrees" })).toBeNull();
  });

  it("refreshes the worktree list without hiding its existing rows or counting main checkouts", async () => {
    pages.set(REPOS[0].path, [worktree("before-refresh")]);
    show([REPOS[0]]);
    await screen.findByText("before-refresh");

    let finish!: (rows: UserWorktree[]) => void;
    vi.mocked(listUserWorktrees).mockReturnValueOnce(
      new Promise<UserWorktree[]>((resolve) => {
        finish = resolve;
      }),
    );
    const refresh = screen.getByRole("button", { name: "Refresh worktrees" });
    await userEvent.click(refresh);
    await waitFor(() => expect(refresh).toBeDisabled());
    expect(refresh).toHaveAttribute("aria-busy", "true");
    expect(screen.getByText("before-refresh")).toBeVisible();

    finish([
      worktree("after-refresh"),
      worktree("trunk", ACTIVITY, { isMain: true }),
    ]);
    expect(await screen.findByText("after-refresh")).toBeVisible();
    expect(screen.queryByText("before-refresh")).toBeNull();
    expect(screen.queryByText("trunk")).toBeNull();
    expect(screen.getByText("1")).toHaveClass("repositories-count");
    expect(refresh).toBeEnabled();
  });

  it("renders large result sets in scroll batches without changing global order", async () => {
    pages.set(
      REPOS[0].path,
      Array.from({ length: 320 }, (_, i) =>
        worktree(`branch-${i + 1}`, ACTIVITY + i),
      ),
    );
    const user = userEvent.setup();
    show([REPOS[0]]);
    await screen.findByText("branch-320");
    const list = screen.getByRole("listbox", { name: "All worktrees" });
    expect(within(list).getAllByRole("option")).toHaveLength(150);
    expect(screen.queryByText("branch-170")).toBeNull();
    const viewport = list.closest<HTMLElement>(
      '[data-slot="scroll-area-viewport"]',
    );
    if (!viewport) throw new Error("missing worktree viewport");
    Object.defineProperties(viewport, {
      clientHeight: { value: 300 },
      scrollHeight: { value: 3000 },
      scrollTop: { value: 2400, writable: true },
    });
    fireEvent.scroll(viewport);
    expect(within(list).getAllByRole("option")).toHaveLength(150);
    viewport.scrollTop = 2700;
    fireEvent.scroll(viewport);
    expect(within(list).getAllByRole("option")).toHaveLength(300);
    expect(screen.getByText("branch-170")).toBeVisible();
    await user.click(
      screen.getByRole("button", { name: "Show more worktrees" }),
    );
    const options = within(list).getAllByRole("option");
    expect(options).toHaveLength(320);
    expect(options[300]).toHaveFocus();
    expect(options[319]).toHaveTextContent("branch-1");
    expect(
      screen.queryByRole("button", { name: "Show more worktrees" }),
    ).toBeNull();
  });

  it("keeps timestamp ties stable and puts unknown commit times last without inventing dates", async () => {
    pages.set(REPOS[0].path, [
      worktree("same-first"),
      worktree("unknown-first", null),
      worktree("same-second"),
      worktree("unknown-second", Number.POSITIVE_INFINITY),
    ]);
    show([REPOS[0]]);

    await screen.findByText("same-first");
    expect(rowLabels()).toEqual(
      ["same-first", "same-second", "unknown-first", "unknown-second"].map(
        (branch) => expect.stringContaining(branch),
      ),
    );
    const rows = screen.getAllByRole("option");
    expect(rows[0].querySelector("time")).toHaveAttribute(
      "datetime",
      new Date(ACTIVITY).toISOString(),
    );
    expect(rows[2].querySelector("time")).toBeNull();
    expect(rows[3].querySelector("time")).toBeNull();
  });

  it("shares passive peek reads with another observer and loads worktrees offline", async () => {
    pages.set(REPOS[0].path, [worktree("offline-local")]);
    onlineManager.setOnline(false);
    show([REPOS[0]], { peer: true });

    await screen.findByText("offline-local");
    expect(listUserWorktrees).toHaveBeenCalledTimes(1);
    expect(listUserWorktrees).toHaveBeenCalledWith(REPOS[0].path, {
      prune: false,
    });
  });

  it.each(["click", "keyboard"])(
    "opens the exact worktree path via %s",
    async (mode) => {
      const exact = "/worktrees/Exact Workspace";
      pages.set(REPOS[0].path, [
        worktree("feature/exact", ACTIVITY, { path: exact }),
      ]);
      const user = userEvent.setup();
      show([REPOS[0]]);
      const row = await screen.findByRole("option", { name: /feature\/exact/ });

      if (mode === "click") await user.click(row);
      else {
        act(() => row.focus());
        await user.keyboard("{ArrowDown}{Enter}");
      }

      await waitFor(() => expect(useUiStore.getState().repoPath).toBe(exact));
      expect(validateRepo).toHaveBeenCalledWith(exact);
      expect(useUiStore.getState().view).toBe("repo");
      expect(
        useUiStore
          .getState()
          .workDocuments.repositories?.some((repo) => repo.repoPath === exact),
      ).toBe(true);
    },
  );

  it("retains loaded rows when one repository fails and offers a retry", async () => {
    pages.set(REPOS[0].path, new Error("Disconnected drive"));
    pages.set(REPOS[1].path, [worktree("available")]);
    const user = userEvent.setup();
    show(REPOS.slice(0, 2), { cached: [worktree("cached")] });

    await screen.findByText(/couldn.t load.*worktrees/i);
    expect(screen.getByText("cached")).toBeVisible();
    expect(screen.getByText("available")).toBeVisible();
    expect(screen.queryByText(/No worktrees to show/i)).toBeNull();
    pages.set(REPOS[0].path, [worktree("recovered")]);
    await user.click(screen.getByRole("button", { name: "Retry" }));

    await screen.findByText("recovered");
    await waitFor(() =>
      expect(screen.queryByText(/couldn.t load.*worktrees/i)).toBeNull(),
    );
  });

  it("shows loading until successful empty reads finish", async () => {
    let finish!: (rows: UserWorktree[]) => void;
    vi.mocked(listUserWorktrees).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    show([REPOS[0]]);

    expect(screen.getByRole("status")).toHaveTextContent(/Loading worktrees/i);
    expect(screen.queryByText(/No worktrees to show/i)).toBeNull();
    await act(async () => finish([]));
    expect(await screen.findByText(/No worktrees to show/i)).toBeVisible();
  });
});

describe("All Worktrees management", () => {
  it("opens the dedicated view directly from the existing card entry", async () => {
    pages.set(REPOS[0].path, [worktree("linked")]);
    show([REPOS[0]]);
    await userEvent.click(
      await screen.findByRole("button", { name: "Manage all worktrees" }),
    );
    expect(useUiStore.getState().view).toBe("all-worktrees");
    expect(useUiStore.getState().allWorktreesTabOpen).toBe(true);
  });

  it("uses linked-only passive reads, filters by repository, branch and path, and sorts known HEAD times", async () => {
    pages.set(REPOS[0].path, [
      worktree("newest", ACTIVITY + 20),
      worktree("unknown", null),
      worktree("main", ACTIVITY + 30, { isMain: true }),
      worktree("gd/session/protected", ACTIVITY + 50),
    ]);
    pages.set(REPOS[1].path, [
      worktree("oldest", ACTIVITY),
      worktree("newest", ACTIVITY + 20),
    ]);
    const user = userEvent.setup();
    show(REPOS.slice(0, 2), { manage: true });
    await screen.findByText("oldest");
    const rows = () =>
      screen.getAllByRole("listitem").map((row) => row.textContent);
    expect(rows()).toEqual([
      expect.stringContaining("newest"),
      expect.stringContaining("oldest"),
      expect.stringContaining("unknown"),
    ]);
    expect(listUserWorktrees).toHaveBeenCalledWith(REPOS[0].path, {
      prune: false,
    });
    expect(screen.queryByText("gd/session/protected")).toBeNull();
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Sort worktrees" }),
      "oldest",
    );
    expect(rows()).toEqual([
      expect.stringContaining("oldest"),
      expect.stringContaining("newest"),
      expect.stringContaining("unknown"),
    ]);
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Filter repositories" }),
      normPath(REPOS[0].path),
    );
    expect(screen.queryByText("oldest")).toBeNull();
    await user.type(
      screen.getByRole("textbox", { name: "Search repo, branch or path" }),
      "/worktrees/newest",
    );
    expect(screen.getByText("newest")).toBeVisible();
    expect(screen.queryByText("unknown")).toBeNull();
  });

  it("filters status across unloaded rows, protects current and locked checkouts, and previews dirty removal", async () => {
    const current = worktree("current", ACTIVITY + 20);
    const locked = worktree("locked", ACTIVITY + 19, { isLocked: true });
    const dirty = worktree("dirty", ACTIVITY - 1);
    pages.set(REPOS[0].path, [
      worktree("trunk", ACTIVITY + 30, { isMain: true, path: REPOS[0].path }),
      current,
      locked,
      ...Array.from({ length: 9 }, (_, index) =>
        worktree("clean-" + index, ACTIVITY + index),
      ),
      dirty,
      worktree("unavailable", ACTIVITY - 2),
    ]);
    useUiStore.setState({ repoPath: current.path, view: "all-worktrees" });
    vi.mocked(gitStatus).mockImplementation(async (path) => {
      if (path.endsWith("unavailable")) throw Error("offline");
      return path === dirty.path
        ? {
            ...cleanStatus,
            entries: [
              { path: "notes.txt", staged: null, unstaged: "modified" },
            ],
          }
        : cleanStatus;
    });
    const user = userEvent.setup();
    show([REPOS[0]], { manage: true });
    await screen.findByText("current");
    const currentRow = screen.getByText("current").closest("li");
    const lockedRow = screen.getByText("locked").closest("li");
    expect(
      currentRow && within(currentRow).getByRole("button", { name: "Remove" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(
      lockedRow && within(lockedRow).getByRole("button", { name: "Remove" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByText("dirty")).toBeNull();
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Filter worktree status" }),
      "changed",
    );
    await screen.findByText("dirty");
    expect(screen.queryByText("clean-0")).toBeNull();
    expect(
      await screen.findByText(
        "Some worktree statuses are unavailable. Refresh to retry.",
      ),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Remove" }));
    expect(await screen.findByRole("dialog")).toBeVisible();
    expect(await screen.findByText("notes.txt")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Filter worktree status" }),
      "locked",
    );
    expect(await screen.findByText("locked")).toBeVisible();
    expect(screen.queryByText("dirty")).toBeNull();
  });

  it("opens the exact selected checkout and refreshes the inventory", async () => {
    pages.set(REPOS[0].path, [worktree("before-refresh")]);
    show([REPOS[0]], { manage: true });
    await screen.findByText("before-refresh");
    pages.set(REPOS[0].path, [worktree("after-refresh")]);
    const refresh = screen.getByRole("button", { name: "Refresh worktrees" });
    await waitFor(() => expect(refresh).toBeEnabled());
    await userEvent.click(refresh);
    await screen.findByText("after-refresh");
    expect(screen.queryByText("before-refresh")).toBeNull();
    await userEvent.click(
      screen.getByRole("button", { name: "Open worktree" }),
    );
    await waitFor(() =>
      expect(validateRepo).toHaveBeenCalledWith("/worktrees/after-refresh"),
    );
    await waitFor(() =>
      expect(useUiStore.getState().repoPath).toBe("/worktrees/after-refresh"),
    );
    expect(useUiStore.getState().repoTab).toBe("worktrees");
  });
});

describe("Repository worktree row opening", () => {
  it("opens a new linked checkout on Changes and keeps the source Worktrees tab", async () => {
    const source = { root: REPOS[0].path, name: REPOS[0].name };
    const linked = worktree("feature-next");
    pages.set(source.root, [
      worktree("main", ACTIVITY, { path: source.root, isMain: true }),
      linked,
    ]);
    act(() => {
      useUiStore.getState().openRepo(source);
      useUiStore.getState().setRepoTab("worktrees");
    });
    show([REPOS[0]], { repoTable: true });
    const current = (await screen.findByText("main")).closest("li")!;
    expect(
      within(current).getByRole("button", { name: "Open worktree" }),
    ).toBeDisabled();
    const row = (await screen.findByText("feature-next")).closest("li")!;
    await userEvent.click(
      within(row).getByRole("button", { name: "Open worktree" }),
    );
    await waitFor(() =>
      expect(useUiStore.getState().repoPath).toBe(linked.path),
    );
    expect(useUiStore.getState().repoTab).toBe("changes");
    expect(validateRepo).toHaveBeenCalledWith(linked.path);
    expect(useUiStore.getState().workDocuments.repositories).toHaveLength(2);
    act(() => useUiStore.getState().openRepo(source));
    expect(useUiStore.getState().repoPath).toBe(source.root);
    expect(useUiStore.getState().repoTab).toBe("worktrees");
  });

  it("explicit row opening returns an existing worktree to Changes without losing its saved History or changing other opens", async () => {
    const source = { root: REPOS[0].path, name: REPOS[0].name };
    const linked = worktree("feature-existing");
    const destination = { root: linked.path, name: "feature-existing" };
    pages.set(source.root, [linked]);
    act(() => {
      const store = useUiStore.getState();
      store.openRepo(destination);
      store.setRepoTab("history");
      store.selectCommit("saved-target-commit");
      store.openRepo(source);
      store.setRepoTab("worktrees");
    });
    show([REPOS[0]], { repoTable: true });
    const row = (await screen.findByText("feature-existing")).closest("li")!;
    await userEvent.click(
      within(row).getByRole("button", { name: "Open worktree" }),
    );
    await waitFor(() =>
      expect(useUiStore.getState().repoPath).toBe(linked.path),
    );
    expect(useUiStore.getState().repoTab).toBe("changes");
    expect(useUiStore.getState().selectedCommitHash).toBe(
      "saved-target-commit",
    );
    expect(useUiStore.getState().workDocuments.repositories).toHaveLength(2);
    // An ordinary revisit still restores manually selected History.
    act(() => {
      const store = useUiStore.getState();
      store.setRepoTab("history");
      store.openRepo(source);
      store.openRepo(destination);
    });
    expect(useUiStore.getState().repoTab).toBe("history");
    expect(useUiStore.getState().selectedCommitHash).toBe(
      "saved-target-commit",
    );
  });
});

describe("Repository inline worktree operations", () => {
  function mountRows() {
    const source = { root: REPOS[0].path, name: REPOS[0].name };
    const linked = worktree("inline-feature");
    const locked = worktree("inline-locked", ACTIVITY, { isLocked: true });
    const detached = worktree("inline-detached", ACTIVITY, {
      isDetached: true,
    });
    pages.set(source.root, [
      worktree("main", ACTIVITY, { path: source.root, isMain: true }),
      linked,
      locked,
      detached,
    ]);
    act(() => {
      useUiStore.getState().openRepo(source);
      useUiStore.getState().setRepoTab("worktrees");
    });
    show([REPOS[0]], { repoTable: true });
    return { source, linked, locked, detached };
  }

  async function menu(branch: string) {
    await userEvent.click(
      await screen.findByRole("button", { name: `Actions for ${branch}` }),
    );
    return within(await screen.findByRole("menu"));
  }

  it("replaces Manage with single row actions, exact rename and lock/unlock, and repo-level repair", async () => {
    const { source, linked, locked } = mountRows();
    await screen.findByText(linked.branch);
    expect(
      screen.queryByRole("button", { name: "Manage", exact: true }),
    ).toBeNull();
    expect(screen.getByRole("button", { name: "New worktree" })).toBeVisible();
    const actions = await menu(linked.branch);
    expect(
      actions.queryByRole("menuitem", { name: /Open worktree/ }),
    ).toBeNull();
    expect(
      actions.queryByRole("menuitem", { name: /Repair links/ }),
    ).toBeNull();
    expect(
      actions.getAllByRole("menuitem", { name: /Remove worktree/ }),
    ).toHaveLength(1);
    await userEvent.click(actions.getByRole("menuitem", { name: "Copy path" }));
    expect(copyText).toHaveBeenCalledWith(linked.path, "Path copied");

    await userEvent.click(
      (await menu(linked.branch)).getByRole("menuitem", { name: "Rename…" }),
    );
    const rename = await screen.findByRole("dialog", {
      name: "Rename worktree",
    });
    const input = within(rename).getByRole("textbox", { name: "Folder name" });
    await userEvent.clear(input);
    await userEvent.type(input, "renamed-link");
    await userEvent.click(
      within(rename).getByRole("button", { name: "Rename" }),
    );
    await waitFor(() =>
      expect(moveUserWorktree).toHaveBeenCalledWith(
        source.root,
        linked.path,
        "/worktrees/renamed-link",
      ),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Rename worktree" }),
      ).toBeNull(),
    );

    await userEvent.click(
      (await menu(linked.branch)).getByRole("menuitem", { name: "Lock…" }),
    );
    const lock = await screen.findByRole("dialog", { name: "Lock worktree" });
    await userEvent.type(
      within(lock).getByRole("textbox", { name: "Reason" }),
      "fixture reason",
    );
    await userEvent.click(within(lock).getByRole("button", { name: "Lock" }));
    await waitFor(() =>
      expect(lockWorktree).toHaveBeenCalledWith(
        source.root,
        linked.path,
        "fixture reason",
      ),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Lock worktree" }),
      ).toBeNull(),
    );

    const lockedMenu = await menu(locked.branch);
    expect(
      lockedMenu.getByRole("menuitem", { name: /Rename.*locked/ }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(
      lockedMenu.getByRole("menuitem", { name: /Remove worktree.*locked/ }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(
      lockedMenu.getByRole("menuitem", { name: /Promote.*locked/ }),
    ).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(lockedMenu.getByRole("menuitem", { name: "Unlock" }));
    await waitFor(() =>
      expect(unlockWorktree).toHaveBeenCalledWith(source.root, locked.path),
    );

    await userEvent.click(screen.getByRole("button", { name: "Repair links" }));
    await waitFor(() =>
      expect(repairWorktrees).toHaveBeenCalledWith(source.root),
    );
  });

  it("protects primary and detached rows and uses the real dirty remove and promote confirmation dialogs", async () => {
    const { linked, detached } = mountRows();
    vi.mocked(gitStatus).mockImplementation(async (path) =>
      path === linked.path
        ? {
            ...cleanStatus,
            entries: [
              { path: "notes.txt", staged: null, unstaged: "modified" },
            ],
          }
        : cleanStatus,
    );
    const primary = await menu("main");
    expect(
      primary.getByRole("menuitem", { name: /Rename.*primary/ }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(
      primary.getByRole("menuitem", { name: /Remove worktree.*primary/ }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(primary.queryByRole("menuitem", { name: /Lock/ })).toBeNull();
    expect(primary.queryByRole("menuitem", { name: /Promote/ })).toBeNull();
    await userEvent.keyboard("{Escape}");
    expect(
      (await menu(detached.branch)).queryByRole("menuitem", {
        name: /Promote/,
      }),
    ).toBeNull();
    await userEvent.keyboard("{Escape}");

    await userEvent.click(
      (await menu(linked.branch)).getByRole("menuitem", {
        name: "Promote to main workspace…",
      }),
    );
    const promote = await screen.findByRole("dialog", {
      name: "Promote to main workspace?",
    });
    expect(promote).toHaveTextContent(linked.path);
    expect(
      await within(promote).findByText(/has uncommitted changes/),
    ).toBeVisible();
    expect(
      within(promote).getByRole("button", { name: /Promote/ }),
    ).toBeDisabled();
    await userEvent.click(
      within(promote).getByRole("button", { name: "Cancel" }),
    );

    await userEvent.click(
      (await menu(linked.branch)).getByRole("menuitem", {
        name: "Remove worktree…",
      }),
    );
    const remove = await screen.findByRole("dialog", {
      name: "Delete this worktree?",
    });
    expect(await within(remove).findByText("notes.txt")).toBeVisible();
    expect(
      within(remove).getByRole("button", { name: "Force remove" }),
    ).toBeEnabled();
    await userEvent.click(
      within(remove).getByRole("button", { name: "Cancel" }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("new worktree opens the creation form only and cancel returns to the inline table", async () => {
    mountRows();
    await screen.findByText("inline-feature");
    await userEvent.click(screen.getByRole("button", { name: "New worktree" }));
    const dialog = await screen.findByRole("dialog", { name: "New worktree" });
    expect(
      within(dialog).queryByRole("button", { name: "Back to worktrees" }),
    ).toBeNull();
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Cancel" }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("inline-feature")).toBeVisible();
  });
});

describe("Worktree table scrolling", () => {
  it.each(["repository", "all"] as const)(
    "loads only the next batch at the bottom of the %s table, retains rows and resets search",
    async (mode) => {
      pages.set(
        REPOS[0].path,
        Array.from({ length: 21 }, (_, index) =>
          worktree("row-" + index, ACTIVITY - index),
        ),
      );
      show([REPOS[0]], {
        repoTable: mode === "repository",
        manage: mode === "all",
      });
      await screen.findByText("row-0");
      const pane = document.querySelector<HTMLDivElement>(
        "[data-worktree-table-scroll]",
      );
      expect(pane).not.toBeNull();
      if (!pane) throw Error("missing scroll pane");
      const shell = pane.closest(".ge-worktrees-table");
      const root = pane.parentElement;
      expect(shell?.parentElement).not.toBe(pane);
      expect(root?.parentElement).toBe(shell);
      expect(root).toHaveClass("ge-worktrees-scroll-root");
      expect(pane).toHaveClass("ge-worktrees-scroll-viewport");
      expect(pane).toHaveAttribute("role", "region");
      expect(pane.querySelector(".ge-worktrees-heading")?.parentElement).toBe(
        pane,
      );
      expect(
        shell?.querySelectorAll("[data-worktree-table-scroll]"),
      ).toHaveLength(1);
      expect(shell).not.toHaveClass("overflow-auto");
      const rowCount = () => pane.querySelectorAll("li").length;
      Object.defineProperties(pane, {
        clientHeight: { configurable: true, get: () => 260 },
        scrollHeight: { configurable: true, get: () => rowCount() * 60 + 32 },
      });
      expect(rowCount()).toBe(8);
      expect(
        screen.queryByRole("button", { name: "Show more worktrees" }),
      ).toBeNull();
      const first = screen.getByText("row-0").closest("li");
      pane.scrollTop = 25;
      fireEvent.scroll(pane);
      expect(rowCount()).toBe(8);
      pane.scrollTop = pane.scrollHeight - pane.clientHeight;
      fireEvent.scroll(pane);
      await waitFor(() => expect(rowCount()).toBe(16));
      expect(screen.getByText("row-0").closest("li")).toBe(first);
      pane.scrollTop = pane.scrollHeight - pane.clientHeight;
      fireEvent.scroll(pane);
      await waitFor(() => expect(rowCount()).toBe(21));
      fireEvent.scroll(pane);
      expect(rowCount()).toBe(21);
      await userEvent.type(
        screen.getByRole("textbox", {
          name:
            mode === "repository"
              ? "Search worktrees"
              : "Search repo, branch or path",
        }),
        "row-20",
      );
      expect(rowCount()).toBe(1);
      expect(screen.getByText("row-20")).toBeVisible();
      expect(pane.scrollTop).toBe(0);
    },
  );
});
