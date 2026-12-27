import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useMemo, useRef, useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DiffViewer } from "@/features/diff/DiffViewer";
import { CommitDetailView } from "@/features/history/CommitDetailView";
import { RepoKeywordSearch } from "@/features/repository/RepoKeywordSearch";
import { RepositoryView } from "@/features/repository/RepositoryView";
import {
  type RepoSearchSnapshot,
  repoSearchKey,
} from "@/features/repository/repo-keyword-search";
import {
  forgeStatus,
  gitCommitDetails,
  gitCommitFileDiff,
  gitCommitFiles,
  gitDiffFile,
  gitFileBase64,
  gitListFilesAtCommit,
  gitLog,
  gitStatus,
} from "@/lib/git/api";
import type { RepoStatus } from "@/lib/git/types";
import { loadSettings, saveSettingsMerged } from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { stubCanvas } from "./canvas-stub";

vi.mock("@/lib/git/api", async (original) => ({
  ...(await original<typeof import("@/lib/git/api")>()),
  gitStatus: vi.fn(),
  gitDiffFile: vi.fn(),
  gitCommitDetails: vi.fn(),
  gitCommitFiles: vi.fn(),
  gitCommitFileDiff: vi.fn(),
  gitFileBase64: vi.fn(),
  gitListFilesAtCommit: vi.fn(),
  gitLog: vi.fn(),
  forgeStatus: vi.fn(),
}));
vi.mock("@/lib/settings/api", async (original) => ({
  ...(await original<typeof import("@/lib/settings/api")>()),
  loadSettings: vi.fn(),
  saveSettingsMerged: vi.fn(async (settings) => settings),
}));
vi.mock("@tauri-apps/api/window", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/window")>()),
  getCurrentWindow: () => ({ setTitle: vi.fn(async () => undefined) }),
}));
const REPO = "/repos/example";
const SHA = "1".repeat(40);
const NEXT = "2".repeat(40);
const path = "changed.txt";
const source = "unchanged.txt";
const status = (oid = SHA): RepoStatus => ({
  branch: {
    name: "main",
    oid,
    detached: false,
    upstream: null,
  } as RepoStatus["branch"],
  entries: [{ path, staged: "modified", unstaged: "modified" }],
});
const patch = (file: string, line: number, text: string) => ({
  filePath: file,
  text: `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -${line} +${line} @@\n-old\n+${text}\n`,
  isBinary: false,
  isTruncated: false,
});
const fresh = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false } } });
const bytes = (text: string) => ({
  base64: btoa(text),
  mime: null,
  size: text.length,
  tooLarge: false,
});
const store = useUiStore.getState();
beforeEach(() => {
  vi.clearAllMocks();
  stubCanvas();
  Element.prototype.scrollIntoView ??= () => undefined;
  Range.prototype.getBoundingClientRect ??= () => new DOMRect();
  vi.mocked(loadSettings).mockResolvedValue(DEFAULT_SETTINGS);
  vi.mocked(saveSettingsMerged).mockImplementation(async (settings) => {
    vi.mocked(loadSettings).mockResolvedValue(settings);
    return settings;
  });
  vi.mocked(gitStatus).mockResolvedValue(status());
  vi.mocked(gitDiffFile).mockImplementation(async (_repo, file, staged) =>
    patch(file, staged ? 1 : 7, staged ? "staged needle" : "unstaged needle"),
  );
  vi.mocked(gitListFilesAtCommit).mockResolvedValue(
    [path, source].map((path) => ({ path, undecodable: false })),
  );
  vi.mocked(gitFileBase64).mockImplementation(async (_repo, rev, file) =>
    bytes(
      file === source
        ? "first\nneedle source\n"
        : rev === "HEAD"
          ? "old\n2\n3\n4\n5\n6\nold\n"
          : rev === ":0"
            ? "staged needle\n2\n3\n4\n5\n6\nold\n"
            : rev === null
              ? "staged needle\n2\n3\n4\n5\n6\nunstaged needle\n"
              : rev === NEXT
                ? "1\n2\n3\n4\n5\n6\n7\n8\nneedle\n"
                : "needle\n",
    ),
  );
  vi.mocked(gitCommitDetails).mockImplementation(async (_repo, hash) => ({
    hash,
    subject: "Commit demo",
    body: "",
    author: "Test",
    authorEmail: "",
    date: "2026-01-01T00:00:00Z",
    committerDate: "2026-01-01T00:00:00Z",
  }));
  vi.mocked(gitCommitFileDiff).mockImplementation(async (_repo, hash, file) =>
    patch(file, hash === NEXT ? 9 : 1, "needle"),
  );
  vi.mocked(gitCommitFiles).mockResolvedValue([
    { path, added: 1, deleted: 1, isBinary: false },
  ]);
  vi.mocked(gitLog).mockResolvedValue([]);
  vi.mocked(forgeStatus).mockResolvedValue({
    installed: false,
    authenticated: false,
    provider: "github",
  } as Awaited<ReturnType<typeof forgeStatus>>);
  useUiStore.setState(
    {
      ...store,
      view: "repo",
      repoPath: REPO,
      repoName: "example",
      repoTab: "changes",
      selectedFile: { path, staged: false, untracked: false },
    },
    true,
  );
});
afterEach(() => useUiStore.setState(store, true));
function wrap(node: React.ReactNode) {
  const client = fresh();
  client.setQueryData(settingsKeys.settings, {
    ...DEFAULT_SETTINGS,
    diffViewMode: "unified",
  });
  return render(
    <QueryClientProvider client={client}>{node}</QueryClientProvider>,
  );
}

function WorktreeHarness({ oid = SHA }: { oid?: string }) {
  const snap = useMemo<RepoSearchSnapshot>(
    () => ({ kind: "worktree", repoPath: REPO, status: status(oid) }),
    [oid],
  );
  const content = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  return (
    <>
      <RepoKeywordSearch
        key={repoSearchKey(snap)}
        snapshot={snap}
        enabled
        contentRef={content}
        onNavigate={(match) => {
          if (match.source === "unchanged") {
            useUiStore.getState().selectFile(null);
            setPreview(match.path);
          } else {
            setPreview(null);
            useUiStore.getState().selectFile({
              path: match.path,
              staged: match.staged === true,
              untracked: false,
            });
          }
        }}
      />
      <div ref={content}>
        <DiffViewer
          repoPath={REPO}
          browsingRows={[
            { path, staged: true, untracked: false },
            { path, staged: false, untracked: false },
          ]}
          previewPath={preview}
        />
      </div>
    </>
  );
}
async function typed(title: string, query = "needle") {
  fireEvent.click(await screen.findByRole("button", { name: title }));
  const dialog = await screen.findByRole("dialog", { name: title });
  fireEvent.change(within(dialog).getByRole("searchbox"), {
    target: { value: query },
  });
  return within(dialog);
}

it("searches actual Repo Changes, preserving staged and unstaged sides and opening unchanged files only on opt-in", async () => {
  vi.stubGlobal("innerWidth", 1400);
  wrap(<WorktreeHarness />);
  const dialog = await typed("Search working changes");
  await dialog.findByText("2 matching lines in 1 file");
  expect(gitListFilesAtCommit).not.toHaveBeenCalled();
  expect(
    dialog.getByRole("checkbox", { name: /Include unchanged files/ }),
  ).not.toBeChecked();
  fireEvent.click(
    dialog.getByRole("checkbox", { name: /Include unchanged files/ }),
  );
  await dialog.findByText("3 matching lines in 2 files");
  expect(gitListFilesAtCommit).toHaveBeenCalledWith(REPO, SHA);
  expect(gitFileBase64).toHaveBeenCalledWith(REPO, null, source, true);
  fireEvent.click(
    dialog.getByRole("button", { name: /unchanged.txt.*Head line 2/ }),
  );
  await waitFor(() => expect(useUiStore.getState().selectedFile).toBeNull());
  await waitFor(() =>
    expect(
      document.querySelector('[data-diff-file-path="unchanged.txt"]'),
    ).toHaveTextContent("needle source"),
  );
  expect(
    await screen.findByRole("button", { name: "Restore search: needle" }),
  ).toBeVisible();
  vi.unstubAllGlobals();
});

it("opens an exact unchanged Markdown search result in Source despite Preview default", async () => {
  const md = "notes.md";
  vi.mocked(gitListFilesAtCommit).mockResolvedValue(
    [path, md].map((path) => ({ path, undecodable: false })),
  );
  const original = vi.mocked(gitFileBase64).getMockImplementation();
  vi.mocked(gitFileBase64).mockImplementation(async (...args) =>
    args[2] === md
      ? bytes("# Title\n**needle**\n")
      : (original?.(...args) ?? bytes("")),
  );
  wrap(<WorktreeHarness />);
  const dialog = await typed("Search working changes");
  await dialog.findByText("2 matching lines in 1 file");
  fireEvent.click(
    dialog.getByRole("checkbox", { name: /Include unchanged files/ }),
  );
  fireEvent.click(
    await dialog.findByRole("button", { name: /notes.md.*Head line 2/ }),
  );
  const marker = await waitFor(() => {
    const node = document.querySelector<HTMLElement>(
      '[data-diff-file-path="notes.md"]',
    );
    expect(node).not.toBeNull();
    return node as HTMLElement;
  });
  await waitFor(() => {
    expect(marker.querySelector("pre[data-find-source]")).toHaveTextContent(
      "**needle**",
    );
    expect(marker).toHaveFocus();
  });
  expect(screen.getByRole("button", { name: "Source" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

it("lands an exact staged line in the actual worktree staging renderer", async () => {
  const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
  wrap(<WorktreeHarness />);
  const dialog = await typed("Search working changes");
  await dialog.findByText("2 matching lines in 1 file");
  fireEvent.click(
    dialog.getByRole("button", { name: /changed.txt.*After line 1/ }),
  );
  await waitFor(() =>
    expect(useUiStore.getState().selectedFile).toMatchObject({
      path,
      staged: true,
    }),
  );
  await waitFor(() =>
    expect(
      scroll.mock.instances.some(
        (el) =>
          el instanceof HTMLElement &&
          el.matches("tr.diff-line") &&
          !!el.querySelector(
            '[data-line-new-num="1"],[data-side="new"] [data-line-num="1"],.diff-line-new-num [data-line-num="1"]',
          ),
      ),
    ).toBe(true),
  );
  scroll.mockRestore();
});
it("does not navigate a stale mutable worktree match", async () => {
  wrap(<WorktreeHarness />);
  const dialog = await typed("Search working changes");
  await dialog.findByText("2 matching lines in 1 file");
  vi.mocked(gitDiffFile).mockImplementation(async (_repo, file) =>
    patch(file, 12, "needle moved"),
  );
  fireEvent.click(
    dialog.getByRole("button", { name: /changed.txt.*After line 1/ }),
  );
  await screen.findByRole("dialog", { name: "Search working changes" });
  expect(useUiStore.getState().selectedFile?.staged).toBe(false);
});

it("uses exact commit file reads and retires old search sessions when commit changes", async () => {
  vi.stubGlobal("innerWidth", 1400);
  const client = fresh();
  client.setQueryData(settingsKeys.settings, DEFAULT_SETTINGS);
  const ui = (hash: string) => (
    <QueryClientProvider client={client}>
      <CommitDetailView repoPath={REPO} hash={hash} />
    </QueryClientProvider>
  );
  const view = render(ui(SHA));
  const dialog = await typed("Search commit changes");
  await dialog.findByText("1 matching line in 1 file");
  fireEvent.click(
    dialog.getByRole("checkbox", { name: /Include unchanged files/ }),
  );
  await dialog.findByText("2 matching lines in 2 files");
  expect(gitFileBase64).toHaveBeenCalledWith(REPO, SHA, source, true);
  fireEvent.click(dialog.getByRole("button", { name: "Minimize search" }));
  await screen.findByRole("button", { name: "Restore search: needle" });
  view.rerender(ui(NEXT));
  await waitFor(() =>
    expect(
      screen.queryByRole("button", { name: "Restore search: needle" }),
    ).toBeNull(),
  );
  const freshDialog = await typed("Search commit changes");
  await freshDialog.findByRole("button", { name: /changed.txt.*After line 9/ });
  expect(gitCommitFileDiff).toHaveBeenCalledWith(REPO, NEXT, path, false);
  vi.unstubAllGlobals();
});

it("opens global keyword search from the actual RepositoryView header", async () => {
  wrap(<RepositoryView />);
  const dialog = await typed("Search working changes");
  await dialog.findByText("2 matching lines in 1 file");
});

it("places the repository collapse control in the file toolbar in both file scopes, and restores focus on expansion", async () => {
  wrap(<RepositoryView />);
  const group = await screen.findByRole("group", { name: "Working changes" });
  const collapse = within(group).getByRole("button", {
    name: "Collapse sidebar",
  });
  expect(
    screen.getAllByRole("button", { name: "Collapse sidebar" }),
  ).toHaveLength(1);
  const scope = within(group).getByRole("switch", { name: "All files" });
  expect(scope.querySelector("[data-file-scope-icon]")).toHaveAttribute(
    "data-file-scope-icon",
    "changes",
  );
  expect(scope).not.toHaveClass("bg-secondary");
  expect(scope).not.toHaveClass("bg-background");
  fireEvent.click(scope);
  const inventoryGroup = await screen.findByRole("group", {
    name: "Working changes",
  });
  const inventoryScope = within(inventoryGroup).getByRole("switch", {
    name: "All files",
  });
  expect(inventoryScope).toHaveAttribute("aria-checked", "true");
  expect(
    inventoryScope.querySelector("[data-file-scope-icon]"),
  ).toHaveAttribute("data-file-scope-icon", "all");
  expect(inventoryScope).not.toHaveClass("bg-secondary");
  expect(inventoryScope).not.toHaveClass("bg-background");
  const inventoryCollapse = within(inventoryGroup).getByRole("button", {
    name: "Collapse sidebar",
  });
  expect(inventoryCollapse).toBeVisible();
  expect(collapse.getAttribute("aria-expanded")).toBe("true");
  inventoryCollapse.focus();
  fireEvent.click(inventoryCollapse);
  const expand = await screen.findByRole("button", { name: "Expand sidebar" });
  expect(expand).toBeVisible();
  expect(screen.queryByRole("group", { name: "Working changes" })).toBeNull();
  await waitFor(() => expect(expand).toHaveFocus());
  fireEvent.click(expand);
  const restored = await screen.findByRole("group", {
    name: "Working changes",
  });
  expect(
    within(restored).getByRole("button", { name: "Collapse sidebar" }),
  ).toBeVisible();
  await waitFor(() =>
    expect(
      within(restored).getByRole("button", { name: "Collapse sidebar" }),
    ).toHaveFocus(),
  );
});

it("keeps the actual repository file tree toolbar in a hover popover, with its retained commit form", async () => {
  wrap(<RepositoryView />);
  const user = userEvent.setup();
  const group = await screen.findByRole("group", { name: "Working changes" });
  const scope = within(group).getByRole("switch", { name: "All files" });
  await user.click(scope);
  const filter = await screen.findByRole("textbox", {
    name: "Filter repository files",
  });
  await user.type(filter, "changed");
  await user.click(screen.getByRole("button", { name: "Collapse sidebar" }));
  const trigger = screen.getByRole("button", { name: "Expand sidebar" });
  await user.hover(trigger);
  expect(trigger).toHaveAttribute("aria-expanded", "true");
  const exposedFilter = await screen.findByRole("textbox", {
    name: "Filter repository files",
  });
  expect(exposedFilter).toBe(filter);
  expect(exposedFilter).toHaveValue("changed");
  expect(screen.getByRole("switch", { name: "All files" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  expect(screen.getByRole("region", { name: "Commit form" })).toBeVisible();
  expect(screen.getByRole("textbox", { name: "Filter repository files" })).toBe(
    filter,
  );
  await user.click(screen.getByRole("button", { name: "Expand sidebar" }));
  expect(
    await screen.findByRole("textbox", { name: "Filter repository files" }),
  ).toBe(filter);
  expect(filter).toHaveValue("changed");
});

it("restores focus on Escape and pins the real sidebar without remounting or changing the repository section", async () => {
  wrap(<RepositoryView />);
  const user = userEvent.setup();
  const group = await screen.findByRole("group", { name: "Working changes" });
  await user.click(within(group).getByRole("switch", { name: "All files" }));
  const filter = await screen.findByRole("textbox", {
    name: "Filter repository files",
  });
  await user.type(filter, "changed");
  const before = useUiStore.getState();
  await user.click(screen.getByRole("button", { name: "Collapse sidebar" }));
  const trigger = screen.getByRole("button", { name: "Expand sidebar" });
  await user.hover(trigger);
  const pin = screen.getByRole("button", { name: "Pin sidebar" });
  pin.focus();
  await user.keyboard("{Escape}");
  expect(trigger).toHaveAttribute("aria-expanded", "false");
  expect(trigger).toHaveFocus();
  expect(filter.isConnected).toBe(true);
  await user.unhover(trigger);
  await user.hover(trigger);
  await user.click(screen.getByRole("button", { name: "Pin sidebar" }));
  await screen.findByRole("group", {
    name: "Working changes",
  });
  expect(screen.getByRole("textbox", { name: "Filter repository files" })).toBe(
    filter,
  );
  expect(filter).toHaveValue("changed");
  expect(screen.queryByRole("button", { name: "Pin sidebar" })).toBeNull();
  expect(useUiStore.getState().repoPath).toBe(before.repoPath);
  expect(useUiStore.getState().repoTab).toBe(before.repoTab);
});
