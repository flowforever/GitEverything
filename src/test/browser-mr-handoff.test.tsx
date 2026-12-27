import { beforeEach, describe, expect, it, vi } from "vitest";
import { openBrowserMr } from "@/features/mywork/useBrowserMrHandoff";
import type { RecentRepo } from "@/lib/settings/api";
import { useUiStore } from "@/lib/stores/ui";
import { documentId } from "@/lib/stores/work-documents";
import { installTransport } from "@/lib/transport";

const native = vi.hoisted(() => ({ resolve: vi.fn(), log: vi.fn() }));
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
  useUiStore.setState(useUiStore.getInitialState(), true);
  installTransport({
    invoke: async <T,>(command: string, args?: Record<string, unknown>) => {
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
  it("activates the verified exact MR in foreground and refuses a late lookup after navigation", async () => {
    await openBrowserMr(
      { url: item.url, foreground: true },
      [repo],
      () => true,
      () => false,
    );
    expect(native.resolve).toHaveBeenCalledExactlyOnceWith(item.url);
    expect(state().workDocuments.activeId).toBe(documentId(item));
    expect(state().workDocuments.documents).toMatchObject([
      {
        host: item.host,
        repoFullName: item.repoFullName,
        number: item.number,
        repoPath: path,
      },
    ]);
    // A late foreign request is cancelled at the caller's ownership boundary.
    let release!: (value: { item: typeof item }) => void;
    native.resolve.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    let current = true;
    const pending = openBrowserMr(
      { url: item.url.replace("88", "89"), foreground: true },
      [repo],
      () => current,
      () => false,
    );
    current = false;
    release({
      item: { ...item, number: 89, url: item.url.replace("88", "89") },
    });
    await pending;
    expect(state().workDocuments.documents).toHaveLength(1);
    expect(state().workDocuments.activeId).toBe(documentId(item));
    expect(native.log).toHaveBeenLastCalledWith("browser_handoff_cancelled");
  });
  it("keeps identical MR numbers on different host and project identities separate", async () => {
    const distinct = {
      ...item,
      host: "other.example.test",
      repoFullName: "different/project",
      url: "https://other.example.test/different/project/-/merge_requests/88",
    };
    await openBrowserMr(
      { url: item.url, foreground: true },
      [repo],
      () => true,
      () => false,
    );
    native.resolve.mockResolvedValueOnce({ item: distinct });
    await openBrowserMr(
      { url: distinct.url, foreground: false },
      [repo],
      () => true,
      () => false,
    );
    expect(state().workDocuments.documents).toHaveLength(2);
    expect(state().workDocuments.activeId).toBe(documentId(item));
    expect(
      state().workDocuments.documents.find(
        (doc) => documentId(doc) === documentId(distinct),
      ),
    ).toMatchObject({
      host: distinct.host,
      repoFullName: distinct.repoFullName,
      repoPath: "",
    });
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
