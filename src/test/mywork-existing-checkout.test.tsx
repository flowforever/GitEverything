import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { open as openDirectory } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectWorkRepoDialog } from "@/features/mywork/ConnectWorkRepoDialog";
import { MyWorkScreen } from "@/features/mywork/MyWorkScreen";
import {
  proveOrderedWorkRepoCandidates,
  proveWorkRepoCheckout,
} from "@/features/mywork/work-repo-checkout";
import { CloneRepoDialog } from "@/features/welcome/CloneRepoDialog";
import type { MyWorkItem, RepoInfo, RepoOrigin } from "@/lib/git/types";
import type { UserWorktree } from "@/lib/git/worktree";
import {
  type AppSettings,
  DEFAULT_SETTINGS,
  type RecentRepo,
} from "@/lib/settings/api";
import { reviewOriginKey } from "@/lib/settings/review-checkouts";
import { registerRepoShellWarmup, useUiStore } from "@/lib/stores/ui";
import { repositoryDocumentId } from "@/lib/stores/work-documents";
import { toastError } from "@/lib/toast";
import { getTransport, installTransport } from "@/lib/transport";

const ROOT = "/work/ai-worker-review/jorm-lib";
const PARENT = "/work/ai-worker-review";
const ITEM: MyWorkItem = {
  provider: "gitlab",
  host: "git.ringcentral.com",
  repoFullName: "jorm/jorm-lib",
  repoOwner: "jorm",
  repoName: "jorm-lib",
  number: 61,
  title: "Review an existing local checkout",
  isPullRequest: true,
  isDraft: false,
  updatedAt: "2026-11-17T01:00:00Z",
  url: "https://git.ringcentral.com/jorm/jorm-lib/-/merge_requests/61",
};
const ISSUE: MyWorkItem = {
  ...ITEM,
  number: 81,
  title: "Fix reported issue",
  isPullRequest: false,
  url: `https://${ITEM.host}/${ITEM.repoFullName}/-/issues/81`,
};
const SECOND_ISSUE: MyWorkItem = {
  ...ISSUE,
  number: 82,
  title: "Second issue",
  url: `https://${ITEM.host}/${ITEM.repoFullName}/-/issues/82`,
};
const ORIGIN: RepoOrigin = {
  host: ITEM.host,
  authority: ITEM.host,
  path: ITEM.repoFullName,
  provider: ITEM.provider,
};
const OTHER: RecentRepo = {
  path: `${PARENT}/ai-rules`,
  name: "ai-rules",
  owner: "tools",
  repoName: "ai-rules",
  host: ITEM.host,
  provider: "gitlab",
  lastOpenedAt: "2026-11-17T01:00:00Z",
};
let settings: AppSettings;
let githubItems: MyWorkItem[];
let calls: { command: string; args?: Record<string, unknown> }[];
let registered: RecentRepo[];
let directories: Set<string>;
let checkouts: Map<string, RepoOrigin>;
let validationWait: Promise<RepoInfo> | null;
let originWait: Promise<RepoOrigin> | null;
let originWaitAfter: number;
let originReads: number;
let worktreeWait: Promise<UserWorktree[]> | null;
let previousTransport: ReturnType<typeof getTransport>;
const clients: QueryClient[] = [];
const originalScrollTo = Object.getOwnPropertyDescriptor(
  Element.prototype,
  "scrollTo",
);

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: vi.fn(async () => undefined),
}));
vi.mock("@/lib/toast", () => ({ toastError: vi.fn() }));
vi.mock("@/lib/repo-lens/queries", async (original) => ({
  ...(await original<typeof import("@/lib/repo-lens/queries")>()),
  applyRepoLens: vi.fn(),
}));
vi.mock("@/features/repository/useOpenRepoByPath", async () => {
  const ui = await import("@/lib/stores/ui");
  return {
    claimRepoOpen: ui.claimRepoOpen,
    useOpenRecordedRepo: () => async (info: RepoInfo) =>
      ui.useUiStore.getState().openRepo(info),
  };
});
vi.mock("@/lib/settings/queries", async (original) => ({
  ...(await original<typeof import("@/lib/settings/queries")>()),
  useSettings: () => ({ data: settings, isPending: false }),
  useAddRecentRepo: () => ({
    mutateAsync: async (repo: RecentRepo) => {
      registered.push(repo);
      settings = {
        ...settings,
        recentRepos: [
          repo,
          ...settings.recentRepos.filter((r) => r.path !== repo.path),
        ],
      };
      return settings;
    },
  }),
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

beforeEach(() => {
  vi.clearAllMocks();
  previousTransport = getTransport();
  // The real virtualizer reads clientWidth/clientHeight; jsdom has no layout.
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
  Object.defineProperty(Element.prototype, "scrollTo", {
    configurable: true,
    value: () => undefined,
  });
  settings = { ...structuredClone(DEFAULT_SETTINGS), recentRepos: [OTHER] };
  calls = [];
  githubItems = [];
  registered = [];
  directories = new Set([ROOT]);
  checkouts = new Map([[ROOT, ORIGIN]]);
  validationWait = null;
  originWait = null;
  originWaitAfter = 1;
  originReads = 0;
  worktreeWait = null;
  useUiStore.setState(useUiStore.getInitialState(), true);
  installTransport({
    invoke: async <T,>(
      command: string,
      args?: Record<string, unknown>,
    ): Promise<T> => {
      calls.push({ command, args });
      if (command === "github_work_accounts")
        return (
          githubItems.length ? [{ host: "github.com", login: "reviewer" }] : []
        ) as T;
      if (command === "github_work_items")
        return { items: githubItems, truncated: false } as T;
      if (command === "gitlab_work_hosts") return [ITEM.host] as T;
      if (command === "gitlab_work_accounts")
        return [{ host: ITEM.host, login: "reviewer", accountId: "42" }] as T;
      if (command === "forge_work_discussion_counts")
        return [{ url: ITEM.url, count: 3 }] as T;
      if (command === "gitlab_work_items")
        return {
          items: args?.section === "issues" ? [ISSUE, SECOND_ISSUE] : [ITEM],
          truncated: false,
        } as T;
      if (command === "gitlab_work_todos")
        return { items: [], truncated: false } as T;
      if (command === "path_is_dir")
        return directories.has(String(args?.path)) as T;
      if (command === "validate_repo") {
        const path = String(args?.path);
        if (path === ROOT && validationWait) return (await validationWait) as T;
        if (checkouts.has(path))
          return { root: path, name: path.split("/").at(-1) } as T;
        throw { kind: "notARepo", message: `not a git repository: ${path}` };
      }
      if (command === "repo_origin_path") {
        if (String(args?.repoPath) === ROOT) {
          originReads += 1;
          if (originWait && originReads >= originWaitAfter)
            return (await originWait) as T;
        }
        return (checkouts.get(String(args?.repoPath)) ?? {
          host: "",
          authority: "",
          path: "",
          provider: "",
        }) as T;
      }
      if (command === "git_worktree_list_user")
        return (worktreeWait ? await worktreeWait : []) as T;
      if (command === "forge_clone") return ROOT as T;
      throw new Error(`Unexpected command: ${command}`);
    },
  });
});

afterEach(() => {
  cleanup();
  for (const client of clients.splice(0)) client.clear();
  installTransport(previousTransport);
  vi.restoreAllMocks();
  if (originalScrollTo)
    Object.defineProperty(Element.prototype, "scrollTo", originalScrollTo);
  else Reflect.deleteProperty(Element.prototype, "scrollTo");
});

function show(content: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  clients.push(client);
  return render(
    <QueryClientProvider client={client}>{content}</QueryClientProvider>,
  );
}

function cloneDialog(
  connected: (info: RepoInfo, stillValid: () => boolean) => Promise<void>,
  reuse = true,
) {
  return show(
    <CloneRepoDialog
      open
      onOpenChange={() => undefined}
      target={{
        provider: ITEM.provider,
        cloneUrl: `https://${ITEM.host}/${ITEM.repoFullName}.git`,
        name: ITEM.repoName,
      }}
      reuseFor={reuse ? ITEM : undefined}
      onCloned={connected}
    />,
  );
}

async function submitClone() {
  fireEvent.change(await screen.findByRole("textbox", { name: "Local path" }), {
    target: { value: PARENT },
  });
  fireEvent.click(screen.getByRole("button", { name: /^Clone$/ }));
}

describe("My works existing checkout discovery", () => {
  const registeredCheckout = (): RecentRepo => ({
    path: ROOT,
    name: ITEM.repoName,
    owner: ITEM.repoOwner,
    repoName: ITEM.repoName,
    host: ITEM.host,
    provider: ITEM.provider,
    lastOpenedAt: OTHER.lastOpenedAt,
  });

  it("waits for a registered checkout's live origin beyond the optional worktree budget", async () => {
    const pending = deferred<RepoOrigin>();
    originWait = pending.promise;
    settings.recentRepos = [registeredCheckout()];
    show(<MyWorkScreen />);
    const row = (await screen.findByText(ITEM.title)).closest(
      '[role="option"]',
    )!;
    expect(row).toHaveAttribute("aria-selected", "false");
    expect(
      await screen.findByRole("img", { name: "3 discussion threads" }),
    ).toBeInTheDocument();
    let now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now);
    fireEvent.click(row);
    expect(row).toHaveAttribute("aria-busy", "true");
    expect(useUiStore.getState().selectedPr).toBeNull();
    await waitFor(() => expect(originReads).toBe(1));
    expect(row).toHaveAttribute("aria-selected", "false");

    now += 2000;
    await act(async () => pending.resolve(ORIGIN));

    await waitFor(() =>
      expect(useUiStore.getState().selectedPr?.id).toBe(String(ITEM.number)),
    );
    expect(useUiStore.getState().repoPath).toBe(ROOT);
    expect(screen.queryByText("Connect a local repository")).toBeNull();
    expect(
      calls.filter(
        (call) => call.command === "validate_repo" && call.args?.path === ROOT,
      ),
    ).toHaveLength(1);
    expect(registered).toEqual([]);
  });

  it("does not wait for unrelated repository shell warmup after exact MR proof", async () => {
    const coldShell = deferred<void>();
    const warm = vi.fn(() => ({
      settled: coldShell.promise,
      stillCurrent: () => true,
    }));
    registerRepoShellWarmup(warm);
    try {
      settings.recentRepos = [registeredCheckout()];
      show(<MyWorkScreen />);
      fireEvent.click(await screen.findByText(ITEM.title));
      await waitFor(() =>
        expect(useUiStore.getState().selectedPr?.id).toBe(String(ITEM.number)),
      );
      expect(useUiStore.getState().repoPath).toBe(ROOT);
      expect(warm).not.toHaveBeenCalled();
    } finally {
      coldShell.resolve();
      registerRepoShellWarmup(() => ({
        settled: Promise.resolve(),
        stillCurrent: () => true,
      }));
    }
  });

  it("immediately acknowledges opening an already-known MR while re-proving checkout identity", async () => {
    settings.recentRepos = [registeredCheckout()];
    const pending = deferred<RepoOrigin>();
    originWait = pending.promise;
    useUiStore.getState().addBackgroundWorkDocument({
      host: ITEM.host,
      repoFullName: ITEM.repoFullName,
      number: ITEM.number,
      title: ITEM.title,
      url: ITEM.url,
      repoPath: ROOT,
      repoName: ITEM.repoName,
    });
    show(<MyWorkScreen />);
    const row = (await screen.findByText(ITEM.title)).closest(
      '[role="option"]',
    )!;
    fireEvent.click(row);
    expect(row).toHaveAttribute("aria-busy", "true");
    expect(useUiStore.getState().selectedPr).toBeNull();
    await waitFor(() => expect(originReads).toBe(1));
    await act(async () => pending.resolve(ORIGIN));
    await waitFor(() =>
      expect(useUiStore.getState().selectedPr?.id).toBe(String(ITEM.number)),
    );
    expect(row).toHaveAttribute("aria-busy", "false");
    expect(useUiStore.getState().workDocuments.documents).toHaveLength(1);
    expect(registered).toEqual([]);
  });

  it("opens a newly saved picker connection even when its next live proof is slow", async () => {
    settings.recentRepos = [];
    const pending = deferred<RepoOrigin>();
    originWait = pending.promise;
    originWaitAfter = 2;
    vi.mocked(openDirectory).mockResolvedValue(ROOT);
    show(<MyWorkScreen />);
    fireEvent.click(await screen.findByText(ITEM.title));
    const choose = await screen.findByRole("button", {
      name: "Choose local repository",
    });
    let now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now);
    fireEvent.click(choose);
    await waitFor(() =>
      expect(
        originReads >= 2 ||
          useUiStore.getState().selectedPr?.id === String(ITEM.number),
      ).toBe(true),
    );

    now += 2000;
    await act(async () => pending.resolve(ORIGIN));

    await waitFor(() =>
      expect(useUiStore.getState().selectedPr?.id).toBe(String(ITEM.number)),
    );
    expect(screen.queryByText("Connect a local repository")).toBeNull();
    expect(registered).toHaveLength(1);
    expect(settings.recentRepos[0]).toMatchObject({
      path: ROOT,
      host: ITEM.host,
      owner: ITEM.repoOwner,
      repoName: ITEM.repoName,
      provider: ITEM.provider,
    });
  });

  it("still requests a connection when a slow live origin proves another namespace", async () => {
    const pending = deferred<RepoOrigin>();
    originWait = pending.promise;
    settings.recentRepos = [registeredCheckout()];
    show(<MyWorkScreen />);
    const row = await screen.findByText(ITEM.title);
    let now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now);
    fireEvent.click(row);
    await waitFor(() => expect(originReads).toBe(1));

    now += 2000;
    await act(async () =>
      pending.resolve({ ...ORIGIN, path: "another/jorm-lib" }),
    );

    expect(await screen.findByText("Connect a local repository")).toBeTruthy();
    expect(useUiStore.getState().selectedPr).toBeNull();
    expect(registered).toEqual([]);
  });

  it("retires a slow origin proof after a newer Settings navigation", async () => {
    const pending = deferred<RepoOrigin>();
    originWait = pending.promise;
    settings.recentRepos = [registeredCheckout()];
    show(<MyWorkScreen />);
    const row = await screen.findByText(ITEM.title);
    let now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now);
    fireEvent.click(row);
    await waitFor(() => expect(originReads).toBe(1));

    now += 2000;
    act(() => useUiStore.getState().openSettings());
    await act(async () => pending.resolve(ORIGIN));

    expect(useUiStore.getState().view).toBe("settings");
    expect(useUiStore.getState().workDocuments.documents).toHaveLength(0);
    expect(screen.queryByText("Connect a local repository")).toBeNull();
    expect(registered).toEqual([]);
  });

  it("keeps the optional worktree budget after the checkout is proven", async () => {
    settings.recentRepos = [registeredCheckout()];
    const pending = deferred<UserWorktree[]>();
    worktreeWait = pending.promise;
    show(<MyWorkScreen />);
    const row = await screen.findByText(ITEM.title);
    let now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now);
    fireEvent.click(row);
    await waitFor(() =>
      expect(
        calls.some((call) => call.command === "git_worktree_list_user"),
      ).toBe(true),
    );

    now += 2000;
    const tree = (path: string, isMain: boolean): UserWorktree => ({
      path,
      branch: isMain ? "main" : "review",
      head: "a".repeat(40),
      isMain,
      isDetached: false,
      isLocked: false,
      lockReason: "",
      lastActivityMs: null,
    });
    await act(async () =>
      pending.resolve([tree(ROOT, true), tree(`${ROOT}-review`, false)]),
    );

    await waitFor(() =>
      expect(useUiStore.getState().selectedPr?.id).toBe(String(ITEM.number)),
    );
    expect(useUiStore.getState().repoPath).toBe(ROOT);
    expect(calls.some((call) => call.command.includes("head_ref"))).toBe(false);
  });

  it.each(["missing", "unclassified", "stale"] as const)(
    "opens the existing default clone target when recent metadata is %s",
    async (classification) => {
      if (classification !== "missing")
        settings.recentRepos = [
          {
            path: ROOT,
            name: ITEM.repoName,
            lastOpenedAt: OTHER.lastOpenedAt,
            ...(classification === "stale"
              ? {
                  host: "old.test",
                  provider: "github",
                  owner: "old",
                  repoName: "renamed",
                }
              : {}),
          },
        ];
      show(<MyWorkScreen />);

      fireEvent.click(await screen.findByText(ITEM.title));

      await waitFor(() =>
        expect(useUiStore.getState().selectedPr).toEqual({
          kind: "remote",
          id: String(ITEM.number),
        }),
      );
      expect(useUiStore.getState().repoPath).toBe(ROOT);
      expect(
        useUiStore.getState().workDocuments.documents[0].repoFullName,
      ).toBe(ITEM.repoFullName);
      expect(registered).toEqual([
        expect.objectContaining({
          path: ROOT,
          host: ITEM.host,
          provider: ITEM.provider,
          owner: ITEM.repoOwner,
          repoName: ITEM.repoName,
        }),
      ]);
      expect(calls.some((call) => call.command === "forge_clone")).toBe(false);
      expect(screen.queryByText("Connect a local repository")).toBeNull();
    },
  );

  it.each(["automatic", "explicit", "stale"] as const)(
    "opens the matching clone with a %s code-review preference",
    async (mode) => {
      const preferred = "/other/renamed-clone";
      const origin = reviewOriginKey(ORIGIN.authority, ORIGIN.path);
      settings.recentRepos = [
        {
          ...OTHER,
          path: ROOT,
          name: ITEM.repoName,
          owner: ITEM.repoOwner,
          repoName: ITEM.repoName,
          reviewOrigin: origin,
        },
        {
          ...OTHER,
          path: preferred,
          name: "renamed-clone",
          reviewOrigin: origin,
          reviewDefaultFor: mode === "automatic" ? undefined : origin,
        },
      ];
      checkouts.set(
        preferred,
        mode === "stale" ? { ...ORIGIN, path: "other/jorm-lib" } : ORIGIN,
      );
      show(<MyWorkScreen />);
      fireEvent.click(await screen.findByText(ITEM.title));
      await waitFor(() =>
        expect(useUiStore.getState().selectedPr?.id).toBe(String(ITEM.number)),
      );
      expect(useUiStore.getState().repoPath).toBe(
        mode === "explicit" ? preferred : ROOT,
      );
    },
  );

  it("does not navigate when proof finishes after a newer Settings navigation", async () => {
    const pending = deferred<RepoInfo>();
    validationWait = pending.promise;
    show(<MyWorkScreen />);
    fireEvent.click(await screen.findByText(ITEM.title));
    await waitFor(() =>
      expect(calls.some((call) => call.command === "validate_repo")).toBe(true),
    );

    act(() => useUiStore.getState().openSettings());
    await act(async () => pending.resolve({ root: ROOT, name: ITEM.repoName }));

    expect(useUiStore.getState().view).toBe("settings");
    expect(useUiStore.getState().workDocuments.documents).toHaveLength(0);
    expect(registered).toEqual([]);
  });
});

describe("My Works issue routing", () => {
  const registered = (path = ROOT): RecentRepo => ({
    path,
    name: ISSUE.repoName,
    owner: ISSUE.repoOwner,
    repoName: ISSUE.repoName,
    host: ISSUE.host,
    provider: ISSUE.provider,
    lastOpenedAt: OTHER.lastOpenedAt,
  });
  function openIssues() {
    useUiStore.getState().setWorkCategory("issues");
    return show(<MyWorkScreen />);
  }
  function expectIssueLanding(path: string, number: number) {
    const state = useUiStore.getState();
    expect(state.repoPath).toBe(path);
    expect(state.repoTab).toBe("issues");
    expect(state.selectedIssue).toEqual({ kind: "remote", id: String(number) });
    expect(state.workDocuments.activeId).toBe(
      repositoryDocumentId({ repoPath: path }),
    );
    expect(
      state.workDocuments.repositories?.filter((doc) => doc.repoPath === path),
    ).toHaveLength(1);
    expect(state.pendingIssueReveal).toMatchObject({ repoPath: path, number });
  }
  it("opens a new Repo tab for the exact issue without probing MR branches", async () => {
    settings.recentRepos = [registered()];
    openIssues();
    fireEvent.click(await screen.findByText(ISSUE.title));
    await waitFor(() => expectIssueLanding(ROOT, 81));
    expect(calls.some((c) => c.command === "git_worktree_list_user")).toBe(
      false,
    );
    expect(openUrl).not.toHaveBeenCalled();
  });
  it("reuses an already-open matching Repo tab even when that checkout is absent from recents", async () => {
    settings.recentRepos = [];
    useUiStore.getState().openRepo({ root: ROOT, name: ISSUE.repoName });
    useUiStore.getState().openMyWork();
    openIssues();
    const input = screen.getByRole("combobox", { name: "Filter your work" });
    fireEvent.change(input, { target: { value: ISSUE.title } });
    await screen.findByText(ISSUE.title);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expectIssueLanding(ROOT, 81));
    expect(openUrl).not.toHaveBeenCalled();
  });
  it("uses the explicit default when there are multiple verified clones", async () => {
    const clone = ROOT + "-default";
    checkouts.set(clone, ORIGIN);
    settings.recentRepos = [
      registered(),
      {
        ...registered(clone),
        reviewDefaultFor: reviewOriginKey(ISSUE.host, ISSUE.repoFullName),
      },
    ];
    useUiStore.getState().openRepo({ root: ROOT, name: ISSUE.repoName });
    useUiStore.getState().openMyWork();
    openIssues();
    fireEvent.click(await screen.findByText(ISSUE.title));
    await waitFor(() => expectIssueLanding(clone, 81));
    expect(openUrl).not.toHaveBeenCalled();
  });
  it("refuses the same repo name on a different host and uses browser fallback without cloning", async () => {
    settings.recentRepos = [registered()];
    checkouts.set(ROOT, {
      ...ORIGIN,
      host: "git.other.test",
      authority: "git.other.test",
    });
    openIssues();
    fireEvent.click(await screen.findByText(ISSUE.title));
    await waitFor(() => expect(openUrl).toHaveBeenCalledWith(ISSUE.url));
    expect(useUiStore.getState().view).toBe("mywork");
    expect(calls.some((c) => c.command === "forge_clone")).toBe(false);
  });
  it("opens remote-only issues in the browser when no local checkout is known", async () => {
    settings.recentRepos = [];
    openIssues();
    fireEvent.click(await screen.findByText(ISSUE.title));
    await waitFor(() => expect(openUrl).toHaveBeenCalledWith(ISSUE.url));
    expect(useUiStore.getState().workDocuments.repositories ?? []).toHaveLength(
      0,
    );
  });
  it("a late origin proof cannot replace a newer issue selection", async () => {
    settings.recentRepos = [registered()];
    const pending = deferred<RepoOrigin>();
    originWait = pending.promise;
    openIssues();
    fireEvent.click(await screen.findByText(ISSUE.title));
    await waitFor(() => expect(originReads).toBe(1));
    originWait = null;
    fireEvent.click(await screen.findByText(SECOND_ISSUE.title));
    await waitFor(() => expectIssueLanding(ROOT, 82));
    await act(async () => pending.resolve(ORIGIN));
    expectIssueLanding(ROOT, 82);
    expect(openUrl).not.toHaveBeenCalled();
  });
});

describe("GitHub review reopens use the exact local checkout", () => {
  const item: MyWorkItem = {
    ...ITEM,
    provider: "github",
    host: "github.com",
    repoFullName: "Jorm/Jorm-Lib",
    repoOwner: "Jorm",
    repoName: "Jorm-Lib",
    number: 91,
    title: "GitHub existing checkout",
    url: "https://github.com/Jorm/Jorm-Lib/pull/91",
  };
  const origin: RepoOrigin = {
    host: "github.com",
    authority: "github.com",
    path: "jorm/jorm-lib",
    provider: "github",
  };
  const row = (path: string, extra: Partial<RecentRepo> = {}): RecentRepo => ({
    ...OTHER,
    path,
    host: item.host,
    provider: item.provider,
    owner: item.repoOwner,
    repoName: item.repoName,
    name: "renamed-local",
    ...extra,
  });
  const setup = () => {
    settings.myWorkIncludeGitHub = true;
    githubItems = [item];
    checkouts.set(ROOT, origin);
  };
  const click = async () => {
    fireEvent.click(await screen.findByText(item.title));
  };
  const expectReview = async (path: string) => {
    await waitFor(() => {
      expect(useUiStore.getState().repoPath).toBe(path);
      expect(useUiStore.getState().selectedPr?.id).toBe("91");
      expect(useUiStore.getState().workDocuments.documents[0].provider).toBe(
        "github",
      );
      expect(useUiStore.getState().workDocumentConnection).toBeNull();
    });
    expect(screen.queryByText("Connect a local repository")).toBeNull();
    expect(calls.some((c) => c.command === "forge_clone")).toBe(false);
  };
  it("opens and reopens the exact GitHub PR from My Works without showing Clone", async () => {
    setup();
    settings.recentRepos = [row(ROOT)];
    show(<MyWorkScreen />);
    await click();
    await expectReview(ROOT);
    act(() => useUiStore.getState().openMyWork());
    await click();
    await expectReview(ROOT);
    expect(useUiStore.getState().workDocuments.documents).toHaveLength(1);
  });
  it("finds a renamed opened checkout even if removed from recents", async () => {
    setup();
    checkouts.delete(ROOT);
    const opened = "/different/workspace/renamed-checkout";
    checkouts.set(opened, origin);
    settings.recentRepos = [];
    act(() => {
      useUiStore
        .getState()
        .openRepo({ root: opened, name: "renamed-checkout" });
      useUiStore.getState().openMyWork();
    });
    show(<MyWorkScreen />);
    await click();
    await expectReview(opened);
  });
  it("a stale saved checkout never wins; re-proves the configured default ahead of another clone", async () => {
    setup();
    const wrong = "/workspace/stale";
    const other = "/workspace/other-clone";
    checkouts.set(wrong, { ...origin, path: "fork/jorm-lib" });
    checkouts.set(other, origin);
    settings.recentRepos = [
      row(other),
      row(ROOT, {
        reviewDefaultFor: reviewOriginKey(item.host, item.repoFullName),
      }),
    ];
    useUiStore.getState().addBackgroundWorkDocument({
      provider: item.provider,
      host: item.host,
      repoFullName: item.repoFullName,
      url: item.url,
      number: item.number,
      title: item.title,
      repoPath: wrong,
      repoName: "stale",
    });
    show(<MyWorkScreen />);
    await click();
    await expectReview(ROOT);
  });
  it("a legacy colliding tab ID cannot redirect a newly clicked GitHub provider row", async () => {
    setup();
    settings.recentRepos = [row(ROOT)];
    useUiStore.getState().addBackgroundWorkDocument({
      provider: "gitlab",
      host: item.host,
      repoFullName: item.repoFullName,
      url: `https://${item.host}/${item.repoFullName}/-/merge_requests/${item.number}`,
      number: item.number,
      title: "Legacy wrong provider",
      repoPath: "/old",
      repoName: "old",
    });
    show(<MyWorkScreen />);
    await click();
    await expectReview(ROOT);
    expect(useUiStore.getState().workDocuments.documents).toHaveLength(1);
  });
  it("an unrelated fork or host with the same repo name cannot prevent the missing-checkout prompt", async () => {
    setup();
    const wrong = "/workspace/wrong-host";
    checkouts.set(ROOT, { ...origin, path: "fork/jorm-lib" });
    checkouts.set(wrong, {
      ...origin,
      host: "github.enterprise.test",
      authority: "github.enterprise.test",
    });
    settings.recentRepos = [row(ROOT), row(wrong)];
    show(<MyWorkScreen />);
    await click();
    await screen.findByText("Connect a local repository");
    expect(useUiStore.getState().selectedPr).toBeNull();
    expect(calls.some((c) => c.command === "forge_clone")).toBe(false);
  });
});

describe("explicit MR clone destination", () => {
  it("reuses a verified existing checkout without attempting a clone", async () => {
    const connected = vi.fn(async () => undefined);
    cloneDialog(connected);

    await submitClone();

    await waitFor(() =>
      expect(connected).toHaveBeenCalledWith(
        { root: ROOT, name: ITEM.repoName },
        expect.any(Function),
      ),
    );
    expect(calls.some((call) => call.command === "repo_origin_path")).toBe(
      true,
    );
    expect(calls.some((call) => call.command === "forge_clone")).toBe(false);
  });

  it.each([
    { host: "other.test" },
    { authority: `${ITEM.host}:8443` },
    { path: "another/jorm-lib" },
    { provider: "github" },
    { authority: "" },
  ])(
    "refuses an occupied checkout with an unproven identity: %j",
    async (mismatch) => {
      checkouts.set(ROOT, { ...ORIGIN, ...mismatch });
      const connected = vi.fn(async () => undefined);
      cloneDialog(connected);

      await submitClone();

      await waitFor(() => expect(toastError).toHaveBeenCalled());
      expect(calls.some((call) => call.command === "forge_clone")).toBe(false);
      expect(connected).not.toHaveBeenCalled();
      expect(registered).toEqual([]);
      expect(toastError).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringMatching(/already exists.*choose/i),
        }),
      );
    },
  );

  it("leaves an existing non-repository directory untouched", async () => {
    checkouts.delete(ROOT);
    const connected = vi.fn(async () => undefined);
    cloneDialog(connected);

    await submitClone();

    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(calls.some((call) => call.command === "forge_clone")).toBe(false);
    expect(connected).not.toHaveBeenCalled();
    expect(directories.has(ROOT)).toBe(true);
  });

  it("refuses a nested directory that validates as its enclosing checkout", async () => {
    validationWait = Promise.resolve({
      root: PARENT,
      name: "ai-worker-review",
    });
    checkouts.set(PARENT, ORIGIN);
    const connected = vi.fn(async () => undefined);
    cloneDialog(connected);

    await submitClone();

    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(calls.some((call) => call.command === "forge_clone")).toBe(false);
    expect(connected).not.toHaveBeenCalled();
    expect(registered).toEqual([]);
  });

  it("does not reopen a canceled MR when existing-checkout proof finishes late", async () => {
    const pending = deferred<RepoOrigin>();
    originWait = pending.promise;
    const connected = vi.fn(async () => undefined);
    const host = cloneDialog(connected);
    await submitClone();
    await waitFor(() =>
      expect(calls.some((call) => call.command === "repo_origin_path")).toBe(
        true,
      ),
    );

    host.unmount();
    await act(async () => pending.resolve(ORIGIN));

    expect(calls.some((call) => call.command === "forge_clone")).toBe(false);
    expect(connected).not.toHaveBeenCalled();
  });

  it("preserves generic targeted-clone behavior without an explicit MR identity", async () => {
    const connected = vi.fn(async () => undefined);
    cloneDialog(connected, false);

    await submitClone();

    await waitFor(() => expect(connected).toHaveBeenCalled());
    expect(calls.some((call) => call.command === "forge_clone")).toBe(true);
    expect(calls.some((call) => call.command === "path_is_dir")).toBe(false);
  });
});

it("retires a manually picked checkout when its Connect dialog unmounts", async () => {
  const pending = deferred<RepoInfo>();
  validationWait = pending.promise;
  vi.mocked(openDirectory).mockResolvedValue(ROOT);
  const connected = vi.fn(async () => undefined);
  const host = show(
    <ConnectWorkRepoDialog
      item={ITEM}
      onClose={() => undefined}
      onConnected={connected}
    />,
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Choose local repository" }),
  );
  await waitFor(() =>
    expect(calls.some((call) => call.command === "validate_repo")).toBe(true),
  );

  host.unmount();
  await act(async () => pending.resolve({ root: ROOT, name: ITEM.repoName }));

  expect(connected).not.toHaveBeenCalled();
  expect(registered).toEqual([]);
});

it("requires the full web authority before connecting a manually picked checkout", async () => {
  checkouts.set(ROOT, { ...ORIGIN, authority: `${ITEM.host}:8443` });
  vi.mocked(openDirectory).mockResolvedValue(ROOT);
  const connected = vi.fn(async () => undefined);
  show(
    <ConnectWorkRepoDialog
      item={ITEM}
      onClose={() => undefined}
      onConnected={connected}
    />,
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Choose local repository" }),
  );

  await waitFor(() => expect(toastError).toHaveBeenCalled());

  expect(connected).not.toHaveBeenCalled();
  expect(registered).toEqual([]);
});

describe("bounded cold-open checkout proof", () => {
  const hints = Array.from(
    { length: 7 },
    (_, index): RecentRepo => ({
      path: `/synthetic/candidate-${index}`,
      name: ITEM.repoName,
      lastOpenedAt: "",
    }),
  );

  it("probes independent fallback hints in parallel but keeps exact preference order", async () => {
    const controls = hints.map(() => deferred<RepoInfo>());
    const started: string[] = [];
    const origins: string[] = [];
    installTransport({
      invoke: async <T,>(
        command: string,
        args?: Record<string, unknown>,
      ): Promise<T> => {
        const path = String(args?.path ?? args?.repoPath);
        const index = hints.findIndex((hint) => hint.path === path);
        if (command === "validate_repo") {
          started.push(path);
          if (index === 0) throw new Error("missing preferred checkout");
          return (await controls[index].promise) as T;
        }
        if (command === "repo_origin_path") {
          origins.push(path);
          return (
            index === 1 ? { ...ORIGIN, path: "wrong/project" } : ORIGIN
          ) as T;
        }
        throw new Error(command);
      },
    });
    const observed: { result?: RecentRepo | null } = {};
    const done = proveOrderedWorkRepoCandidates(ITEM, hints, () => true).then(
      (answer) => {
        observed.result = answer;
      },
    );
    await waitFor(() =>
      expect(started).toEqual(hints.slice(0, 5).map((hint) => hint.path)),
    );
    // Later exact proof must not leapfrog a still-pending higher-priority hint.
    controls[3].resolve({ root: hints[3].path, name: ITEM.repoName });
    controls[2].resolve({ root: hints[2].path, name: ITEM.repoName });
    await waitFor(() => expect(origins).toContain(hints[2].path));
    expect(observed.result).toBeUndefined();
    controls[1].resolve({ root: hints[1].path, name: ITEM.repoName });
    await done;
    expect(observed.result?.path).toBe(hints[2].path);
    controls[4].resolve({ root: hints[4].path, name: ITEM.repoName });
    await Promise.resolve();
    await Promise.resolve();
    expect(origins).not.toContain(hints[4].path);
    expect(started).toHaveLength(5);
  });

  it("reduces synthetic serial fallback latency from 900ms to 300ms with four independent candidates", async () => {
    vi.useFakeTimers();
    try {
      const candidates = hints.slice(0, 5);
      installTransport({
        invoke: async <T,>(
          command: string,
          args?: Record<string, unknown>,
        ): Promise<T> => {
          const path = String(args?.path ?? args?.repoPath);
          await new Promise<void>((resolve) => setTimeout(resolve, 100));
          if (command === "validate_repo") {
            if (path === candidates[0].path) throw new Error("missing");
            return { root: path, name: ITEM.repoName } as T;
          }
          if (command === "repo_origin_path") {
            return (
              path === candidates[4].path
                ? ORIGIN
                : { ...ORIGIN, path: "wrong/project" }
            ) as T;
          }
          throw new Error(command);
        },
      });
      // Baseline exactly models the former serial proof loop, using the same
      // transport and live origin check as the production candidate.
      const serial = async () => {
        for (const candidate of candidates) {
          const info = await proveWorkRepoCheckout(
            ITEM,
            candidate.path,
            () => true,
          );
          if (info) return info.root;
        }
        return null;
      };
      const before = Date.now();
      const previous = serial();
      await vi.runAllTimersAsync();
      expect(await previous).toBe(candidates[4].path);
      expect(Date.now() - before).toBe(900);
      const after = Date.now();
      const current = proveOrderedWorkRepoCandidates(
        ITEM,
        candidates,
        () => true,
      );
      await vi.runAllTimersAsync();
      expect((await current)?.path).toBe(candidates[4].path);
      expect(Date.now() - after).toBe(300);
    } finally {
      vi.useRealTimers();
    }
  });

  it("retires the batch without reading another origin when the user navigates away", async () => {
    let current = true;
    const pending = deferred<RepoInfo>();
    const started: string[] = [];
    const origins: string[] = [];
    installTransport({
      invoke: async <T,>(
        command: string,
        args?: Record<string, unknown>,
      ): Promise<T> => {
        const path = String(args?.path ?? args?.repoPath);
        if (command === "validate_repo") {
          started.push(path);
          if (path === hints[0].path)
            throw new Error("missing preferred checkout");
          return (await pending.promise) as T;
        }
        if (command === "repo_origin_path") {
          origins.push(path);
          return ORIGIN as T;
        }
        throw new Error(command);
      },
    });
    const done = proveOrderedWorkRepoCandidates(ITEM, hints, () => current);
    await waitFor(() => expect(started).toHaveLength(5));
    current = false;
    pending.resolve({ root: hints[1].path, name: ITEM.repoName });
    expect(await done).toBeNull();
    expect(origins).toEqual([]);
    expect(started).toHaveLength(5);
  });
});
