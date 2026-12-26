// @vitest-environment jsdom
// Real React Query hooks and production IPC adapter; fixture transport only.
// Native E2E separately verifies the actual Git index, commits and filesystem.
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { repoKeys } from "@/lib/git/queries/core";
import { repoStatusOptions } from "@/lib/git/queries/status";
import { useCommit, useStage, useUnstage } from "@/lib/git/queries/workingtree";
import {
  getTransport,
  installTransport,
  type Transport,
} from "@/lib/transport";

const repo = "/fixture/Repo";
const other = "/fixture/Repo-linked";
const file = "src/日本語 [1].ts";
const head = "a".repeat(40);
const committed = "b".repeat(40);
const writes: Array<[string, Record<string, unknown> | undefined]> = [];
const initialTransport = getTransport();
let qc: QueryClient;
let initialOnline: boolean;

function defer<T>() {
  let resolve!: (value: T) => void;
  let reject!: (value: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}
function transport(
  handler: (name: string, args?: Record<string, unknown>) => Promise<unknown>,
) {
  const t: Transport = {
    async invoke<T>(name: string, args?: Record<string, unknown>) {
      writes.push([name, args]);
      return (await handler(name, args)) as T;
    },
  };
  installTransport(t);
}
const localKeys = (p: string) =>
  [
    repoKeys.status(p),
    [...repoKeys.status(p), "line-stats"],
    repoKeys.diff(p, file, false),
    repoKeys.diff(p, file, true),
    ["repo", p, "file-b64", ":0", file],
    ["repo", p, "file-b64", "worktree", file],
  ] as const;
const retainedKeys = (p: string) =>
  [
    repoKeys.commits(p),
    repoKeys.branches(p),
    repoKeys.prList(p),
    ["repo", p, "file-b64", head, file],
  ] as const;
function seed(keys: readonly (readonly unknown[])[]) {
  for (const key of keys) qc.setQueryData(key, { cached: true });
}
function expectInvalidation(
  keys: readonly (readonly unknown[])[],
  value: boolean,
) {
  for (const key of keys) {
    expect(qc.getQueryState(key), JSON.stringify(key)).toBeDefined();
    expect(qc.getQueryState(key)?.isInvalidated, JSON.stringify(key)).toBe(
      value,
    );
  }
}

beforeEach(() => {
  writes.length = 0;
  initialOnline = onlineManager.isOnline();
  qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity },
      mutations: { retry: false },
    },
  });
});
afterEach(() => {
  cleanup();
  qc.clear();
  onlineManager.setOnline(initialOnline);
  installTransport(initialTransport);
});

describe("E2E Git boundary contract", () => {
  it.each([
    ["Stage", useStage, "git_stage"],
    ["Unstage", useUnstage, "git_unstage"],
  ] as const)(
    "%s sends exact checkout and paths offline, invalidating only mutable local reads",
    async (_label, useMutation, command) => {
      const keys = [
        ...localKeys(repo),
        ...retainedKeys(repo),
        ...localKeys(other),
        ...retainedKeys(other),
      ];
      seed(keys);
      transport(async (name, args) => {
        expect(name).toBe(command);
        expect(args).toEqual({ repoPath: repo, paths: [file, "-literal.txt"] });
        return undefined;
      });
      onlineManager.setOnline(false);
      const h = renderHook(() => useMutation(repo), { wrapper });
      await act(async () => {
        await h.result.current.mutateAsync([file, "-literal.txt"]);
      });
      expect(writes).toEqual([
        [command, { repoPath: repo, paths: [file, "-literal.txt"] }],
      ]);
      expectInvalidation(localKeys(repo), true);
      expectInvalidation(
        [...retainedKeys(repo), ...localKeys(other), ...retainedKeys(other)],
        false,
      );
    },
  );

  it("Stage and Unstage refetch exact index state while a second changed file remains unstaged", async () => {
    const secondFile = "src/other.ts";
    let staged = false;
    const state = () => ({
      branch: { name: "main", oid: head },
      entries: [
        {
          path: file,
          staged: staged ? "modified" : null,
          unstaged: staged ? null : "modified",
        },
        { path: secondFile, staged: null, unstaged: "modified" },
      ],
    });
    qc.setQueryData(repoKeys.status(repo), state());
    transport(async (name, args) => {
      expect(args?.repoPath).toBe(repo);
      if (name === "git_status") return state();
      expect(["git_stage", "git_unstage"]).toContain(name);
      expect(args).toEqual({ repoPath: repo, paths: [file] });
      staged = name === "git_stage";
      return undefined;
    });
    const h = renderHook(
      () => ({
        status: useQuery(repoStatusOptions(repo)),
        stage: useStage(repo),
        unstage: useUnstage(repo),
      }),
      { wrapper },
    );
    expect(h.result.current.status.data).toEqual(state());
    await act(async () => {
      await h.result.current.stage.mutateAsync([file]);
    });
    await waitFor(() => expect(h.result.current.status.data).toEqual(state()));
    expect(h.result.current.status.data?.entries).toEqual([
      { path: file, staged: "modified", unstaged: null },
      { path: secondFile, staged: null, unstaged: "modified" },
    ]);
    await act(async () => {
      await h.result.current.unstage.mutateAsync([file]);
    });
    await waitFor(() => expect(h.result.current.status.data).toEqual(state()));
    expect(h.result.current.status.data?.entries).toEqual([
      { path: file, staged: null, unstaged: "modified" },
      { path: secondFile, staged: null, unstaged: "modified" },
    ]);
    expect(writes.map(([name]) => name)).toEqual([
      "git_stage",
      "git_status",
      "git_unstage",
      "git_status",
    ]);
  });

  it("an in-flight Stage settles against its original checkout after a view switch", async () => {
    seed([...localKeys(repo), ...localKeys(other)]);
    const pending = defer<void>();
    transport(async (name, args) => {
      expect(name).toBe("git_stage");
      expect(args).toEqual({ repoPath: repo, paths: [file] });
      return pending.promise;
    });
    const h = renderHook(({ path }) => useStage(path), {
      initialProps: { path: repo },
      wrapper,
    });
    let done!: Promise<void>;
    act(() => {
      done = h.result.current.mutateAsync([file]);
    });
    await waitFor(() => expect(writes).toHaveLength(1));
    h.rerender({ path: other });
    await act(async () => {
      pending.resolve(undefined);
      await done;
    });
    expect(writes).toEqual([["git_stage", { repoPath: repo, paths: [file] }]]);
    expectInvalidation(localKeys(repo), true);
    expectInvalidation(localKeys(other), false);
  });

  it("Commit awaits fresh working-tree status, returns exact SHA and defers local history refresh", async () => {
    const fresh = defer<unknown>();
    const heavy = defer<unknown>();
    const cached = {
      branch: { name: "main", oid: head },
      entries: [{ path: file, staged: "modified", unstaged: null }],
    };
    const clean = { branch: { name: "main", oid: committed }, entries: [] };
    qc.setQueryData(repoKeys.status(repo), cached);
    qc.setQueryData(repoKeys.commits(repo), [{ hash: head }]);
    seed([repoKeys.prList(repo), ...localKeys(other), ...retainedKeys(other)]);
    transport(async (name, args) => {
      if (name === "git_commit") {
        expect(args).toEqual({
          repoPath: repo,
          title: "Fixture commit",
          body: "Exact body",
          amend: false,
          expectedHead: null,
          expectedBranch: null,
        });
        return { hash: committed, raced: null };
      }
      if (name === "git_status") {
        expect(args).toEqual({ repoPath: repo });
        return fresh.promise;
      }
      throw Error("Unexpected fixture transport command " + name);
    });
    const historyRead = vi.fn(() => heavy.promise);
    const h = renderHook(
      () => ({
        commit: useCommit(repo),
        status: useQuery(repoStatusOptions(repo)),
        history: useQuery({
          queryKey: repoKeys.commits(repo),
          queryFn: historyRead,
          staleTime: Infinity,
        }),
      }),
      { wrapper },
    );
    expect(h.result.current.status.data).toEqual(cached);
    let settled = false;
    let done!: ReturnType<typeof h.result.current.commit.mutateAsync>;
    act(() => {
      done = h.result.current.commit.mutateAsync({
        title: "Fixture commit",
        body: "Exact body",
      });
      void done.then(() => {
        settled = true;
      });
    });
    await waitFor(() =>
      expect(writes.map(([name]) => name)).toEqual([
        "git_commit",
        "git_status",
      ]),
    );
    expect(settled).toBe(false);
    expect(historyRead).not.toHaveBeenCalled();
    expect(qc.getQueryData(repoKeys.status(repo))).toEqual(cached);
    await act(async () => {
      fresh.resolve(clean);
      expect(await done).toEqual({ hash: committed, raced: null });
    });
    expect(settled).toBe(true);
    expect(qc.getQueryData(repoKeys.status(repo))).toEqual(clean);
    expect(historyRead).toHaveBeenCalledOnce();
    expect(qc.getQueryState(repoKeys.commits(repo))?.fetchStatus).toBe(
      "fetching",
    );
    expectInvalidation(
      [repoKeys.prList(repo), ...localKeys(other), ...retainedKeys(other)],
      false,
    );
    await act(async () => {
      heavy.resolve([{ hash: committed }]);
    });
    await waitFor(() =>
      expect(qc.getQueryData(repoKeys.commits(repo))).toEqual([
        { hash: committed },
      ]),
    );
    expect(writes.map(([name]) => name)).toEqual(["git_commit", "git_status"]);
  });

  it("a refused Commit never claims success or invalidates another checkout", async () => {
    const keys = [
      ...localKeys(repo),
      ...retainedKeys(repo),
      ...localKeys(other),
      ...retainedKeys(other),
    ];
    seed(keys);
    transport(async (name) => {
      expect(name).toBe("git_commit");
      throw { kind: "git", message: "fixture commit refused", code: 1 };
    });
    const h = renderHook(() => useCommit(repo), { wrapper });
    await act(async () => {
      await expect(
        h.result.current.mutateAsync({ title: "Rejected" }),
      ).rejects.toMatchObject({
        kind: "git",
        message: "fixture commit refused",
      });
    });
    expect(writes).toHaveLength(1);
    expectInvalidation(keys, false);
    expect(h.result.current.data).toBeUndefined();
  });
});
