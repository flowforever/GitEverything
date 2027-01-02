import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CommitAssociationLinks,
  decodeAssociations,
  useCommitAssociationMainHandoff,
} from "@/features/history/CommitAssociationLinks";
import {
  historyPath,
  validatedHistoryRequest,
} from "@/features/history/diff-history-request";
import { FileHistoryDialog } from "@/features/history/FileHistoryDialog";
import {
  clampHistorySize,
  resizeHistorySize,
} from "@/features/history/history-dialog-size";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  activate: vi.fn(),
  scroll: vi.fn(),
  diff: vi.fn(),
  native: false,
  label: "main",
  emit: vi.fn(),
  listen: vi.fn(),
  focus: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => mocks.native }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ label: mocks.label, setFocus: mocks.focus }),
}));
vi.mock("@tauri-apps/api/event", () => ({
  emitTo: mocks.emit,
  listen: mocks.listen,
}));
vi.mock("@/lib/toast", () => ({ toastError: vi.fn() }));
vi.mock("@/lib/tauri/invoke", () => ({
  invoke: mocks.invoke,
  isAppError: () => false,
}));
vi.mock("@/lib/stores/ui", () => ({
  useUiStore: { getState: () => ({ activateWorkDocument: mocks.activate }) },
}));
vi.mock("@/lib/repo-lens/queries", () => ({ applyRepoLens: vi.fn() }));
vi.mock("@/lib/diagnostics", () => ({ recordDiagnostic: vi.fn() }));
vi.mock("@/lib/i18n/runtime", () => ({ useT: () => (v: string) => v }));
vi.mock("@/components/commit-author-avatar", () => ({
  CommitAuthorAvatar: () => null,
}));
vi.mock("@/features/diff/DiffSurfaceLazy", () => ({
  DiffContent: (p: { filePath: string }) => (
    <span data-testid="file-diff">{p.filePath}</span>
  ),
}));
vi.mock("@/features/conversations/ConversationListPanel", async () => {
  return {
    DegradedListNotice: () => null,
    useRetryFocusRescue: () => ({
      hostRef: () => undefined,
      retryRef: () => undefined,
    }),
  };
});
vi.mock("@/lib/git/queries", () => ({
  useCommitAuthorAvatarIndex: () => undefined,
  useCommitFileDiff: (repo: string, hash: string, path: string) => {
    mocks.diff(repo, hash, path);
    return {
      data: {},
      isPlaceholderData: false,
      isPending: false,
      isSuccess: true,
    };
  },
  useCommitFiles: () => ({
    data: [
      { path: "src/a.ts", added: 1, deleted: 0 },
      { path: "src-other/a.ts", added: 2, deleted: 1 },
    ],
    isSuccess: true,
    isPlaceholderData: false,
  }),
  useCommitParents: () => ({
    data: [],
    isSuccess: true,
    isPlaceholderData: false,
  }),
}));
const oid = (i: number) => i.toString(16).padStart(40, "0");
const revision = oid(2000);
const repoPath = "/fixture/repo";
const path = "src/a.ts";
const entry = (i: number, p = path) => ({
  hash: oid(i),
  path: p,
  subject: "Commit " + i,
  author: "Demo",
  authorEmail: "demo@example.test",
  date: "2026-12-01T00:00:00Z",
});
const assoc = (hash: string, number = 45) => ({
  provider: "github",
  number,
  url: "https://github.com/demo/proj/pull/" + number,
  title: "Review " + number,
  state: "MERGED",
  sha: hash,
  repoPath,
  host: "github.com",
  project: "demo/proj",
  headSha: null,
});
function fallback(command: string, args: Record<string, unknown>) {
  if (command === "git_diff_commit_details")
    return {
      repoPath,
      hash: args.hash,
      subject: "Details",
      body: "",
      author: "Demo",
      authorEmail: "demo@example.test",
      date: "2026-12-01T00:00:00Z",
      committerDate: "2026-12-01T00:00:00Z",
      parents: [],
    };
  if (command === "forge_commit_associations")
    return {
      repoPath,
      sha: args.sha,
      lens: args.lens,
      status: "verified",
      items: [],
    };
  if (command === "git_status") return { branch: { oid: revision } };
  if (command === "git_diff_history_file_diff") {
    mocks.diff(args.repoPath, args.hash, args.path);
    return {
      repoPath,
      hash: args.hash,
      path: args.path,
      diff: {
        filePath: args.path,
        text: "@@ -1 +1 @@\n-old\n+new",
        isBinary: false,
        isTruncated: false,
      },
    };
  }
  if (command === "git_diff_commit_files")
    return {
      repoPath,
      hash: args.hash,
      path: args.path,
      kind: args.kind,
      entries: [{ path: "src/a.ts", added: 1, deleted: 0, isBinary: false }],
      partial: false,
    };
  return undefined;
}
function mount(node: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={client}>{node}</QueryClientProvider>,
  );
}
beforeEach(() => {
  mocks.native = false;
  mocks.label = "main";
  mocks.emit.mockReset().mockResolvedValue(undefined);
  mocks.listen.mockReset();
  mocks.focus.mockReset().mockResolvedValue(undefined);
  mocks.invoke.mockReset();
  mocks.activate.mockReset();
  mocks.scroll.mockReset();
  mocks.diff.mockReset();
  Object.defineProperty(Element.prototype, "scrollIntoView", {
    configurable: true,
    value: mocks.scroll,
  });
  window.matchMedia ??= (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  });
  globalThis.ResizeObserver ??= class {
    observe = () => undefined;
    unobserve = () => undefined;
    disconnect = () => undefined;
  };
  Element.prototype.getAnimations ??= () => [];
  localStorage.removeItem("gd-file-history-dialog-size-v1");
});
afterEach(cleanup);
describe("exact file and recursive folder history", () => {
  it("rejects mutable/short/zero OID and noncanonical paths; resize clamps on every edge", () => {
    expect(
      validatedHistoryRequest({
        repoPath,
        path,
        revision: "HEAD",
        kind: "file",
      }),
    ).toBeNull();
    expect(
      validatedHistoryRequest({
        repoPath,
        path,
        revision: oid(0),
        kind: "file",
      }),
    ).toBeNull();
    for (const bad of [
      "../a",
      "/a",
      "src//a",
      "src/../a",
      "src/.git/config",
      "C:\\x",
      "src\u0000x",
    ])
      expect(historyPath(bad)).toBe(false);
    expect(
      validatedHistoryRequest({
        repoPath,
        path,
        revision,
        kind: "file",
        commit: oid(55),
        line: 8,
        lens: "upstream",
      }),
    ).toBeTruthy();
    const viewport = { width: 1000, height: 700 };
    expect(clampHistorySize({ width: 1200, height: 900 }, viewport)).toEqual({
      width: 968,
      height: 668,
    });
    expect(
      resizeHistorySize({ width: 800, height: 500 }, "nw", -20, -25, viewport),
    ).toEqual({ width: 840, height: 550 });
    expect(
      resizeHistorySize({ width: 800, height: 500 }, "se", 300, 300, viewport),
    ).toEqual({ width: 968, height: 668 });
  });
  it("preselects only the requested full blame commit on a later immutable page; never auto-selects a guessed row", async () => {
    let complete!: (v: unknown) => void;
    mocks.invoke.mockImplementation(
      async (command: string, args: Record<string, unknown>) => {
        if (command === "git_diff_path_history") {
          const base = {
            repoPath,
            path,
            revision,
            kind: "file",
            partial: false,
          };
          if (args.skip === 0)
            return {
              ...base,
              entries: Array.from({ length: 50 }, (_, i) => entry(i + 1)),
              hasMore: true,
            };
          return new Promise((resolve) => {
            complete = resolve;
          });
        }
        return fallback(command, args);
      },
    );
    mount(
      <FileHistoryDialog
        repoPath={repoPath}
        path={path}
        revision={revision}
        commit={oid(51)}
        line={7}
        open
        onOpenChange={() => undefined}
      />,
    );
    await screen.findByText("Commit 1");
    expect(document.querySelector("[data-hash][aria-current=true]")).toBeNull();
    expect(mocks.diff).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(mocks.invoke).toHaveBeenCalledWith("git_diff_path_history", {
        repoPath,
        path,
        revision,
        kind: "file",
        limit: 50,
        skip: 50,
      }),
    );
    await act(async () =>
      complete({
        repoPath,
        path,
        revision,
        kind: "file",
        entries: [entry(51)],
        hasMore: false,
        partial: false,
      }),
    );
    await waitFor(() =>
      expect(
        document
          .querySelector(`[data-hash="${oid(51)}"]`)
          ?.getAttribute("aria-current"),
      ).toBe("true"),
    );
    expect(mocks.scroll).toHaveBeenCalledWith({ block: "nearest" });
    expect(mocks.invoke).toHaveBeenCalledWith("git_diff_commit_details", {
      repoPath,
      hash: oid(51),
    });
    expect(mocks.diff).toHaveBeenCalledWith(repoPath, oid(51), path);
    expect(mocks.diff.mock.calls.every(([, hash]) => hash === oid(51))).toBe(
      true,
    );
  });
  it("uses a fresh live OID for folder history, and refuses guessed selection if requested commit is absent", async () => {
    mocks.invoke.mockImplementation(
      async (command: string, args: Record<string, unknown>) => {
        if (command === "git_diff_path_history")
          return {
            repoPath,
            path: "src",
            revision,
            kind: "folder",
            entries: [entry(1, "src")],
            hasMore: false,
            partial: true,
          };
        return fallback(command, args);
      },
    );
    mount(
      <FileHistoryDialog
        repoPath={repoPath}
        path="src"
        kind="folder"
        commit={oid(88)}
        open
        onOpenChange={() => undefined}
      />,
    );
    await screen.findByText(
      "Exact requested commit not found in the available history.",
    );
    expect(
      screen.getByText("History is incomplete at the supported page limit."),
    ).toBeTruthy();
    expect(mocks.invoke).toHaveBeenCalledWith("git_status", { repoPath });
    expect(mocks.invoke).toHaveBeenCalledWith("git_diff_path_history", {
      repoPath,
      path: "src",
      revision,
      kind: "folder",
      limit: 50,
      skip: 0,
    });
    expect(document.querySelector("[data-hash][aria-current=true]")).toBeNull();
    expect(mocks.diff).not.toHaveBeenCalled();
    const handle = screen.getByRole("button", {
      name: "Resize history dialog with arrow keys",
    });
    const before = Number.parseFloat(
      document.querySelector<HTMLElement>("[data-history-dialog]")?.style
        .width ?? "0",
    );
    fireEvent.keyDown(handle, { key: "ArrowLeft" });
    await waitFor(() =>
      expect(
        Number.parseFloat(
          document.querySelector<HTMLElement>("[data-history-dialog]")?.style
            .width ?? "0",
        ),
      ).toBeLessThan(before),
    );
    expect(localStorage.getItem("gd-file-history-dialog-size-v1")).toBeTruthy();
  });
  it("renders scoped folder files using only new bounded local APIs; opens the exact selected file", async () => {
    mocks.invoke.mockImplementation(
      async (command: string, args: Record<string, unknown>) => {
        if (command === "git_diff_path_history")
          return {
            repoPath,
            path: "src",
            revision,
            kind: "folder",
            entries: [entry(1, "src")],
            hasMore: false,
            partial: false,
          };
        return fallback(command, args);
      },
    );
    mount(
      <FileHistoryDialog
        repoPath={repoPath}
        path="src"
        kind="folder"
        revision={revision}
        open
        onOpenChange={() => undefined}
      />,
    );
    const row = await screen.findByRole("button", { name: /src\/a.ts/ });
    expect(mocks.invoke).toHaveBeenCalledWith("git_diff_commit_files", {
      repoPath,
      hash: oid(1),
      path: "src",
      kind: "folder",
    });
    expect(screen.queryByText("src-other/a.ts")).toBeNull();
    fireEvent.click(row);
    await waitFor(() =>
      expect(mocks.invoke).toHaveBeenCalledWith("git_diff_history_file_diff", {
        repoPath,
        hash: oid(1),
        path: "src/a.ts",
      }),
    );
    expect(mocks.diff).toHaveBeenCalledWith(repoPath, oid(1), "src/a.ts");
  });
  it("accepts only exact association rows and opens one user-chosen verified document", async () => {
    const hash = oid(77);
    const valid = {
      repoPath,
      sha: hash,
      lens: "origin",
      status: "partial",
      items: [assoc(hash), assoc(hash, 46)],
    };
    for (const invalid of [
      { ...assoc(hash), url: "https://evil.test/demo/proj/pull/45" },
      { ...assoc(hash), project: "other/proj" },
      { ...assoc(hash), sha: oid(78) },
      { ...assoc(hash), number: 99 },
    ])
      expect(() =>
        decodeAssociations(
          { ...valid, items: [invalid] },
          repoPath,
          hash,
          "origin",
        ),
      ).toThrow();
    mocks.invoke.mockImplementation(async () => valid);
    mount(<CommitAssociationLinks repoPath={repoPath} commit={hash} />);
    const link = await screen.findByRole("button", { name: /#46/ });
    expect(
      screen.getByText("Association results are incomplete."),
    ).toBeTruthy();
    expect(mocks.activate).not.toHaveBeenCalled();
    fireEvent.click(link);
    expect(mocks.activate).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "github",
        host: "github.com",
        repoFullName: "demo/proj",
        number: 46,
        repoPath,
        url: "https://github.com/demo/proj/pull/46",
      }),
      undefined,
      undefined,
      expect.objectContaining({ candidates: [] }),
    );
  });
  it("detached associated review forwards exact selector, main re-proves before navigation", async () => {
    const hash = oid(89),
      item = assoc(hash, 51);
    const response = {
      repoPath,
      sha: hash,
      lens: "origin",
      status: "verified",
      items: [item],
    };
    mocks.native = true;
    mocks.label = "detached";
    mocks.invoke.mockResolvedValue(response);
    const a = mount(
      <CommitAssociationLinks repoPath={repoPath} commit={hash} />,
    );
    fireEvent.click(await screen.findByRole("button", { name: /#51/ }));
    const selector = {
      repoPath,
      sha: hash,
      lens: "origin",
      provider: "github",
      project: "demo/proj",
      number: 51,
      url: item.url,
    };
    expect(mocks.emit).toHaveBeenCalledWith(
      { kind: "WebviewWindow", label: "main" },
      "ge:commit-association-open",
      selector,
    );
    expect(mocks.activate).not.toHaveBeenCalled();
    a.unmount();
    mocks.label = "main";
    let receive!: (event: { payload: unknown }) => void;
    mocks.listen.mockImplementation(
      async (_name: string, fn: (event: { payload: unknown }) => void) => {
        receive = fn;
        return () => undefined;
      },
    );
    function Owner() {
      useCommitAssociationMainHandoff();
      return null;
    }
    mount(<Owner />);
    await waitFor(() => expect(mocks.listen).toHaveBeenCalled());
    await act(async () =>
      receive({
        payload: {
          ...selector,
          url: "https://github.com/demo/proj/pull/999",
          number: 999,
        },
      }),
    );
    expect(mocks.activate).not.toHaveBeenCalled();
    await act(async () => receive({ payload: selector }));
    await waitFor(() =>
      expect(mocks.activate).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: "github",
          host: "github.com",
          repoFullName: "demo/proj",
          number: 51,
          url: item.url,
        }),
        undefined,
        undefined,
        expect.anything(),
      ),
    );
    expect(mocks.invoke).toHaveBeenCalledWith("forge_commit_associations", {
      repoPath,
      sha: hash,
      lens: "origin",
    });
  });
});
