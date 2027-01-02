import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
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
import {
  type ExtensionState,
  type ExtensionSummary,
  extensionKey,
  listExtensions,
} from "@/features/extensions/api";
import { CommitDetailView } from "@/features/history/CommitDetailView";
import { RepoKeywordSearch } from "@/features/repository/RepoKeywordSearch";
import { RepositoryView } from "@/features/repository/RepositoryView";
import {
  type RepoSearchSnapshot,
  repoSearchKey,
} from "@/features/repository/repo-keyword-search";
import { CommandPalette } from "@/features/shortcuts/CommandPalette";
import type { PaletteOrigin } from "@/features/shortcuts/palette-origin";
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
import { structuredPlugin } from "./structured-view-fixture";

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
vi.mock("@/features/extensions/api", async (original) => ({
  ...(await original<typeof import("@/features/extensions/api")>()),
  listExtensions: vi.fn(),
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
  vi.mocked(listExtensions).mockResolvedValue({
    developerMode: false,
    plugins: [],
  });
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

it("uses one icon-only Repository Chat toggle and restores the originating tab", async () => {
  wrap(<RepositoryView />);
  const user = userEvent.setup();
  const toggle = await screen.findByRole("button", { name: "AI Chat" });
  expect(toggle.closest(".ge-repo-toolbar")).not.toBeNull();
  expect(toggle).toHaveTextContent("");
  expect(toggle).toHaveAttribute("aria-pressed", "false");
  await user.click(toggle);
  await waitFor(() => expect(useUiStore.getState().repoTab).toBe("agent"));
  expect(toggle).toHaveAttribute("aria-pressed", "true");
  expect(screen.getAllByRole("button", { name: "AI Chat" })).toEqual([toggle]);
  await user.click(toggle);
  await waitFor(() => expect(useUiStore.getState().repoTab).toBe("changes"));
  expect(toggle).toHaveAttribute("aria-pressed", "false");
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

function palettePlugin(id: string, value: string): ExtensionSummary {
  return {
    id,
    displayName: "Fixture tools",
    version: "1.0.0",
    publisher: "fixture",
    source: "local-directory",
    runtimeKind: "declarative",
    digest: "a".repeat(64),
    builtIn: false,
    enabled: true,
    permissions: [],
    contributes: {
      views: [
        {
          id: "board",
          title: "Fixture dashboard",
          kind: "dashboard",
          location: "repo.tab",
          sections: [{ title: "Static", items: [{ label: "Mode", value }] }],
        },
      ],
    },
  };
}
const palettePlugins = [
  palettePlugin("fixture.alpha", "Alpha declaration"),
  palettePlugin("fixture.beta", "Beta declaration"),
];
function PaletteRepository({
  onClose,
  detailOnly = false,
}: {
  onClose?: () => void;
  detailOnly?: boolean;
}) {
  const [open, setOpen] = useState(true);
  const origin = useRef<PaletteOrigin | null>(null);
  return (
    <>
      <RepositoryView detailOnly={detailOnly} />
      <button onClick={() => setOpen(true)}>Reopen command palette</button>
      <CommandPalette
        open={open}
        origin={origin}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) onClose?.();
        }}
      />
    </>
  );
}
function renderPalette(
  onClose?: () => void,
  detailOnly = false,
  plugins = palettePlugins,
) {
  const client = fresh();
  client.setQueryData(settingsKeys.settings, DEFAULT_SETTINGS);
  vi.mocked(listExtensions).mockResolvedValue({
    developerMode: true,
    plugins,
  });
  const view = render(
    <QueryClientProvider client={client}>
      <PaletteRepository onClose={onClose} detailOnly={detailOnly} />
    </QueryClientProvider>,
  );
  return { ...view, client };
}
async function dashboardSearch() {
  const dialog = within(
    await screen.findByRole("dialog", { name: "Command palette" }),
  );
  fireEvent.change(dialog.getByRole("textbox", { name: "Search commands" }), {
    target: { value: "Fixture dashboard" },
  });
  return dialog;
}

it("opens the exact enabled plugin dashboard from the real repository command palette, with duplicate titles scoped by plugin", async () => {
  renderPalette();
  const dialog = await dashboardSearch();
  const beta = await dialog.findByRole("button", {
    name: /Fixture dashboard.*fixture.beta/,
  });
  expect(
    dialog.getByRole("button", { name: /Fixture dashboard.*fixture.alpha/ }),
  ).toBeVisible();
  fireEvent.mouseMove(beta);
  fireEvent.keyDown(dialog.getByRole("textbox", { name: "Search commands" }), {
    key: "Enter",
  });
  await waitFor(() => expect(useUiStore.getState().repoTab).toBe("extensions"));
  await screen.findByText("Beta declaration");
  expect(screen.queryByText("Alpha declaration")).toBeNull();
  expect(screen.queryByRole("dialog", { name: "Command palette" })).toBeNull();
});

it("removes a revoked dashboard palette action while open and keeps the other plugin and Core actions", async () => {
  const { client } = renderPalette();
  const dialog = await dashboardSearch();
  await dialog.findByRole("button", { name: /fixture.beta/ });
  vi.mocked(listExtensions).mockResolvedValue({
    developerMode: true,
    plugins: [palettePlugins[0]!, { ...palettePlugins[1]!, enabled: false }],
  });
  await act(async () => {
    await client.invalidateQueries({ queryKey: extensionKey, exact: true });
  });
  await waitFor(() => {
    const state = client.getQueryState<ExtensionState>(extensionKey);
    expect(state?.status).toBe("success");
    expect(state?.fetchStatus).toBe("idle");
    expect(state?.isInvalidated).toBe(false);
    expect(
      state?.data?.plugins.find((plugin) => plugin.id === palettePlugins[1]!.id)
        ?.enabled,
    ).toBe(false);
    expect(dialog.queryByRole("button", { name: /fixture.beta/ })).toBeNull();
  });
  expect(dialog.getByRole("button", { name: /fixture.alpha/ })).toBeVisible();
  fireEvent.change(dialog.getByRole("textbox", { name: "Search commands" }), {
    target: { value: "Changes" },
  });
  expect(
    (await dialog.findByText("Changes tab", { exact: true })).closest("button"),
  ).toBeVisible();
});

it("denies deferred dashboard selection if repository identity changes as the palette closes", async () => {
  renderPalette(() =>
    useUiStore.setState({
      repoPath: "/repos/replacement",
      repoName: "replacement",
    }),
  );
  const dialog = await dashboardSearch();
  fireEvent.click(await dialog.findByRole("button", { name: /fixture.beta/ }));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  expect(useUiStore.getState().repoPath).toBe("/repos/replacement");
  expect(useUiStore.getState().repoTab).toBe("changes");
  expect(screen.queryByText("Beta declaration")).toBeNull();
});

it("denies deferred dashboard selection when the registry is invalidated before the dispatch", async () => {
  let invalidate: () => void = () => undefined;
  const { client } = renderPalette(() => invalidate());
  const dialog = await dashboardSearch();
  const beta = await dialog.findByRole("button", { name: /fixture.beta/ });
  invalidate = () => {
    vi.mocked(listExtensions).mockResolvedValue({
      developerMode: true,
      plugins: [],
    });
    void client.invalidateQueries({ queryKey: extensionKey, exact: true });
  };
  fireEvent.click(beta);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  expect(useUiStore.getState().repoTab).toBe("changes");
  expect(screen.queryByText("Beta declaration")).toBeNull();
});

it("does not register extension dashboard actions from a detached detail-only repository surface", async () => {
  renderPalette(undefined, true);
  const dialog = await dashboardSearch();
  await dialog.findByText("No matching commands here.");
  expect(
    dialog.queryByRole("button", { name: /Fixture dashboard/ }),
  ).toBeNull();
});

it("denies a deferred dashboard command after exact same package is replaced with a different source lock", async () => {
  let replace: () => void = () => undefined;
  const { client } = renderPalette(() => replace());
  const dialog = await dashboardSearch();
  const beta = await dialog.findByRole("button", { name: /fixture.beta/ });
  const local = palettePlugins[1]!;
  const remote: ExtensionSummary = {
    ...local,
    source: "github-directory",
    lockDigest: "b".repeat(64),
    sourceLock: {
      schemaVersion: 1,
      kind: "github-directory",
      canonicalURL: `https://github.com/fixture/tools/tree/${"c".repeat(40)}`,
      signatureState: "unverified",
      pluginId: local.id,
      publisher: local.publisher,
      pluginVersion: local.version,
      pluginApiVersion: "1.0.0",
      packageDigest: local.digest,
      integrity: local.digest,
      integrityAlgorithm: "sha256-package",
      resolvedCommit: "c".repeat(40),
    },
  };
  replace = () => {
    vi.mocked(listExtensions).mockResolvedValue({
      developerMode: true,
      plugins: [palettePlugins[0]!, remote],
    });
    client.setQueryData(extensionKey, {
      developerMode: true,
      plugins: [palettePlugins[0]!, remote],
    });
  };
  fireEvent.click(beta);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  expect(useUiStore.getState().repoTab).toBe("changes");
  expect(screen.queryByText("Beta declaration")).toBeNull();
  fireEvent.click(
    screen.getByRole("button", { name: "Reopen command palette" }),
  );
  const next = await dashboardSearch();
  fireEvent.click(await next.findByRole("button", { name: /fixture.beta/ }));
  await waitFor(() => expect(useUiStore.getState().repoTab).toBe("extensions"));
  await screen.findByText("Beta declaration");
});

it("keeps dashboard selection scoped to a mounted checkout without reviving the previous repo selection", async () => {
  renderPalette();
  const dialog = await dashboardSearch();
  fireEvent.click(await dialog.findByRole("button", { name: /fixture.beta/ }));
  await screen.findByText("Beta declaration");
  act(() =>
    useUiStore.setState({
      repoPath: "/repos/replacement",
      repoName: "replacement",
    }),
  );
  await screen.findByText("Alpha declaration");
  expect(screen.queryByText("Beta declaration")).toBeNull();
  act(() => useUiStore.setState({ repoPath: REPO, repoName: "example" }));
  await screen.findByText("Alpha declaration");
  expect(screen.queryByText("Beta declaration")).toBeNull();
});

async function openStructuredRepo() {
  const plugin = structuredPlugin();
  const result = renderPalette(undefined, false, [plugin]);
  const dialog = within(
    await screen.findByRole("dialog", { name: "Command palette" }),
  );
  fireEvent.change(dialog.getByRole("textbox", { name: "Search commands" }), {
    target: { value: "Fixture structured view" },
  });
  fireEvent.click(
    await dialog.findByRole("button", {
      name: /Fixture structured view.*fixture.structured/,
    }),
  );
  await screen.findByRole("article", { name: "Fixture structured view" });
  return { ...result, plugin };
}
it("opens the real structured Repo view, searches/sorts local cells and uses a fresh exact explicit host navigation", async () => {
  const { container } = await openStructuredRepo();
  const table = screen.getByRole("table", { name: "Fixture records" });
  expect(
    screen.getByRole("progressbar", { name: "Fixture progress" }),
  ).toHaveValue(45);
  expect(within(table).getByText("<img src=x onerror=alert(1)>")).toBeVisible();
  expect(container.querySelector("img[src=x]")).toBeNull();
  expect(
    screen.getByText("Host destination: Repository History"),
  ).toBeVisible();
  const before = vi.mocked(listExtensions).mock.calls.length;
  fireEvent.click(within(table).getByRole("button", { name: "Name" }));
  expect(
    within(table).getByRole("columnheader", { name: "Name" }),
  ).toHaveAttribute("aria-sort", "ascending");
  expect(within(table).getAllByRole("row")[1]).toHaveTextContent(
    "<img src=x onerror=alert(1)>",
  );
  fireEvent.change(
    screen.getByRole("textbox", { name: "Search table: Fixture records" }),
    { target: { value: "Pending" } },
  );
  expect(within(table).getByText("Alpha")).toBeVisible();
  expect(within(table).queryByText("Zeta")).toBeNull();
  expect(
    screen.getByRole("button", { name: "Disabled fixture action" }),
  ).toBeDisabled();
  expect(vi.mocked(listExtensions).mock.calls.length).toBe(before);
  fireEvent.click(screen.getByRole("button", { name: "Open fixture History" }));
  await waitFor(() => expect(useUiStore.getState().repoTab).toBe("history"));
  expect(vi.mocked(listExtensions).mock.calls.length).toBe(before + 1);
});
it("rejects a structured action after native fresh same-package origin replacement or read failure without navigating", async () => {
  const { plugin } = await openStructuredRepo();
  const remote: ExtensionSummary = {
    ...plugin,
    source: "github-directory",
    lockDigest: "b".repeat(64),
    sourceLock: {
      schemaVersion: 1,
      kind: "github-directory",
      canonicalURL: `https://github.com/fixture/tools/tree/${"c".repeat(40)}`,
      signatureState: "unverified",
      pluginId: plugin.id,
      publisher: plugin.publisher,
      pluginVersion: plugin.version,
      pluginApiVersion: "1.0.0",
      packageDigest: plugin.digest,
      integrity: plugin.digest,
      integrityAlgorithm: "sha256-package",
      resolvedCommit: "c".repeat(40),
    },
  };
  vi.mocked(listExtensions).mockResolvedValueOnce({
    developerMode: true,
    plugins: [remote],
  });
  fireEvent.click(screen.getByRole("button", { name: "Open fixture History" }));
  await screen.findByText(
    "Extension action is no longer available. Refresh and try again.",
  );
  expect(useUiStore.getState().repoTab).toBe("extensions");
  vi.mocked(listExtensions).mockRejectedValueOnce(
    new Error("fixture read failure"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Open fixture History" }));
  await screen.findByText(
    "Extension action is no longer available. Refresh and try again.",
  );
  expect(useUiStore.getState().repoTab).toBe("extensions");
});
it("denies an in-flight structured Repo route after actual checkout changes", async () => {
  const { plugin } = await openStructuredRepo();
  let resolve!: (value: {
    developerMode: boolean;
    plugins: ExtensionSummary[];
  }) => void;
  vi.mocked(listExtensions).mockReturnValueOnce(
    new Promise((r) => {
      resolve = r;
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Open fixture History" }));
  expect(
    screen.getByRole("button", { name: "Open fixture History" }),
  ).toBeDisabled();
  act(() =>
    useUiStore.setState({
      repoPath: "/repos/replacement",
      repoName: "replacement",
      repoTab: "changes",
    }),
  );
  await act(async () => resolve({ developerMode: true, plugins: [plugin] }));
  expect(useUiStore.getState().repoPath).toBe("/repos/replacement");
  expect(useUiStore.getState().repoTab).toBe("changes");
});
