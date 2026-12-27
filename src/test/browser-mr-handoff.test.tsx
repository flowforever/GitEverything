import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  openBrowserMr,
  useBrowserMrHandoff,
} from "@/features/mywork/useBrowserMrHandoff";
import type { RecentRepo } from "@/lib/settings/api";
import { useUiStore } from "@/lib/stores/ui";
import { documentId } from "@/lib/stores/work-documents";
import { installTransport } from "@/lib/transport";

const native = vi.hoisted(() => ({
  resolve: vi.fn(),
  log: vi.fn(),
  take: vi.fn(),
  listen: vi.fn(),
  focus: vi.fn(),
  unlisten: vi.fn(),
  unfocus: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/core")>()),
  isTauri: () => true,
}));
vi.mock("@tauri-apps/api/event", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/event")>()),
  listen: native.listen,
}));
vi.mock("@tauri-apps/api/window", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/window")>()),
  getCurrentWindow: () => ({ onFocusChanged: native.focus }),
}));
vi.mock("@/lib/git/api/gitlab-work", () => ({
  gitlabResolveMergeRequest: native.resolve,
}));
vi.mock("@/lib/diagnostics", () => ({ recordDiagnostic: native.log }));
const item = {
  provider: "gitlab",
  host: "git.example.test",
  repoOwner: "sub",
  repoFullName: "team/sub/project",
  repoName: "project",
  number: 88,
  title: "Synthetic MR",
  url: "https://git.example.test/team/sub/project/-/merge_requests/88",
  isPullRequest: true,
};
const path = "/work/project";
const repo: RecentRepo = {
  path,
  name: "project",
  host: item.host,
  owner: "sub",
  repoName: "project",
  provider: "gitlab",
  lastOpenedAt: "",
};
const state = () => useUiStore.getState();

beforeEach(() => {
  vi.clearAllMocks();
  native.resolve.mockResolvedValue({ item });
  native.take.mockResolvedValue([]);
  native.listen.mockResolvedValue(native.unlisten);
  native.focus.mockResolvedValue(native.unfocus);
  useUiStore.setState(useUiStore.getInitialState(), true);
  installTransport({
    invoke: async <T,>(command: string, args?: Record<string, unknown>) => {
      if (command === "browser_integration_take") return native.take() as T;
      if (command === "validate_repo")
        return { root: args?.path, name: "project" } as T;
      if (command === "repo_origin_path")
        return {
          provider: "gitlab",
          host: item.host,
          authority: item.host,
          path: item.repoFullName,
        } as T;
      throw new Error("Unexpected native call");
    },
  });
});

describe("browser MR handoff", () => {
  it("subscribes before one cold queue drain; ready events preserve background and cleanup", async () => {
    native.take.mockResolvedValueOnce([{ url: item.url, foreground: false }]);
    const { rerender, unmount } = renderHook(
      ({ ready }) => useBrowserMrHandoff(ready, false, [repo]),
      { initialProps: { ready: false } },
    );
    expect(native.listen).not.toHaveBeenCalled();
    expect(native.take).not.toHaveBeenCalled();
    rerender({ ready: true });
    await waitFor(() =>
      expect(state().workDocuments.documents).toHaveLength(1),
    );
    expect(native.listen).toHaveBeenCalledWith(
      "browser-integration-ready",
      expect.any(Function),
    );
    expect(native.listen.mock.invocationCallOrder[0]).toBeLessThan(
      native.take.mock.invocationCallOrder[0]!,
    );
    expect(native.take).toHaveBeenCalledTimes(1);
    expect(state().workDocuments.activeId).toBeNull();
    const ready = native.listen.mock.calls[0]![1] as () => void;
    await act(async () => ready());
    expect(native.take).toHaveBeenCalledTimes(2);
    expect(state().workDocuments.documents).toHaveLength(1);
    unmount();
    await waitFor(() => {
      expect(native.unlisten).toHaveBeenCalledTimes(1);
      expect(native.unfocus).toHaveBeenCalledTimes(1);
    });
    await act(async () => ready());
    expect(native.take).toHaveBeenCalledTimes(2);
  });

  it("adds one verified background tab without changing active view", async () => {
    const prior = state().view;
    await openBrowserMr(
      { url: item.url, foreground: false },
      [repo],
      () => true,
      () => false,
    );
    expect(state().view).toBe(prior);
    expect(state().workDocuments.activeId).toBeNull();
    expect(state().workDocuments.documents).toMatchObject([
      { number: 88, repoPath: path },
    ]);
    await openBrowserMr(
      { url: item.url, foreground: false },
      [repo],
      () => true,
      () => false,
    );
    expect(state().workDocuments.documents).toHaveLength(1);
    expect(native.log).toHaveBeenCalledWith("browser_handoff_succeeded");
  });
  it("defers connection until the user selects a background tab", async () => {
    await openBrowserMr(
      { url: item.url, foreground: false },
      [],
      () => true,
      () => false,
    );
    expect(state().workDocuments.documents[0]?.repoPath).toBe("");
    expect(state().workDocumentConnection).toBeNull();
    await state().activateWorkDocument(documentId(item));
    expect(state().workDocumentConnection?.document.number).toBe(88);
  });
  it("does not interrupt a modal for foreground requests", async () => {
    await openBrowserMr(
      { url: item.url, foreground: true },
      [repo],
      () => true,
      () => true,
    );
    expect(state().workDocuments.activeId).toBeNull();
    expect(state().workDocuments.documents).toHaveLength(1);
  });
  it("records failed lookups without opening any tab", async () => {
    native.resolve.mockRejectedValueOnce(new Error("private repo URL"));
    await openBrowserMr(
      { url: item.url, foreground: false },
      [repo],
      () => true,
      () => false,
    );
    expect(state().workDocuments.documents).toHaveLength(0);
    expect(native.log).toHaveBeenCalledWith("browser_mr_api_failed");
    expect(native.log).toHaveBeenCalledWith("browser_handoff_failed");
  });
});
